import { expect, test } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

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

test("opens a multi-file project, previews its nested view, and reopens it after reload", async ({ page }, testInfo) => {
  const folder = testInfo.outputPath("Imported");
  await mkdir(join(folder, "Views"), { recursive: true });
  await Promise.all([
    writeFile(join(folder, "ContentView.swift"), "struct ContentView: View { var body: some View { Detail() } }"),
    writeFile(join(folder, "Views", "Detail.swift"), 'struct Detail: View { var body: some View { Text("Imported detail") } }'),
  ]);
  await page.goto("/");
  const explorer = page.getByRole("complementary", { name: "File explorer" });
  await expect(explorer.getByRole("button", { name: "Open Folder" })).toBeEnabled();
  await page.locator('input[type="file"]').setInputFiles(folder);

  const projectPicker = explorer.getByRole("combobox", { name: "Open saved project" });
  await expect(projectPicker.locator("option:checked")).toHaveText("Imported");
  const preview = page.getByRole("region", { name: "Phone preview" });
  await expect(preview.getByText("Imported detail", { exact: true })).toBeVisible({ timeout: 30_000 });
  await explorer.getByRole("button", { name: "Detail.swift" }).click();
  const editor = page.getByRole("textbox", { name: "Views/Detail.swift" });
  await editor.focus();
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.insertText('struct Detail: View { var body: some View { Text("Edited detail") } }');
  await page.getByRole("button", { name: "Run" }).click();
  await expect(preview.getByText("Edited detail", { exact: true })).toBeVisible();
  await expect(page.getByText("Saved locally")).toBeVisible();
  await page.reload();
  await expect(projectPicker.locator("option:checked")).toHaveText("Imported");
  await expect(preview.getByText("Edited detail", { exact: true })).toBeVisible();
  const download = page.waitForEvent("download");
  await explorer.getByRole("button", { name: "Download project ZIP" }).click();
  expect((await download).suggestedFilename()).toBe("Imported.zip");
});

test("creates a named project and adds and renames a file in a nested folder", async ({ page }) => {
  await page.goto("/");
  const explorer = page.getByRole("complementary", { name: "File explorer" });
  await explorer.getByRole("button", { name: "New Project" }).click();
  await explorer.getByLabel("Project name").fill("MyApp");
  await explorer.getByRole("button", { name: "Save" }).click();
  await expect(explorer.getByRole("button", { name: "SwiftLabApp.swift" })).toBeVisible();
  await explorer.getByRole("button", { name: "New file" }).click();
  await explorer.getByLabel("File path").fill("Views/Detail.swift");
  await explorer.getByRole("button", { name: "Save" }).click();
  await expect(explorer.getByRole("button", { name: "Detail.swift" })).toBeVisible();
  await page.getByRole("button", { name: "Rename", exact: true }).click();
  await explorer.getByLabel("File path").fill("Views/Details.swift");
  await explorer.getByRole("button", { name: "Save" }).click();
  await expect(explorer.getByRole("button", { name: "Details.swift" })).toBeVisible();
});

test("updates SwiftUI text and toggle bindings interactively", async ({ page }) => {
  await page.goto("/");
  const studio = page.getByRole("region", { name: "Swift code editor" });
  const code = studio.getByRole("textbox", { name: /ContentView.swift/ });
  await code.focus();
  await page.keyboard.press("ControlOrMeta+A");
  const source = [
    "struct ContentView: View {",
    '    @State private var message = "Initial"',
    "    @State private var enabled = false",
    "    var body: some View {",
    "        VStack {",
    '            TextField("Message", text: $message)',
    '            Toggle("Enabled", isOn: $enabled)',
    '            Text("Message: \\(message)")',
    '            Text("Enabled: \\(enabled)")',
    "        }",
    "    }",
    "}",
  ].join("\n");
  await code.evaluate((input, contents) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData("text/plain", contents);
    input.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }));
  }, source);
  await page.getByRole("button", { name: "Run", exact: true }).click();
  const preview = page.getByRole("region", { name: "Phone preview" });
  await expect(preview.getByText("Message: Initial")).toBeVisible();
  await preview.getByRole("textbox", { name: "Message" }).fill("Edited");
  await preview.getByRole("switch", { name: "Enabled" }).check();
  await expect(preview.getByText("Message: Edited")).toBeVisible();
  await expect(preview.getByText("Enabled: true")).toBeVisible();
});
