import { expect, test } from "@playwright/test";

test("edits SwiftUI, runs the counter, reloads its draft, and shows parser diagnostics", async ({ page }) => {
  await page.goto("/");
  const preview = page.getByRole("region", { name: "Phone preview" });
  const status = preview.getByRole("status");
  await expect(status).toHaveText("Preview up to date", { timeout: 30_000 });
  await preview.getByRole("button", { name: "+" }).click();
  await expect(preview.getByText("1", { exact: true })).toBeVisible();

  const code = page.getByRole("textbox", { name: /ContentView.swift/ });
  await code.focus();
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.insertText(`import SwiftUI
struct ContentView: View {
    @State private var count = 10
    var body: some View {
        HStack {
            Text("Steps: \\(count)")
            Button("Add") { count += 2 }
        }
    }
}`);
  await page.getByRole("button", { name: "Run" }).click();
  await expect(preview.getByText("Steps: 10")).toBeVisible();
  await preview.getByRole("button", { name: "Add" }).click();
  await expect(preview.getByText("Steps: 12")).toBeVisible();
  await page.reload();
  await expect(preview.getByText("Steps: 10")).toBeVisible();

  await code.focus();
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.insertText("struct ContentView: View { var body: some View { Slider() } }");
  await page.getByRole("button", { name: "Run" }).click();
  await expect(status).toHaveText("Preview failed");
  await expect(page.getByRole("button", { name: /Slider is not supported.*\[1:50\]/ })).toBeVisible();
});
