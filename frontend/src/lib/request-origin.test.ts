import { afterEach, expect, it, vi } from "vitest";
import { hasValidOrigin } from "./request-origin";

afterEach(() => vi.unstubAllEnvs());
it("uses the explicit public origin for a standalone bind address", () => {
  vi.stubEnv("SWIFTLAB_WEB_ORIGIN", "http://localhost:3000");
  const request = (origin?: string) => new Request("http://0.0.0.0:3000/api/swift-run", {
    headers: origin ? { origin } : {},
  });
  expect(hasValidOrigin(request("http://localhost:3000"))).toBe(true);
  expect(hasValidOrigin(request("https://attacker.example"))).toBe(false);
  expect(hasValidOrigin(request("http://0.0.0.0:3000"))).toBe(false);
  expect(hasValidOrigin(request())).toBe(false);
  vi.stubEnv("SWIFTLAB_WEB_ORIGIN", "invalid");
  expect(hasValidOrigin(request("http://localhost:3000"))).toBe(false);
});
it("uses the request URL when no public origin is configured", () => {
  vi.stubEnv("SWIFTLAB_WEB_ORIGIN", "");
  expect(hasValidOrigin(new Request("https://swiftlab.example/api/swift-run", {
    headers: { origin: "https://swiftlab.example" },
  }))).toBe(true);
  expect(hasValidOrigin(new Request("https://swiftlab.example/api/swift-run", {
    headers: { origin: "https://attacker.example" },
  }))).toBe(false);
});
