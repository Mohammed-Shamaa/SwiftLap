import { spawn } from "node:child_process";
import { once } from "node:events";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

const token = randomBytes(32).toString("hex");
const server = spawn(process.execPath, [new URL("./server.mjs", import.meta.url).pathname.replace(/^\/(\w:)/, "$1")], {
  env: { ...process.env, HOST: "127.0.0.1", PORT: "18787", SWIFTLAB_RUNNER_TOKEN: token },
  stdio: "inherit",
});
const send = (files) => fetch("http://127.0.0.1:18787/run", {
  method: "POST",
  headers: { authorization: "Bearer " + token, "content-type": "application/json" },
  body: JSON.stringify({ files }),
});
try {
  for (let attempt = 0; attempt < 50; attempt++) {
    if (await fetch("http://127.0.0.1:18787").catch(() => null)) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  const response = await send([
    { path: "main.swift", source: "print(square(7))" },
    { path: "Math.swift", source: "func square(_ n: Int) -> Int { n * n }" },
  ]);
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.exitCode, 0, result.output);
  assert.equal(result.output.trim(), "49");
  console.log("Official Swift compiled and ran a two-file project.");
} finally {
  const closed = once(server, "close");
  server.kill();
  await closed;
}
