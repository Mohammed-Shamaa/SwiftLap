import { afterEach, expect, it, vi } from "vitest";
import { GET } from "./route";

afterEach(() => vi.unstubAllEnvs());

it("identifies the deployed commit and disables caching", async () => {
  vi.stubEnv("VERCEL_GIT_COMMIT_SHA", "a".repeat(40));
  vi.stubEnv("VERCEL_GIT_COMMIT_REF", "main");
  const response = GET();
  expect(await response.json()).toEqual({ commit: "a".repeat(40), branch: "main" });
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(response.headers.get("Vercel-CDN-Cache-Control")).toBe("no-store");
});

it("reports missing deployment metadata explicitly", async () => {
  vi.stubEnv("VERCEL_GIT_COMMIT_SHA", undefined);
  vi.stubEnv("VERCEL_GIT_COMMIT_REF", undefined);
  expect(await GET().json()).toEqual({ commit: null, branch: null });
});
