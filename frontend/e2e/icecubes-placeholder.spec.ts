import { expect, test } from "@playwright/test";
import { resolve } from "node:path";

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
