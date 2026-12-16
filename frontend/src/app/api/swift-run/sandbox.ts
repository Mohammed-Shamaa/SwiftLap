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
  let product: unknown;
  let operation: unknown;
  try {
    ({ files, product, operation } = JSON.parse(body.toString()));
  } catch {
    return Response.json({ message: "Invalid project." }, { status: 400 });
  }
  if (!Array.isArray(files) || !files.length || files.length > 128 || !files.every(validFile) ||
      new Set(files.map(({ path }) => path)).size !== files.length) {
    return Response.json({ message: "Invalid Swift project files." }, { status: 400 });
  }
  const pack = files.some(({ path }) => path === "Package.swift");
  const testPackage = operation === "test";
  if (operation !== undefined && (!testPackage || !pack || product !== undefined)) {
    return Response.json({ message: "Test requires a Swift package and runs all of its test targets." }, { status: 400 });
  }
  if (product !== undefined && (!pack || typeof product !== "string" ||
      !/^[A-Za-z0-9_][A-Za-z0-9_. -]{0,79}$/.test(product))) {
    return Response.json({ message: "Enter a valid SwiftPM executable product name." }, { status: 400 });
  }
  const githubDependencies = pack && files.some(({ path, source, encoding }) =>
    !encoding && /(?:^|\/)Package(?:@swift-[\d.]+)?\.swift$/.test(path) && /https:\/\/github\.com\//i.test(source));
  if (!pack && files.some(({ path, encoding }) => encoding || !path.endsWith(".swift"))) {
    return Response.json({ message: "Project resources require a root Package.swift." }, { status: 400 });
  }
  const sandbox = await Sandbox.create({
    source: { type: "snapshot", snapshotId },
    persistent: false,
    networkPolicy: githubDependencies
      ? { allow: ["github.com", "codeload.github.com", "objects.githubusercontent.com"] }
      : "deny-all",
    resources: { vcpus: 1 },
    timeout: githubDependencies || testPackage ? 48_000 : 25_000,
  });
  try {
    const paths = files.map(({ path }) => root + "/" + path);
    const folders = [...new Set(paths.map((path) => path.slice(0, path.lastIndexOf("/"))))];
    const setup = await sandbox.runCommand("mkdir", ["-p", ...folders]);
    if (setup.exitCode) throw new Error("Could not prepare Swift project.");
    const inputs = files.map(({ source, encoding }, index) => ({
      path: paths[index], content: Buffer.from(source, encoding ?? "utf8"),
    }));
    if (githubDependencies) {
      // Only manifests and lockfiles are needed during dependency resolution.
      const manifest = /\/(?:Package(?:@swift-[\d.]+)?\.swift|Package\.resolved)$/;
      await sandbox.writeFiles(inputs.filter(({ path }) => manifest.test(path)));
      const resolved = await sandbox.runCommand({
        cmd: "bash",
        cwd: root,
        env: { GIT_TERMINAL_PROMPT: "0" },
        args: ["-c", 'PATH=/opt/swiftlab/usr/bin:$PATH timeout 22s swift package resolve 2>&1 | head -c 32000; exit "${PIPESTATUS[0]}"'],
      });
      if (resolved.exitCode !== 0) {
        return Response.json({ output: await resolved.stdout(), exitCode: resolved.exitCode, engine: "Swift 6.2 · Linux" });
      }
      await sandbox.updateNetworkPolicy("deny-all");
      await sandbox.writeFiles(inputs.filter(({ path }) => !manifest.test(path)));
    } else {
      await sandbox.writeFiles(inputs);
    }
    const flags = files.some(({ source }) => /^\s*@main\b/m.test(source)) ? ["-parse-as-library"] : [];
    // The shell program is fixed. Source filenames are positional arguments.
    const invocation = pack
      ? 'PATH=/opt/swiftlab/usr/bin:$PATH swift ' + (testPackage ? 'test' : 'run') +
        ' -j 1' + (githubDependencies ? ' --force-resolved-versions' : '') + ' "$@"'
      : '"/opt/swiftlab/usr/bin/swiftc" -module-name SwiftLabProgram "$@" -o /tmp/swiftlab-program && /tmp/swiftlab-program';
    const result = await sandbox.runCommand({
      cmd: "bash",
      cwd: root,
      args: ["-c", `( ${invocation} ) 2>&1 | head -c 64000; exit "\${PIPESTATUS[0]}"`, "swiftlab",
        ...(pack ? (typeof product === "string" ? [product] : []) : [...flags, ...paths])],
    });
    return Response.json({ output: await result.stdout(), exitCode: result.exitCode, engine: "Swift 6.2 · Linux" });
  } finally {
    await sandbox.stop().catch(() => {});
  }
}

