import { expect, test } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { trailBoardProject } from "./fixtures/trailboard";
import { verifyDeployment } from "./deployment";

test.use({
  browserName: process.env.SWIFTLAB_PREVIEW_BROWSER === "webkit" ? "webkit" : "chromium",
  channel: process.env.SWIFTLAB_PREVIEW_BROWSER === "webkit" ? undefined : process.env.PLAYWRIGHT_CHANNEL,
  viewport: { width: 430, height: 932 }, isMobile: true, hasTouch: true,
});

test("TrailBoard imports a large SwiftPM UI app, navigates, filters and shares control state between tabs", async ({ page }, info) => {
  test.setTimeout(180_000);
  await verifyDeployment(page.request);
  const failures: string[] = [];
  page.on("pageerror", error => failures.push(error.message));
  const folder = info.outputPath("TrailBoard");
  const files = trailBoardProject();
  await Promise.all(Object.entries(files).map(async ([path, source]) => {
    const target = join(folder, path);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, source);
  }));
  await page.goto("/");
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Open Folder", exact: true }).first().tap();
  await (await chooser).setFiles(folder);
  const phone = page.getByRole("region", { name: "Phone preview" });
  const planner = phone.getByRole("tabpanel", { name: "Planner", exact: true });
  const summary = phone.getByRole("tabpanel", { name: "Summary", exact: true });
  await expect(phone.getByText("TrailBoard", { exact: true })).toBeVisible();
  await expect(phone.getByRole("button", { name: /Route \d+ Walking guide/ })).toHaveCount(160);
  const grid = phone.locator(".live-grid");
  expect(await grid.evaluate(node => getComputedStyle(node).gridTemplateColumns.split(" ").length)).toBe(2);
  const explore = phone.getByRole("tabpanel", { name: "Explore", exact: true });
  const scroll = explore.locator(".live-scroll").first();
  await scroll.evaluate(node => node.scrollBy({ top: 320, behavior: "smooth" }));
  await expect.poll(() => scroll.evaluate(node => node.scrollTop)).toBeGreaterThan(200);
  let previous = -1;
  let stable = 0;
  await expect.poll(async () => {
    const current = await scroll.evaluate(node => node.scrollTop);
    stable = Math.abs(current - previous) < .5 ? stable + 1 : 0;
    previous = current;
    return stable;
  }).toBeGreaterThanOrEqual(2);
  const scrollPosition = await scroll.evaluate(node => node.scrollTop);
  await phone.getByRole("tab", { name: "Planner", exact: true }).tap();
  await phone.getByRole("button", { name: "Increase Supplies" }).tap();
  await phone.getByRole("button", { name: "Increase Supplies" }).tap();
  await expect(planner.getByText("Supplies: 4", { exact: true })).toBeVisible();
  const slider = phone.getByRole("slider", { name: "Distance" });
  await slider.focus();
  await slider.press("End");
  await expect(slider).toHaveValue("20");
  for (let step = 0; step < 6; step++) await slider.press("ArrowLeft");
  await expect(planner.getByText("Distance: 14 km", { exact: true })).toBeVisible();
  await expect(phone.getByRole("progressbar", { name: "Distance goal" })).toHaveAttribute("value", "0.7");
  await phone.getByRole("radio", { name: "Fast", exact: true }).check();
  await expect(phone.getByText("Pace: Fast", { exact: true })).toBeVisible();
  for (let attempt = 0; attempt < 2; attempt++) {
    await phone.getByRole("button", { name: "Trip summary", exact: true }).tap();
    const sheet = phone.getByRole("dialog", { name: "Sheet" });
    await expect(sheet.getByText("Packed supplies: 4")).toBeVisible();
    await expect(sheet.getByText("Planned distance: 14 km")).toBeVisible();
    await sheet.getByRole("button", { name: "Done", exact: true }).tap();
    await expect(sheet).toHaveCount(0);
  }
  await phone.getByRole("tab", { name: "Summary", exact: true }).tap();
  await expect(summary.getByText("Supplies: 4", { exact: true })).toBeVisible();
  await expect(phone.getByText("Ready for the trail", { exact: true })).toBeVisible();
  await phone.getByRole("tab", { name: "Explore", exact: true }).tap();
  await expect.poll(() => scroll.evaluate(node => node.scrollTop)).toBeCloseTo(scrollPosition, 0);
  await phone.getByRole("textbox", { name: "Search routes" }).fill("160");
  await expect(phone.getByRole("button", { name: /Route \d+ Walking guide/ })).toHaveCount(1);
  await phone.getByRole("combobox", { name: "Region" }).selectOption({ label: "Coast" });
  await phone.getByRole("button", { name: "Route 160 Walking guide" }).tap();
  await phone.getByRole("checkbox", { name: "Save route" }).check();
  await expect(phone.getByText("Route saved", { exact: true })).toBeVisible();
  const detail = phone.locator(".live-nav-front .live-navigation-page").last();
  const box = (await detail.boundingBox())!;
  const start = { identifier: 1, clientX: box.x + 6, clientY: box.y + 100 };
  await detail.dispatchEvent("touchstart", { touches: [start], changedTouches: [start] });
  await detail.dispatchEvent("touchend", { touches: [], changedTouches: [{ ...start, clientX: start.clientX + 100 }] });
  await expect(phone.getByText("Route saved", { exact: true })).toHaveCount(0);
  await expect(phone.getByRole("textbox", { name: "Search routes" })).toHaveValue("160");
  await expect(phone.getByRole("combobox", { name: "Region" })).toHaveValue("1");
  await phone.getByRole("tab", { name: "Planner", exact: true }).tap();
  await expect(phone.getByText("Pace: Fast", { exact: true })).toBeVisible();
  await expect(planner.getByText("Supplies: 4", { exact: true })).toBeVisible();
  await expect(phone.locator(".live-error")).toHaveCount(0);
  await expect.poll(() => page.locator(".saved").textContent()).toBe("Saved locally");
  // Verify imported application/library sources were preserved byte for byte.
  const exported = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("swiftlab-studio", 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const stored = await new Promise<{ path: string; content: unknown }[][]>(resolve => {
      const request = db.transaction("files").objectStore("files").getAll();
      request.onsuccess = () => resolve(request.result);
    });
    db.close();
    return Object.fromEntries(stored.flat().map(file => [file.path, file.content]));
  });
  expect(exported).toEqual(files);
  expect(failures).toEqual([]);
  await verifyDeployment(page.request);
});
