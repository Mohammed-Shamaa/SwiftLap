// Ephemeral GitHub Actions test service. Never deploy this trusted-fixture runner.
// Dependency resolution has network access; execution always runs offline.
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const token = process.env.SWIFTLAB_RUNNER_TOKEN;
if (process.env.GITHUB_ACTIONS !== "true" || !token || token.length < 32) {
  throw new Error("This service requires GitHub Actions and a temporary runner token.");
}
let busy = false;
async function docker(args) {
  return new Promise((resolve, reject) => {
    const child = spawn("docker", args, { stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    const timeout = setTimeout(() => child.kill(), 48_000);
    for (const stream of [child.stdout, child.stderr]) stream.on("data", chunk => {
      output += chunk.toString();
      if (Buffer.byteLength(output) > 64_000) child.kill();
    });
    child.on("error", error => { clearTimeout(timeout); reject(error); });
    child.on("close", code => { clearTimeout(timeout); resolve({ output, exitCode: code ?? 1 }); });
  });
}
createServer(async (req, res) => {
  const send = (status, body) => {
    res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
    res.end(JSON.stringify(body));
  };
  if (req.method !== "POST" || req.url !== "/run" || req.headers.authorization !== `Bearer ${token}`) {
    return send(404, { message: "Not found" });
  }
  if (busy) return send(503, { message: "Run CI browser tests with one worker." });
  busy = true;
  let outcome;
  const reply = (status, body) => { outcome = [status, body]; };
  let directory;
  const name = `swiftlab-ci-${randomUUID()}`;
  try {
    let body = "";
    for await (const chunk of req) {
      body += chunk;
      if (Buffer.byteLength(body) > 512 * 1024) return reply(413, { message: "Project too large" });
    }
    const { files, product, operation } = JSON.parse(body);
    if (!Array.isArray(files) || !files.length || files.length > 128 || !files.every(file =>
      typeof file.source === "string" && typeof file.path === "string" &&
      file.path.length <= 240 && file.path.split("/").every(part => /^[A-Za-z0-9_][A-Za-z0-9_. -]*$/.test(part)) &&
      (file.encoding === undefined || file.encoding === "base64")) ||
      (product !== undefined && (typeof product !== "string" || !/^[A-Za-z0-9_][A-Za-z0-9_. -]{0,79}$/.test(product))) ||
      (operation !== undefined && operation !== "test")) return reply(400, { message: "Invalid fixture" });
    directory = await mkdtemp(join(tmpdir(), "swiftlab-ci-"));
    await chmod(directory, 0o777);
    const pack = files.some(file => file.path === "Package.swift");
    const container = (network, ...args) => docker([
      "run", "--rm", "--name", name, `--network=${network}`, "--read-only",
      `--user=${process.getuid()}:${process.getgid()}`, "--cap-drop=ALL", "--security-opt=no-new-privileges",
      "--memory=2g", "--cpus=2", "--pids-limit=256",
      "--tmpfs=/tmp:rw,exec,nosuid,nodev,size=512m,mode=1777", "-e", "HOME=/tmp",
      "--mount", `type=bind,source=${directory},target=/project`, "-w", "/project", "swift:6.2-jammy", ...args,
    ]);
    const manifest = /(?:^|\/)(?:Package(?:@swift-[\d.]+)?\.swift|Package\.resolved)$/;
    async function stage(inputs) {
      for (const file of inputs) {
        const path = join(directory, file.path);
        await mkdir(dirname(path), { recursive: true, mode: 0o777 });
        await writeFile(path, Buffer.from(file.source, file.encoding ?? "utf8"), { mode: 0o644, flag: "wx" });
      }
    }
    await stage(files.filter(file => manifest.test(file.path)));
    if (pack) {
      // Only manifests are present while resolving the checked-in GitHub fixture.
      const resolved = await container("bridge", "swift", "package", "resolve");
      if (resolved.exitCode) return reply(200, { ...resolved, engine: "Swift 6.2 · Linux" });
    }
    await stage(files.filter(file => !manifest.test(file.path)));
    const flags = files.some(file => /^\s*@main\b/m.test(file.source)) ? ["-parse-as-library"] : [];
    const result = pack
      ? await container("none", "swift", operation === "test" ? "test" : "run", "-j", "2", "--force-resolved-versions", ...(product ? [product] : []))
      : await container("none", "sh", "-c", 'swiftc -module-name SwiftLabProgram "$@" -o /tmp/program && /tmp/program', "swiftlab", ...flags, ...files.map(file => file.path));
    reply(200, { ...result, engine: "Swift 6.2 · Linux" });
  } catch (error) {
    console.error(error);
    reply(500, { message: "CI compiler failed" });
  } finally {
    await docker(["rm", "-f", name]).catch(() => {});
    if (directory) await rm(directory, { recursive: true, force: true });
    busy = false;
    // Finish cleanup before acknowledging the run so the next request can start.
    if (outcome) send(...outcome);
  }
}).listen(8787, "127.0.0.1", () => console.log("CI Swift runner listening on 8787"));
