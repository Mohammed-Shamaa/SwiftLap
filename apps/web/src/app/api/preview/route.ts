import { MAX_SOURCE_BYTES, parseResponse } from "@/lib/preview";

const unavailable = () => Response.json({
  version: 1,
  diagnostics: [{ message: "The preview service is unavailable. Try again shortly.", line: 1, column: 1 }],
}, { status: 503 });

export async function POST(request: Request) {
  if (!request.body) return new Response(null, { status: 400 });

  const reader = request.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let source = "";
  let length = 0;

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > MAX_SOURCE_BYTES) {
        await reader.cancel();
        return new Response(null, { status: 413 });
      }
      source += decoder.decode(value, { stream: true });
    }
    source += decoder.decode();
  } catch {
    return new Response(null, { status: 400 });
  } finally {
    reader.releaseLock();
  }

  try {
    const api = process.env.SWIFTLAB_API_URL ?? "http://127.0.0.1:5080";
    const response = await fetch(new URL("/api/v1/preview/parse", api), {
      method: "POST",
      headers: { "content-type": "text/plain; charset=utf-8" },
      body: source,
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(8000)]),
      cache: "no-store",
    });
    if (![200, 422, 503].includes(response.status)) return unavailable();
    return Response.json(parseResponse(await response.json()), { status: response.status });
  } catch {
    return unavailable();
  }
}
