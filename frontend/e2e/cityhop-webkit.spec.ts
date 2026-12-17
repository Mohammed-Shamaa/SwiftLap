import { devices, expect, test, type APIRequestContext } from "@playwright/test";

const folder = process.env.SWIFTLAB_CITYHOP_DIR;
test.skip(!folder, "Set SWIFTLAB_CITYHOP_DIR to the extracted CityHop folder.");
test.use({ ...devices["iPhone 17 Pro Max"], browserName: "webkit", channel: undefined });

async function verifyDeployment(request: APIRequestContext) {
  const commit = process.env.SWIFTLAB_EXPECTED_COMMIT;
  if (!commit) return;
  const response = await request.get("/api/deployment", { headers: { "Cache-Control": "no-cache" } });
  expect(response.ok()).toBe(true);
  expect(await response.json()).toEqual({ commit, branch: "main" });
}

test("CityHop works on iPhone WebKit with scrolling, back gestures and sheet taps", async ({ page }) => {
  test.setTimeout(180_000);
  await verifyDeployment(page.request);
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
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Open Folder", exact: true }).first().tap();
  await (await chooser).setFiles(folder!);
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
  for (const district of ["Old Town", "Waterfront", "Arts District", "Green Belt"]) {
    await phone.getByRole("button", { name: new RegExp(district) }).tap();
    const stops = phone.locator(".live-nav-front .live-nav-link");
    await expect(stops).toHaveCount(8);
    for (let index = 0; index < 8; index++) {
      await stops.nth(index).tap();
      await expect(phone.getByText(/^Suggested stop:/)).toBeVisible();
      const planned = phone.getByRole("checkbox", { name: "Mark for my visit" });
      await planned.tap();
      await expect(phone.getByText("Marked on this screen")).toBeVisible();
      await planned.tap();
      await expect(phone.getByText("Marked on this screen")).toHaveCount(0);
      if (index === 0) {
        await phone.getByRole("button", { name: "See local travel tips" }).tap();
        await expect(phone.getByText("Download an offline map before setting out.")).toBeVisible();
        await back.tap();
        await expect(phone.getByText(/^Suggested stop:/)).toBeVisible();
      }
      await back.tap();
      await expect(stops).toHaveCount(8);
    }
    await back.tap();
    await expect(phone.getByText("THE WEEKEND EDIT")).toBeVisible();
  }
  await phone.getByRole("button", { name: "Local tips and transport" }).tap();
  await expect(phone.getByText("Download an offline map before setting out.")).toBeVisible();
  await back.tap();
  await phone.getByRole("button", { name: "Build your itinerary" }).tap();
  await phone.getByRole("textbox", { name: "Trip name" }).fill("WebKit city walk");
  await expect(phone.getByText("Current plan: WebKit city walk")).toBeVisible();
  await expect(phone.getByRole("button", { name: "Remove one stop" })).toBeDisabled();
  await phone.getByRole("button", { name: "Add a stop" }).tap();
  await phone.getByRole("button", { name: "Remove one stop" }).tap();
  await phone.getByRole("button", { name: "Add a stop" }).tap();
  await phone.getByRole("button", { name: "Add a stop" }).tap();
  const sheet = phone.getByRole("dialog", { name: "Sheet" });
  for (let attempt = 0; attempt < 2; attempt++) {
    await phone.getByRole("button", { name: "Review itinerary" }).tap();
    await expect(sheet.getByText("Planned stops: 2")).toBeVisible();
    await expect(sheet.getByText("WebKit city walk", { exact: true })).toBeVisible();
    await sheet.getByRole("button", { name: "Done" }).tap();
    await expect(sheet).toHaveCount(0);
    await expect(phone.getByText("Stops planned: 2")).toBeVisible();
  }
  const animations = await page.evaluate(() => (window as unknown as { cityHopAnimations: string[] }).cityHopAnimations);
  expect(animations).toEqual(expect.arrayContaining(["live-nav-in", "live-nav-out", "live-sheet-in"]));
  expect(failures).toEqual([]);
  await verifyDeployment(page.request);
  console.log("WebKit viewport / list / animations", page.viewportSize(), extent, animations);
});

