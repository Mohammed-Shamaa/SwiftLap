import { devices, expect, test } from "@playwright/test";
import { verifyDeployment } from "./deployment";

const folder = process.env.SWIFTLAB_HABITTRACKER_DIR;
test.skip(!folder, "Set SWIFTLAB_HABITTRACKER_DIR to the original HabitTracker folder.");
test.use({ ...devices["iPhone 17 Pro Max"], browserName: "webkit", channel: undefined });

test("imports the original HabitTracker, adds and counts habits, restores them and deletes", async ({ page }) => {
  test.setTimeout(180_000);
  await verifyDeployment(page.request);
  const chooser = page.waitForEvent("filechooser");
  await page.goto("/");
  await page.getByRole("button", { name: "Open Folder", exact: true }).first().click();
  await (await chooser).setFiles(folder!);
  const phone = page.getByRole("region", { name: "Phone preview" });
  await expect(phone.getByRole("button", { name: "New Habit" })).toBeVisible();
  await expect.poll(async () => {
    const errors = await page.locator(".project-error").allTextContents();
    return errors.length ? errors.join("\n") : page.locator(".saved").textContent();
  }).toBe("Saved locally");
  await phone.getByRole("button", { name: "New Habit" }).tap();
  let sheet = phone.getByRole("dialog", { name: "Sheet" });
  await sheet.getByRole("textbox", { name: "Habit Name" }).fill("Read books");
  await sheet.getByRole("textbox", { name: "Habit Description" }).fill("Read every day");
  await sheet.getByRole("button", { name: "Save", exact: true }).tap();
  await expect(sheet).toHaveCount(0);
  await phone.getByRole("button", { name: /Read books Read every day/ }).tap();
  await phone.getByRole("button", { name: "Increase Count" }).tap();
  await expect(phone.getByText("1", { exact: true })).toBeVisible();
  await phone.getByRole("button", { name: "Go to previous screen" }).tap();
  const row = phone.locator(".live-swipe-row");
  await row.scrollIntoViewIfNeeded();
  const box = (await row.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  const point = { identifier: 1, clientX: x, clientY: y };
  await row.dispatchEvent("touchstart", { touches: [point], targetTouches: [point], changedTouches: [point] });
  for (let step = 1; step <= 5; step++) {
    const moved = { ...point, clientX: x + step * 13 };
    await row.dispatchEvent("touchmove", { touches: [moved], targetTouches: [moved], changedTouches: [moved] });
  }
  await row.dispatchEvent("touchend", { touches: [], targetTouches: [], changedTouches: [{ ...point, clientX: x + 65 }] });
  await phone.getByRole("button", { name: "Increase", exact: true }).tap();
  await expect.poll(() => page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith("swiftlab-app:")).flatMap(key => JSON.parse(localStorage.getItem(key) ?? "[]"))[0]?.count)).toBe(2);
  await page.reload();
  await page.getByRole("button", { name: /HabitTracker.*Open project/ }).click();
  await expect(phone.getByText("Read books", { exact: true })).toBeVisible();
  await phone.getByRole("button", { name: /Read books Read every day/ }).tap();
  await expect(phone.getByText("2", { exact: true })).toBeVisible();
  await phone.getByRole("button", { name: "Go to previous screen" }).tap();
  await phone.getByRole("button", { name: "New Habit" }).tap();
  sheet = phone.getByRole("dialog", { name: "Sheet" });
  await sheet.getByRole("button", { name: "Cancel" }).tap();
  await expect(sheet).toHaveCount(0);
  await phone.getByRole("button", { name: "Edit", exact: true }).tap();
  await phone.getByRole("button", { name: "Delete row" }).tap();
  await expect(phone.getByText("Read books", { exact: true })).toHaveCount(0);
  await page.reload();
  await page.getByRole("button", { name: /HabitTracker.*Open project/ }).click();
  await expect(phone.getByRole("button", { name: "New Habit" })).toBeVisible();
  await expect(phone.getByText("Read books", { exact: true })).toHaveCount(0);
  await verifyDeployment(page.request);
});
