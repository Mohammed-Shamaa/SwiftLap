import { devices, expect, test } from "@playwright/test";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

const folder = process.env.SWIFTLAB_CITYHOP_DIR;
test.skip(!folder, "Set SWIFTLAB_CITYHOP_DIR to the extracted CityHop folder.");
test.use({ ...devices["iPhone 17 Pro Max"], browserName: "webkit", channel: undefined });

test("CityHop works on iPhone WebKit with scrolling, back gestures and sheet taps", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.addInitScript(() => {
    const animations: string[] = [];
    Object.assign(window, { cityHopAnimations: animations });
    document.addEventListener("animationend", (event) => {
      if (event.animationName.startsWith("live-")) animations.push(event.animationName);
    });
  });
  const failures: string[] = [];
  page.on("pageerror", (error) => failures.push(error.message));
  await page.goto("/");
  // The Windows WebKit build cannot reliably read directory-upload handles,
  // even on a blank HTML page. Keep the project bytes and relative paths intact
  // and exercise the application's regular input change handler with Files.
  const entries = await readdir(folder!, { recursive: true, withFileTypes: true });
  const files = await Promise.all(entries.filter((entry) => entry.isFile()).map(async (entry) => {
    const filePath = path.join(entry.parentPath, entry.name);
    return { path: "CityHop/" + path.relative(folder!, filePath).split(path.sep).join("/"),
      bytes: (await readFile(filePath)).toString("base64") };
  }));
  await page.getByLabel("Project folder").evaluate((input: HTMLInputElement, selected) => {
    const transfer = new DataTransfer();
    for (const item of selected) {
      const data = Uint8Array.from(atob(item.bytes), (char) => char.charCodeAt(0));
      const file = new File([data], item.path.split("/").at(-1)!);
      Object.defineProperty(file, "webkitRelativePath", { value: item.path });
      transfer.items.add(file);
    }
    input.files = transfer.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }, files);
  const phone = page.getByRole("region", { name: "Phone preview" });
  await expect(phone.getByText("THE WEEKEND EDIT")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
  await phone.getByRole("button", { name: /Old Town/ }).tap();
  const list = phone.locator(".live-nav-front .live-list").last();
  await expect(list.getByText("Places to visit")).toBeVisible();
  await list.scrollIntoViewIfNeeded();
  const before = await page.evaluate(() => window.scrollY);
  const extent = await list.evaluate((node) => ({ height: node.clientHeight, content: node.scrollHeight }));
  expect(extent.content).toBeGreaterThan(extent.height);
  // Mobile WebKit exposes neither wheel input nor native touch dragging in
  // Playwright. Check its real scroll container and smooth scrolling directly.
  await list.evaluate((node) => node.scrollBy({ top: 180, behavior: "smooth" }));
  await expect.poll(() => list.evaluate((node) => node.scrollTop)).toBeGreaterThan(0);
  expect(await page.evaluate(() => window.scrollY)).toBe(before);

  await phone.getByRole("button", { name: /Clocktower Square/ }).tap();
  await expect(phone.getByText("Suggested stop: 20 min")).toBeVisible();
  const back = phone.getByRole("button", { name: "Go to previous screen" });
  const detail = back.locator("xpath=ancestor::div[contains(@class,'live-navigation-page')][1]");
  await detail.scrollIntoViewIfNeeded();
  const box = (await detail.boundingBox())!;
  const url = page.url();
  // WebKit exposes taps through Playwright. Exercise the app's swipe handler
  // with TouchEvents, as documented by Playwright for legacy touch gestures.
  const point = { identifier: 1, clientX: box.x + 6, clientY: box.y + 120 };
  await detail.dispatchEvent("touchstart", { touches: [point], targetTouches: [point], changedTouches: [point] });
  for (let step = 1; step <= 5; step++) {
    const moved = { ...point, clientX: point.clientX + step * 18 };
    await detail.dispatchEvent("touchmove", { touches: [moved], targetTouches: [moved], changedTouches: [moved] });
  }
  await detail.dispatchEvent("touchend", {
    touches: [], targetTouches: [], changedTouches: [{ ...point, clientX: point.clientX + 90 }],
  });
  await expect(phone.getByText("Suggested stop: 20 min")).toHaveCount(0);
  await expect(phone.getByRole("button", { name: /Clocktower Square/ })).toBeVisible();
  expect(page.url()).toBe(url);
  await back.tap();
  await phone.getByRole("button", { name: "Build your itinerary" }).tap();
  await phone.getByRole("button", { name: "Add a stop" }).tap();
  await phone.getByRole("button", { name: "Add a stop" }).tap();
  const sheet = phone.getByRole("dialog", { name: "Sheet" });
  for (let attempt = 0; attempt < 2; attempt++) {
    await phone.getByRole("button", { name: "Review itinerary" }).tap();
    await expect(sheet.getByText("Planned stops: 2")).toBeVisible();
    await sheet.getByRole("button", { name: "Done" }).tap();
    await expect(sheet).toHaveCount(0);
    await expect(phone.getByText("Stops planned: 2")).toBeVisible();
  }
  const animations = await page.evaluate(() => (window as unknown as { cityHopAnimations: string[] }).cityHopAnimations);
  expect(animations).toEqual(expect.arrayContaining(["live-nav-in", "live-nav-out", "live-sheet-in"]));
  expect(failures).toEqual([]);
  console.log("WebKit viewport / list / animations", page.viewportSize(), extent, animations);
});

