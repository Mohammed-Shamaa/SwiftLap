import { expect, test, type Page } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

async function createProject(page: Page, name = "Studio check") {
  await page.goto("/");
  await page.getByRole("button", { name: "New Project", exact: true }).first().click();
  await page.getByLabel("Project name").fill(name);
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await expect(page.locator(".monaco-editor")).toBeVisible();
}

async function reopenProject(page: Page, name: string) {
  await expect(page.getByText("Saved locally", { exact: true })).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: new RegExp(`${name}.*Open project`) }).click();
}

test("edits SwiftUI, runs the counter, reloads its draft, and shows parser diagnostics", async ({ page }) => {
  await createProject(page);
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
  await reopenProject(page, "Studio check");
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
  const sections = Array.from({ length: 12 }, (_, index) => `Section${index}`);
  await Promise.all(sections.map(async (section) => {
    const directory = join(folder, "Views", section);
    await mkdir(directory, { recursive: true });
    await Promise.all(Array.from({ length: 10 }, (_, index) => {
      const name = `${section}Row${index}`;
      return writeFile(join(directory, name + ".swift"), `struct ${name}: View { var body: some View { Text("${name}") } }`);
    }));
  }));
  await Promise.all([
    writeFile(join(folder, "ContentView.swift"), "struct ContentView: View { var body: some View { Detail() } }"),
    writeFile(join(folder, "Views", "Detail.swift"), 'struct Detail: View { var body: some View { VStack { Text("Imported detail"); Section11Row9() } } }'),
  ]);
  await page.goto("/");
  const explorer = page.getByRole("complementary", { name: "File explorer" });
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Open Folder", exact: true }).first().click();
  await (await chooser).setFiles(folder);

  const projectPicker = explorer.getByRole("combobox", { name: "Open saved project" });
  await expect(projectPicker.locator("option:checked")).toHaveText("Imported");
  const preview = page.getByRole("region", { name: "Phone preview" });
  await expect(preview.getByText("Imported detail", { exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(preview.getByText("Section11Row9", { exact: true })).toBeVisible();
  await explorer.getByRole("button", { name: "Detail.swift" }).click();
  const editor = page.getByRole("textbox", { name: "Views/Detail.swift" });
  await editor.focus();
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.insertText('struct Detail: View { var body: some View { Text("Edited detail") } }');
  await page.getByRole("button", { name: "Run" }).click();
  await expect(preview.getByText("Edited detail", { exact: true })).toBeVisible();
  await expect(page.getByText("Saved locally")).toBeVisible();
  await reopenProject(page, "Imported");
  await expect(projectPicker.locator("option:checked")).toHaveText("Imported");
  await expect(preview.getByText("Edited detail", { exact: true })).toBeVisible();
  const download = page.waitForEvent("download");
  await explorer.getByRole("button", { name: "Download project ZIP" }).click();
  expect((await download).suggestedFilename()).toBe("Imported.zip");
});

test("applies a Swift syntax fix and reruns the preview", async ({ page }) => {
  await createProject(page);
  const code = page.getByRole("textbox", { name: /ContentView.swift/ });
  await code.focus();
  await page.keyboard.press("ControlOrMeta+A");
  await code.evaluate((input, contents) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData("text/plain", contents);
    input.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }));
  }, 'struct ContentView: View { var body: some View { Text("Café") }');
  await page.getByRole("button", { name: "Run", exact: true }).click();
  await page.getByRole("button", { name: /Apply fix/ }).click();
  await expect(page.getByRole("region", { name: "Phone preview" }).getByText("Café", { exact: true })).toBeVisible();
});

test("resizes the file explorer and phone using their dividers", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await createProject(page);
  await expect(page.locator(".monaco-editor")).toBeVisible();
  const divider = page.getByRole("separator", { name: "Resize phone preview" });
  const preview = page.getByRole("region", { name: "Phone preview" });
  const phone = preview.locator(".phone");
  const position = await divider.boundingBox();
  if (!position) throw new Error("Preview divider is missing");
  const initial = (await preview.boundingBox())!.width;
  expect((await phone.boundingBox())!.width).toBeGreaterThan(282);
  await page.mouse.move(position.x + position.width / 2, position.y + 80);
  await page.mouse.down();
  await page.mouse.move(position.x - 100, position.y + 80, { steps: 10 });
  await page.mouse.up();
  await expect.poll(async () => (await preview.boundingBox())!.width).toBeGreaterThan(initial + 90);
  const expanded = (await preview.boundingBox())!.width;
  await divider.press("ArrowRight");
  await expect.poll(async () => (await preview.boundingBox())!.width).toBeLessThan(expanded - 25);
  await divider.dblclick();
  await expect.poll(async () => (await preview.boundingBox())!.width).toBeCloseTo(initial, 0);

  const explorer = page.getByRole("complementary", { name: "File explorer" });
  const explorerDivider = page.getByRole("separator", { name: "Resize file explorer" });
  const explorerInitial = (await explorer.boundingBox())!.width;
  const handle = (await explorerDivider.boundingBox())!;
  await page.mouse.move(handle.x + handle.width / 2, handle.y + 80);
  await page.mouse.down();
  await page.mouse.move(handle.x + 130, handle.y + 80, { steps: 10 });
  await page.mouse.up();
  await expect.poll(async () => (await explorer.boundingBox())!.width).toBeGreaterThan(explorerInitial + 120);
  await expect.poll(async () => (await preview.boundingBox())!.width).toBeCloseTo(initial, 0);
  const explorerExpanded = (await explorer.boundingBox())!.width;
  await explorerDivider.press("ArrowLeft");
  await expect.poll(async () => (await explorer.boundingBox())!.width).toBeLessThan(explorerExpanded - 25);
  await explorerDivider.dblclick();
  await expect.poll(async () => (await explorer.boundingBox())!.width).toBeCloseTo(explorerInitial, 0);
  await page.setViewportSize({ width: 680, height: 860 });
  await expect(explorerDivider).toBeHidden();
  await expect(explorer).toBeVisible();
});

test("creates a named project and adds and renames a file in a nested folder", async ({ page }) => {
  await createProject(page, "MyApp");
  const explorer = page.getByRole("complementary", { name: "File explorer" });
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
  await createProject(page);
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
  await preview.getByRole("checkbox", { name: "Enabled" }).check();
  await expect(preview.getByText("Message: Edited")).toBeVisible();
  await expect(preview.getByText("Enabled: true")).toBeVisible();
});
