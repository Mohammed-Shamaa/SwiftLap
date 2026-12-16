import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";

const token = process.env.SWIFTLAB_RUNNER_TOKEN;
if (!token || token.length < 32) throw new Error("Set SWIFTLAB_RUNNER_TOKEN (at least 32 characters).");
let busy = false;

function docker(args, timeout = 25000) {
  return new Promise((resolve, reject) => {
    const child = spawn("docker", args, { stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    let bytes = 0;
    let reason;
    const timer = setTimeout(() => { reason = "Execution timed out."; child.kill(); }, timeout);
    for (const stream of [child.stdout, child.stderr]) stream.on("data", (chunk) => {
      bytes += chunk.length;
      if (bytes > 64000) { reason = "Output limit exceeded."; child.kill(); return; }
      output += chunk.toString();
    });
    child.on("error", (error) => { clearTimeout(timer); reject(error); });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ output: reason ? output + "\n" + reason : output, exitCode: code ?? 1 });
    });
  });
}

function validFile(file) {
  return file && typeof file.source === "string" && typeof file.path === "string" &&
    (file.encoding === undefined || (file.encoding === "base64" && /^[A-Za-z0-9+/]*={0,2}$/.test(file.source))) &&
    file.path.length <= 240 &&
    file.path.split("/").every((part) => /^[a-zA-Z0-9_][a-zA-Z0-9_. -]*$/.test(part));
}

createServer(async (req, res) => {
  const send = (status, body) => {
    res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
    res.end(JSON.stringify(body));
  };
  if (req.method !== "POST" || req.url !== "/run" || req.headers.authorization !== "Bearer " + token) {
    return send(404, { message: "Not found." });
  }
  if (busy) return send(503, { message: "Swift runner is busy. Try again." });
  busy = true;
  let dir;
  const name = "swiftlab-" + randomUUID();
  try {
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 512 * 1024) { send(413, { message: "Project exceeds the compiler request limit." }); return; }
      chunks.push(chunk);
    }
    const { files, product, operation } = JSON.parse(Buffer.concat(chunks).toString());
    if (!Array.isArray(files) || !files.length || files.length > 128 || !files.every(validFile) ||
        new Set(files.map((file) => file.path)).size !== files.length) {
      return send(400, { message: "Invalid Swift project files." });
    }
    const pack = files.some((file) => file.path === "Package.swift");
    if (operation !== undefined && (operation !== "test" || !pack || product !== undefined)) {
      return send(400, { message: "Test requires a Swift package and runs all of its test targets." });
    }
    if (!pack && files.some(({ path, encoding }) => encoding || !path.endsWith(".swift"))) {
      return send(400, { message: "Project resources require a root Package.swift." });
    }
    if (product !== undefined && (!pack || typeof product !== "string" ||
        !/^[A-Za-z0-9_][A-Za-z0-9_. -]{0,79}$/.test(product))) {
      return send(400, { message: "Enter a valid SwiftPM executable product name." });
    }
    dir = await mkdtemp(join(tmpdir(), "swiftlab-"));
    // Readable project mount for the container's unprivileged user.
    await chmod(dir, 0o755);
    for (const file of files) {
      const target = join(dir, file.path);
      await mkdir(dirname(target), { recursive: true, mode: 0o755 });
      await writeFile(target, Buffer.from(file.source, file.encoding ?? "utf8"), { mode: 0o644, flag: "wx" });
    }
    const sources = files.map((file) => "/src/" + file.path);
    const compilerFlags = files.some((file) => /^\s*@main\b/m.test(file.source)) ? ["-parse-as-library"] : [];
    const args = pack
      ? ["sh", "-c", 'cp -R /src/. /tmp/project && cd /tmp/project && action="$1" && shift && swift "$action" -j 2 "$@"',
        "swiftlab", operation === "test" ? "test" : "run", ...(product ? [product] : [])]
      : ["sh", "-c", 'swiftc -module-name SwiftLabProgram "$@" -o /tmp/program && /tmp/program', "swiftlab", ...compilerFlags, ...sources];
    const result = await docker([
      "run", "--pull=never", "--rm", "--name", name, "--network=none", "--read-only",
      "--user=65534:65534", "--cap-drop=ALL", "--security-opt=no-new-privileges",
      "--memory=1g", "--cpus=2", "--pids-limit=128", "--ipc=private",
      "--tmpfs=/tmp:rw,exec,nosuid,nodev,size=512m,mode=1777", "-e", "HOME=/tmp",
      "--mount", "type=bind,source=" + dir + ",target=/src,readonly",
      "swift:6.2-jammy", ...args,
    ]);
    send(200, result);
  } catch (error) {
    send(error instanceof SyntaxError ? 400 : 503, { message: "Swift runner could not process this request." });
  } finally {
    if (dir) {
      await docker(["rm", "-f", name], 5000).catch(() => {});
      await rm(dir, { recursive: true, force: true }).catch(() => {});
    }
    busy = false;
  }
}).listen(Number(process.env.PORT ?? 8787), process.env.HOST ?? "127.0.0.1");
