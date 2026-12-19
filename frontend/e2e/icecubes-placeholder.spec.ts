import { expect, test } from "@playwright/test";
import { resolve } from "node:path";
import { copyFile, mkdir } from "node:fs/promises";

test.use({ browserName: process.env.SWIFTLAB_PREVIEW_BROWSER === "webkit" ? "webkit" : "chromium",
  channel: process.env.SWIFTLAB_PREVIEW_BROWSER === "webkit" ? undefined : process.env.PLAYWRIGHT_CHANNEL });

test("opens Ice Cubes' unchanged PlaceholderView and uses its original preview arguments", async ({ page }) => {
  const folder = resolve(__dirname, "fixtures/icecubes-placeholder");
  await page.goto("/");
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Open Folder", exact: true }).first().click();
  await (await chooser).setFiles(folder);
  const phone = page.getByRole("region", { name: "Phone preview" });
  await expect(phone.getByRole("heading", { name: "Nothing to see" })).toBeVisible();
  await expect(phone.getByText("This is a preview. Please try again.", { exact: true })).toBeVisible();
  await expect(phone.getByRole("img", { name: "square.and.arrow.up.trianglebadge.exclamationmark" })).toBeVisible();
  await expect(phone.getByRole("status")).toHaveText("Preview up to date");
  await expect(phone.locator(".live-error")).toHaveCount(0);
});

test("explicitly previews the original Ice Cubes file without loading unrelated native targets", async ({ page }, info) => {
  const folder = info.outputPath("Mixed native project");
  await mkdir(folder, { recursive: true });
  await copyFile(resolve(__dirname, "fixtures/icecubes-placeholder/PlaceholderView.swift"), resolve(folder, "PlaceholderView.swift"));
  // The original native extension must not be silently executed or stubbed.
  await mkdir(resolve(folder, "IceCubesActionExtension"));
  await copyFile(resolve(__dirname, "fixtures/icecubes-native/ActionRequestHandler.swift"), resolve(folder, "IceCubesActionExtension/ActionRequestHandler.swift"));
  await page.goto("/");
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Open Folder", exact: true }).first().click();
  await (await chooser).setFiles(folder);
  await page.getByRole("button", { name: "Preview file only", exact: true }).click();
  const phone = page.getByRole("region", { name: "Phone preview" });
  await expect(phone.getByRole("heading", { name: "Nothing to see" })).toBeVisible();
  await expect(phone.getByRole("note")).toContainText("not a full app build");
  await page.getByRole("button", { name: "Run", exact: true }).click();
  await expect(phone.getByRole("note")).toHaveCount(0);
  await expect(phone.getByRole("status")).toHaveText("Preview failed");
});
