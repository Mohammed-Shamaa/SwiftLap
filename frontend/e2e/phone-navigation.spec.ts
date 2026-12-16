import { expect, test } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

test("FieldKit scrolls inside the phone and keeps position after dismissing Trip summary", async ({ page }) => {
  const folder = process.env.SWIFTLAB_FIELDKIT_DIR;
  test.skip(!folder, "Set SWIFTLAB_FIELDKIT_DIR to the original extracted FieldKit folder.");
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  await page.getByLabel("Project folder").setInputFiles(folder!);
  const phone = page.getByRole("region", { name: "Phone preview" });
  const list = phone.locator(".live-list").first();
  await expect(phone.getByText("FieldKit", { exact: true })).toBeVisible();
  await phone.getByRole("button", { name: "Increase Water bottles" }).click();
  await phone.getByRole("button", { name: "Increase Food packs" }).click();
  const pageScroll = await page.evaluate(() => window.scrollY);
  const box = (await list.boundingBox())!;
  expect(await list.evaluate((element) => element.scrollHeight - element.clientHeight)).toBeGreaterThan(0);
  await page.mouse.move(box.x + box.width / 2, box.y + Math.min(160, box.height / 2));
  await page.mouse.wheel(0, 170);
  await expect.poll(() => list.evaluate((element) => element.scrollTop), { timeout: 6000 }).toBeGreaterThan(0);
  expect(await page.evaluate(() => window.scrollY)).toBe(pageScroll);

  const review = phone.getByRole("button", { name: "Review trip" });
  await review.scrollIntoViewIfNeeded();
  const before = await list.evaluate((element) => element.scrollTop);
  expect(before).toBeGreaterThan(0);
  await review.click();
  const sheet = phone.getByRole("dialog", { name: "Sheet" });
  await expect(sheet.getByText("Trip summary", { exact: true })).toBeVisible();
  await expect(sheet.getByText("Total supplies: 2")).toBeVisible();
  await sheet.getByRole("button", { name: "Done" }).click();
  await expect(sheet).toHaveCount(0);
  const after = await list.evaluate((element) => element.scrollTop);
  expect(after).toBeCloseTo(before, 1);
  console.log(`FieldKit list scrollTop before/after sheet: ${before} / ${after}.`);
});

test.describe("mobile preview", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test("taps NavigationLink and swipes from the preview edge to go back", async ({ page, context }, info) => {
    const folder = info.outputPath("Navigation Smoke");
    await mkdir(folder, { recursive: true });
    await writeFile(join(folder, "ContentView.swift"), `
import SwiftUI
struct ContentView: View {
    var body: some View {
        NavigationStack {
            List {
                NavigationLink("Open trail details") { TrailDetails() }
                ForEach(1..<50) { index in
                    Text("Trail \\(index)")
                }
            }
            .navigationTitle("Trail catalog")
        }
    }
}
struct TrailDetails: View {
    var body: some View {
        VStack {
            Text("Trail details are open")
        }.navigationTitle("Trail details")
    }
}
`);
    await page.goto("/");
    await page.getByLabel("Project folder").setInputFiles(folder);
    const phone = page.getByRole("region", { name: "Phone preview" });
    await phone.getByRole("button", { name: "Open trail details", exact: true }).tap();
    await expect(phone.getByText("Trail details are open", { exact: true })).toBeVisible();
    const back = phone.getByRole("button", { name: "Go to previous screen" });
    await expect(back).toBeVisible();
    const screen = back.locator("xpath=ancestor::div[contains(@class,'live-navigation-page')][1]");
    await screen.scrollIntoViewIfNeeded();
    const box = (await screen.boundingBox())!;
    const x = box.x + 6;
    const y = box.y + Math.min(180, box.height / 2);
    const cdp = await context.newCDPSession(page);
    const url = page.url();
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    for (let i = 1; i <= 5; i++) {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x + i * 18, y }] });
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect(phone.getByText("Trail details are open", { exact: true })).toHaveCount(0);
    await expect(phone.getByRole("button", { name: "Open trail details", exact: true })).toBeVisible();
    expect(page.url()).toBe(url);
  });
});
