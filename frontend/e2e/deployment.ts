import { expect, type APIRequestContext } from "@playwright/test";

export async function verifyDeployment(request: APIRequestContext) {
  const commit = process.env.SWIFTLAB_EXPECTED_COMMIT;
  if (!commit) return;
  const response = await request.get("/api/deployment", { headers: { "Cache-Control": "no-cache" } });
  expect(response.ok()).toBe(true);
  expect(await response.json()).toEqual({ commit, branch: "main" });
}
