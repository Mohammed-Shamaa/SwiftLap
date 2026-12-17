import { expect, test, type Page } from "@playwright/test";

const folder = process.env.SWIFTLAB_CITYHOP_DIR;
test.skip(!folder, "Set SWIFTLAB_CITYHOP_DIR to the extracted CityHop folder.");

async function openCityHop(page: Page) {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.addInitScript(() => {
    const motion: { name: string; seconds: number }[] = [];
    Object.assign(window, { cityHopMotion: motion });
    document.addEventListener("animationend", (event) => {
      if (event.animationName.startsWith("live-")) motion.push({ name: event.animationName, seconds: event.elapsedTime });
    });
  });
  await page.goto("/");
  await page.getByLabel("Project folder").setInputFiles(folder!);
  const phone = page.getByRole("region", { name: "Phone preview" });
  await expect(phone.getByText("THE WEEKEND EDIT")).toBeVisible();
  return phone;
}

async function completed(page: Page, animation: string) {
  await expect.poll(() => page.evaluate((name) =>
    (window as unknown as { cityHopMotion: { name: string; seconds: number }[] }).cityHopMotion
      .some((item) => item.name === name && item.seconds >= 0.19), animation)).toBe(true);
}

test("CityHop scrolls inside the phone on a district guide", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const phone = await openCityHop(page);
  await phone.getByRole("button", { name: /Old Town/ }).click();
  await completed(page, "live-nav-in");
  const list = phone.locator(".live-nav-front .live-list").last();
  await expect(list.getByText("Places to visit")).toBeVisible();
  const extent = await list.evaluate((node) => ({ height: node.clientHeight, scrollHeight: node.scrollHeight }));
  console.log("CityHop guide viewport / content:", extent);
  expect(extent.scrollHeight).toBeGreaterThan(extent.height);
  const before = await page.evaluate(() => window.scrollY);
  await list.hover({ position: { x: 30, y: 100 } });
  await page.mouse.wheel(0, 350);
  await expect.poll(() => list.evaluate((node) => node.scrollTop)).toBeGreaterThan(0);
  expect(await page.evaluate(() => window.scrollY)).toBe(before);
});

test.describe("CityHop iPhone touch navigation", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test("opens detail screens, returns by edge swipe, and animates the itinerary sheet", async ({ page, context }) => {
    const phone = await openCityHop(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await phone.getByRole("button", { name: /Old Town/ }).tap();
    await completed(page, "live-nav-in");
    const cdp = await context.newCDPSession(page);
    const guide = phone.locator(".live-nav-front .live-list").last();
    await guide.scrollIntoViewIfNeeded();
    const guideBox = (await guide.boundingBox())!;
    const touchX = guideBox.x + guideBox.width / 2;
    const touchY = guideBox.y + guideBox.height * 0.7;
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: touchX, y: touchY }] });
    for (let i = 1; i <= 6; i++) {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: touchX, y: touchY - i * 22 }] });
      await page.waitForTimeout(30);
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect.poll(() => guide.evaluate((node) => node.scrollTop)).toBeGreaterThan(0);
    await phone.getByRole("button", { name: /Clocktower Square/ }).tap();
    await expect(phone.getByText("Suggested stop: 20 min")).toBeVisible();
    const back = phone.getByRole("button", { name: "Go to previous screen" });
    const detail = back.locator("xpath=ancestor::div[contains(@class,'live-navigation-page')][1]");
    await detail.scrollIntoViewIfNeeded();
    const box = (await detail.boundingBox())!;
    const x = box.x + 6;
    const y = box.y + Math.min(160, box.height / 2);
    const url = page.url();
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    for (let i = 1; i <= 5; i++) {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x + i * 18, y }] });
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect(phone.getByText("Suggested stop: 20 min")).toHaveCount(0);
    await completed(page, "live-nav-out");
    await expect(phone.getByRole("button", { name: /Clocktower Square/ })).toBeVisible();
    expect(page.url()).toBe(url);

    await back.tap();
    await phone.getByRole("button", { name: "Build your itinerary" }).tap();
    await phone.getByRole("button", { name: "Add a stop" }).tap();
    await phone.getByRole("button", { name: "Add a stop" }).tap();
    await phone.getByRole("button", { name: "Review itinerary" }).tap();
    const sheet = phone.getByRole("dialog", { name: "Sheet" });
    await expect(sheet.getByText("Planned stops: 2")).toBeVisible();
    await completed(page, "live-sheet-in");
    await sheet.getByRole("button", { name: "Done" }).tap();
    await expect(sheet).toHaveCount(0);
    await expect(phone.getByText("Stops planned: 2")).toBeVisible();
    await phone.getByRole("button", { name: "Review itinerary" }).tap();
    await expect(sheet.getByText("Planned stops: 2")).toBeVisible();
    await sheet.getByRole("button", { name: "Done" }).tap();
    await expect(sheet).toHaveCount(0);
    console.log("Completed animations:", await page.evaluate(() => (window as unknown as { cityHopMotion: unknown }).cityHopMotion));
  });
});
