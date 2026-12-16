import { expect, test, type APIRequestContext } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

test.skip(!process.env.SWIFTLAB_TEST_ACCOUNTS, "Requires an isolated database and configured account service.");

test("registers with email, saves privately, signs out, and signs back in", async ({ page, playwright, baseURL }, testInfo) => {
  if (!baseURL) throw new Error("Missing test base URL");
  const origin = new URL(baseURL).origin;
  const email = `swiftlab-${randomUUID()}@example.com`;
  const password = randomUUID() + "-Test";

  await page.goto("/");
  const signInMenu = page.locator("summary").filter({ hasText: /^Sign in$/ });
  await signInMenu.click();
  await page.getByRole("button", { name: "Create an account" }).click();
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByText("Saved to account")).toBeVisible({ timeout: 30_000 });

  const list = await page.request.get("/api/account/projects");
  expect(list.ok()).toBe(true);
  const [project] = await list.json();
  expect(project.name).toBe("Playground");

  const other = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { origin } });
  try {
    const response = await other.post("/api/auth/sign-up/email", {
      data: { email: `swiftlab-${randomUUID()}@example.com`, name: "Second account", password },
    });
    expect(response.ok()).toBe(true);
    expect((await other.get("/api/account/projects/" + project.id)).status()).toBe(404);
    expect(await (await other.get("/api/account/projects")).json()).toEqual([]);
  } finally {
    await other.dispose();
  }

  await page.locator("summary").filter({ hasText: /^Account$/ }).click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(signInMenu).toBeVisible();
  expect((await page.request.get("/api/account/projects")).status()).toBe(401);
  await signInMenu.click();
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByText("Saved to account")).toBeVisible();
  const reopened = await page.request.get("/api/account/projects/" + project.id);
  expect(reopened.ok()).toBe(true);

  const folder = testInfo.outputPath("LargeProject");
  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, "ContentView.swift"), 'struct ContentView: View { var body: some View { Text("Local project") } }');
  await writeFile(join(folder, "asset.bin"), Buffer.alloc(3 * 1024 * 1024));
  await page.locator('input[type="file"]').setInputFiles(folder);
  await expect(page.getByText("Saved locally")).toBeVisible();
  await page.reload();
  await expect(page.getByRole("combobox", { name: "Open saved project" }).locator("option:checked")).toHaveText("LargeProject");
  await expect(page.getByText("Saved locally")).toBeVisible();
  expect((await (await page.request.get("/api/account/projects")).json()).map((item: { name: string }) => item.name)).toEqual(["Playground"]);
});

test("starts Google OAuth with the configured callback", async ({ playwright, baseURL }) => {
  if (!baseURL) throw new Error("Missing test base URL");
  const origin = new URL(baseURL).origin;
  const request: APIRequestContext = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { origin } });
  try {
    const response = await request.post("/api/auth/sign-in/social", {
      data: { provider: "google", callbackURL: "/", disableRedirect: true },
    });
    expect(response.ok()).toBe(true);
    const google = new URL((await response.json()).url);
    expect(google.hostname).toBe("accounts.google.com");
    expect(google.searchParams.get("redirect_uri")).toBe(origin + "/api/auth/callback/google");
    expect(google.searchParams.get("state")).toBeTruthy();
  } finally {
    await request.dispose();
  }
});
