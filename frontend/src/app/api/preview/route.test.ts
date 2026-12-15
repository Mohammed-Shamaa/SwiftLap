import { afterEach, expect, it, vi } from "vitest";
import { POST } from "./route";

vi.mock("node:timers/promises", () => ({ setTimeout: vi.fn(async () => {}) }));

const upstream = "https://swiftlab-api.example";
const body = 'struct ContentView: View { var body: some View { Text("Hi") } }';
const request = () => new Request("https://studio.example/api/preview", { method: "POST", body });

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("requires an HTTPS upstream and a token on Vercel", async () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  vi.stubEnv("VERCEL", "1");
  vi.stubEnv("SWIFTLAB_API_URL", upstream);
  vi.stubEnv("SWIFTLAB_API_TOKEN", "");
  expect((await POST(request())).status).toBe(503);

  vi.stubEnv("SWIFTLAB_API_URL", "http://swiftlab-api.example");
  vi.stubEnv("SWIFTLAB_API_TOKEN", "unit-test-value");
  expect((await POST(request())).status).toBe(503);
  expect(fetch).not.toHaveBeenCalled();
});

it("identifies a rejected preview credential without returning the token", async () => {
  vi.stubEnv("VERCEL", "1");
  vi.stubEnv("SWIFTLAB_API_URL", upstream);
  vi.stubEnv("SWIFTLAB_API_TOKEN", "private-test-value");
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 401 })));
  const response = await POST(request());
  const details = await response.text();
  expect(response.status).toBe(503);
  expect(details).toContain("Render rejected the preview request");
  expect(details).not.toContain("private-test-value");
});

it("waits for a sleeping Render service before resending the authenticated parse request", async () => {
  vi.stubEnv("VERCEL", "1");
  vi.stubEnv("SWIFTLAB_API_URL", upstream);
  vi.stubEnv("SWIFTLAB_API_TOKEN", "unit-test-value");
  const preview = { version: 1, root: { type: "Text", parts: [{ literal: "Hi" }], style: {} }, diagnostics: [] };
  const starting = () => new Response("<html>Starting</html>", {
    headers: { "content-type": "text/html" },
  });
  const fetch = vi.fn()
    .mockResolvedValueOnce(starting())
    .mockResolvedValueOnce(starting())
    .mockResolvedValueOnce(Response.json({ status: "ok" }))
    .mockResolvedValueOnce(Response.json(preview));
  vi.stubGlobal("fetch", fetch);

  const response = await POST(request());

  expect(await response.json()).toEqual(preview);
  expect(fetch.mock.calls.map(([url]) => url.pathname)).toEqual([
    "/api/v1/preview/parse", "/health", "/health", "/api/v1/preview/parse",
  ]);
  expect(fetch.mock.calls[1][1].headers).toBeUndefined();
  for (const call of [fetch.mock.calls[0], fetch.mock.calls[3]]) {
    expect(call[1].headers.get("authorization")).toBe("Bearer unit-test-value");
    expect(call[1].body).toBe(body);
  }
});
