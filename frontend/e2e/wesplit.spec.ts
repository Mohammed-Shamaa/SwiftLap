import { expect, test } from "@playwright/test";
import { verifyDeployment } from "./deployment";

const folder = process.env.SWIFTLAB_WESPLIT_DIR;
test.use({ browserName: process.env.SWIFTLAB_PREVIEW_BROWSER === "webkit" ? "webkit" : "chromium",
  channel: process.env.SWIFTLAB_PREVIEW_BROWSER === "webkit" ? undefined : process.env.PLAYWRIGHT_CHANNEL });
test.skip(!folder, "Set SWIFTLAB_WESPLIT_DIR to the original WeSplit checkout.");

test("opens the original open-source WeSplit and calculates a shared bill", async ({ page }) => {
  await verifyDeployment(page.request);
  await page.goto("/");
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Open Folder", exact: true }).first().click();
  await (await chooser).setFiles(folder!);
  const phone = page.getByRole("region", { name: "Phone preview" });
  await expect(phone.getByText("weSplit", { exact: true })).toBeVisible();
  await phone.getByRole("textbox", { name: "Amount" }).fill("100");
  await expect(phone.getByText("$120.00", { exact: true })).toBeVisible();
  await expect(phone.getByText("$30.00", { exact: true })).toBeVisible();
  await phone.getByRole("button", { name: "Done", exact: true }).click();
  await expect(phone.getByRole("button", { name: "Done", exact: true })).toHaveCount(0);
  await phone.getByRole("radio", { name: "15%", exact: true }).check();
  await expect(phone.getByText("$115.00", { exact: true })).toBeVisible();
  await expect(phone.getByText("$28.75", { exact: true })).toBeVisible();
  await phone.getByRole("button", { name: "tip: 15%", exact: true }).click();
  await phone.getByRole("button", { name: "25%", exact: true }).click();
  await expect(phone.getByRole("button", { name: "25%", exact: true })).toHaveAttribute("aria-pressed", "true");
  await phone.getByRole("button", { name: "Go to previous screen" }).click();
  await expect(phone.getByText("$125.00", { exact: true })).toBeVisible();
  await expect(phone.getByText("$31.25", { exact: true })).toBeVisible();
  const amount = phone.getByRole("textbox", { name: "Amount" });
  await amount.fill("100");
  await amount.press("End");
  for (const key of [".", "5", "0"]) await amount.press(key);
  await expect(amount).toHaveValue("100.50");
  await expect(phone.getByText("$125.63", { exact: true })).toBeVisible();
  await expect(phone.getByText("$31.41", { exact: true })).toBeVisible();
  await verifyDeployment(page.request);
});
