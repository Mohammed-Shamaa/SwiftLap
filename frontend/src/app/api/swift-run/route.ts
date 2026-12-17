import { activeSwiftSnapshot } from "@/lib/swift-snapshot";
import { hasValidOrigin } from "@/lib/request-origin";
import { runSwiftSandbox } from "./sandbox";

export const maxDuration = 60;

export async function POST(request: Request) {
  const url = process.env.SWIFTLAB_RUNNER_URL;
  const token = process.env.SWIFTLAB_RUNNER_TOKEN;
  const snapshotId = process.env.SWIFTLAB_RUNNER_SNAPSHOT;
  if (!snapshotId && (!url || !token)) return Response.json({ configured: false });
  if (!hasValidOrigin(request)) {
    return Response.json({ message: "Invalid request origin." }, { status: 403 });
  }
  const reader = request.body?.getReader();
  if (!reader) return Response.json({ message: "Missing project." }, { status: 400 });
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > 512 * 1024) {
        await reader.cancel();
        return Response.json({ message: "Project exceeds the compiler request limit." }, { status: 413 });
      }
      chunks.push(value);
    }
    if (snapshotId) {
      const active = await activeSwiftSnapshot(snapshotId);
      return await runSwiftSandbox(active ?? snapshotId, Buffer.concat(chunks));
    }
    const response = await fetch(new URL("/run", url!), {
      method: "POST",
      headers: { authorization: "Bearer " + token, "content-type": "application/json" },
      body: Buffer.concat(chunks),
      signal: AbortSignal.timeout(55000),
    });
    return Response.json(await response.json(), { status: response.status });
  } catch {
    return Response.json({ message: "Linux Swift runner is unavailable." }, { status: 503 });
  }
}

