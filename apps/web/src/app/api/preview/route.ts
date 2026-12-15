import { setTimeout as delay } from "node:timers/promises";
import { MAX_SOURCE_BYTES, parseResponse } from "@/lib/preview";

export const maxDuration = 90;

const unavailable = () => Response.json({
  version: 1,
  diagnostics: [{ message: "The preview service is unavailable. Try again shortly.", line: 1, column: 1 }],
}, { status: 503 });

function isJson(response: Response) {
  return response.headers.get("content-type")?.includes("application/json");
}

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
    const hosted = process.env.VERCEL === "1";
    const api = new URL(process.env.SWIFTLAB_API_URL || "http://127.0.0.1:5080");
    const token = process.env.SWIFTLAB_API_TOKEN;
    if (hosted && (!token || api.protocol !== "https:")) return unavailable();

    const headers = new Headers({ "accept": "application/json", "content-type": "text/plain; charset=utf-8" });
    if (token) headers.set("authorization", `Bearer ${token}`);
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(hosted ? 75_000 : 8000)]);
    const options = { signal, cache: "no-store", redirect: "error" } as const;
    const parse = () => fetch(new URL("/api/v1/preview/parse", api), {
      ...options,
      method: "POST",
      headers,
      body: source,
    });
    let response = await parse();

    // A sleeping Render service can return a loading page instead of the preview response.
    if (hosted && !isJson(response) && (response.ok || [502, 503, 504].includes(response.status))) {
      await response.body?.cancel();
      for (;;) {
        await delay(3000, undefined, { signal });
        const health = await fetch(new URL("/health", api), options);
        const ready = health.ok && isJson(health);
        await health.body?.cancel();
        if (ready) break;
      }
      response = await parse();
    }

    if (![200, 422, 503].includes(response.status)) return unavailable();
    return Response.json(parseResponse(await response.json()), { status: response.status });
  } catch {
    return unavailable();
  }
}
