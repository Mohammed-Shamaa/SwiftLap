import { Sandbox } from "@vercel/sandbox";

const root = "/tmp/swiftlab-project";

function validFile(file: unknown): file is { path: string; source: string; encoding?: "base64" } {
  if (!file || typeof file !== "object" || !("path" in file) || !("source" in file)) return false;
  const encoding = "encoding" in file ? file.encoding : undefined;
  return typeof file.source === "string" && typeof file.path === "string" &&
    (encoding === undefined || (encoding === "base64" && /^[A-Za-z0-9+/]*={0,2}$/.test(file.source))) &&
    file.path.length <= 240 &&
    file.path.split("/").every((part) => /^[A-Za-z0-9_][A-Za-z0-9_. -]*$/.test(part));
}

export async function runSwiftSandbox(snapshotId: string, body: Buffer): Promise<Response> {
  let files: unknown;
  try {
    files = JSON.parse(body.toString()).files;
  } catch {
    return Response.json({ message: "Invalid project." }, { status: 400 });
  }
  if (!Array.isArray(files) || !files.length || files.length > 128 || !files.every(validFile) ||
      new Set(files.map(({ path }) => path)).size !== files.length) {
    return Response.json({ message: "Invalid Swift project files." }, { status: 400 });
  }
  const pack = files.some(({ path }) => path === "Package.swift");
  if (!pack && files.some(({ path, encoding }) => encoding || !path.endsWith(".swift"))) {
    return Response.json({ message: "Project resources require a root Package.swift." }, { status: 400 });
  }
  const sandbox = await Sandbox.create({
    source: { type: "snapshot", snapshotId },
    persistent: false,
    networkPolicy: "deny-all",
    resources: { vcpus: 1 },
    timeout: 25_000,
  });
  try {
    const paths = files.map(({ path }) => root + "/" + path);
    const folders = [...new Set(paths.map((path) => path.slice(0, path.lastIndexOf("/"))))];
    const setup = await sandbox.runCommand("mkdir", ["-p", ...folders]);
    if (setup.exitCode) throw new Error("Could not prepare Swift project.");
    await sandbox.writeFiles(files.map(({ source, encoding }, index) => ({
      path: paths[index], content: Buffer.from(source, encoding ?? "utf8"),
    })));
    const flags = files.some(({ source }) => /^\s*@main\b/m.test(source)) ? ["-parse-as-library"] : [];
    // The shell program is fixed. Source filenames are positional arguments.
    const invocation = pack
      ? 'PATH=/opt/swiftlab/usr/bin:$PATH swift run -j 1'
      : '"/opt/swiftlab/usr/bin/swiftc" -module-name SwiftLabProgram "$@" -o /tmp/swiftlab-program && /tmp/swiftlab-program';
    const result = await sandbox.runCommand({
      cmd: "bash",
      cwd: root,
      args: ["-c", `( ${invocation} ) 2>&1 | head -c 64000; exit "\${PIPESTATUS[0]}"`, "swiftlab", ...flags, ...paths],
    });
    return Response.json({ output: await result.stdout(), exitCode: result.exitCode, engine: "Swift 6.2 · Linux" });
  } finally {
    await sandbox.stop().catch(() => {});
  }
}

