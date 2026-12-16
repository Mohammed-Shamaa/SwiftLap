import { afterEach, describe, expect, it, vi } from "vitest";
import { POST } from "./route";

vi.mock("@/lib/auth", () => ({
  getAccounts: async () => ({
    auth: { api: { getSession: async () => ({ user: { id: "smoke" } }) } },
    pool: { query: async () => ({ rowCount: 1 }) },
  }),
}));

const origin = "https://swiftlab.example";
const models = ["gemini-3.5-flash", "gemini-3.5-flash-lite", "gemini-3.1-flash-lite"];
const data = "eA==";

function request() {
  vi.stubEnv("GoogleAI__Enabled", "true");
  vi.stubEnv("GoogleAI__ApiKey", "test-only");
  vi.stubEnv("GoogleAI__GeminiModel", models[0]);
  vi.stubEnv("GoogleAI__FallbackModel", models[1]);
  vi.stubEnv("GoogleAI__FallbackModel2", models[2]);
  return new Request(origin + "/api/ai-chat", {
    method: "POST",
    headers: { origin },
    body: JSON.stringify({ history: [], question: "Describe this image", image: { mimeType: "image/png", data } }),
  });
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("Gemini model fallback", () => {
  it("sends the same image to the next model after per-model access and quota errors", async () => {
    const fetchModel = vi.fn()
      .mockResolvedValueOnce(Response.json({ error: { message: "This model is not available on the free tier." } }, { status: 403 }))
      .mockResolvedValueOnce(Response.json({}, { status: 429 }))
      .mockResolvedValueOnce(Response.json({ candidates: [{ content: { parts: [{ text: "Green" }] } }] }));
    vi.stubGlobal("fetch", fetchModel);
    const result = await POST(request());
    expect(await result.json()).toEqual({ text: "Green", model: models[2] });
    expect(fetchModel.mock.calls.map(([url]) => String(url).split("/").at(-1))).toEqual(models.map((model) => model + ":generateContent"));
    const bodies = fetchModel.mock.calls.map(([, options]) => options.body);
    expect(bodies).toEqual([bodies[0], bodies[0], bodies[0]]);
    expect(JSON.parse(bodies[0]).contents[0].parts[1].inlineData.data).toBe(data);
  });

  it("does not fall back on an invalid API key", async () => {
    const fetchModel = vi.fn().mockResolvedValue(Response.json({
      error: { details: [{ reason: "API_KEY_INVALID" }] },
    }, { status: 400 }));
    vi.stubGlobal("fetch", fetchModel);
    expect((await POST(request())).status).toBe(503);
    expect(fetchModel).toHaveBeenCalledTimes(1);
  });

  it("marks a final transient failure for retry even if an earlier model hit quota", async () => {
    const fetchModel = vi.fn()
      .mockResolvedValueOnce(Response.json({}, { status: 429 }))
      .mockResolvedValueOnce(Response.json({}, { status: 404 }))
      .mockResolvedValueOnce(Response.json({}, { status: 503 }));
    vi.stubGlobal("fetch", fetchModel);
    const result = await POST(request());
    expect(result.status).toBe(503);
    expect(await result.json()).toMatchObject({ retryable: true });
    expect(fetchModel).toHaveBeenCalledTimes(3);
  });
});
