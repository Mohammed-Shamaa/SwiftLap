import { setTimeout as delay } from "node:timers/promises";
import { MAX_PROJECT_PREVIEW_BYTES, MAX_SOURCE_BYTES, parseResponse } from "@/lib/preview";

export const maxDuration = 90;

const unavailable = (message = "The preview service is unavailable. Try again shortly.") => Response.json({
  version: 1,
  diagnostics: [{ message, line: 1, column: 1 }],
}, { status: 503, headers: { "cache-control": "no-store" } });

function isJson(response: Response) {
  return response.headers.get("content-type")?.includes("application/json");
}

export async function POST(request: Request) {
  if (!request.body) return new Response(null, { status: 400 });
  const json = request.headers.get("content-type")?.split(";")[0] === "application/json";
  const maxBytes = json ? MAX_PROJECT_PREVIEW_BYTES : MAX_SOURCE_BYTES;

  const reader = request.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let source = "";
  let length = 0;

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > maxBytes) {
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
    const configuredUrl = process.env.SWIFTLAB_API_URL?.trim();
    const token = process.env.SWIFTLAB_API_TOKEN;
    if (hosted && !configuredUrl) return unavailable("Set SWIFTLAB_API_URL in Vercel to the HTTPS origin of the Render backend and redeploy.");
    if (hosted && !token?.trim()) return unavailable("Set SWIFTLAB_API_TOKEN in Vercel to match the Render preview token and redeploy.");
    let api: URL;
    try {
      api = new URL(configuredUrl || "http://127.0.0.1:5080");
    } catch {
      return unavailable("SWIFTLAB_API_URL must be a valid backend URL.");
    }
    if (hosted && (api.protocol !== "https:" || api.username || api.password ||
      api.origin === new URL(request.url).origin)) {
      return unavailable("SWIFTLAB_API_URL must point to the Render backend’s HTTPS origin.");
    }

    const headers = new Headers({
      "accept": "application/json",
      "content-type": json ? "application/json; charset=utf-8" : "text/plain; charset=utf-8",
    });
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

    if (response.status === 401 || response.status === 403) {
      return unavailable("Render rejected the preview request. Check that SWIFTLAB_API_TOKEN on Vercel matches SwiftLab__PreviewToken on Render.");
    }
    if (response.status === 404) {
      return unavailable("The backend has no preview endpoint. Verify the Render service URL and deployed commit.");
    }
    if (![200, 422, 503].includes(response.status) || !isJson(response)) return unavailable();
    return Response.json(parseResponse(await response.json()), {
      status: response.status, headers: { "cache-control": "no-store" },
    });
  } catch {
    return unavailable();
  }
}
