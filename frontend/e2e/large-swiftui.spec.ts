import { expect, test } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

test("renders and interacts with a 97-file SwiftUI project", async ({ page }, info) => {
  const folder = info.outputPath("Large SwiftUI Preview");
  await mkdir(join(folder, "Rows"), { recursive: true });
  const rows = Array.from({ length: 96 }, (_, i) => i + 1);
  await Promise.all(rows.map((i) => writeFile(join(folder, "Rows", `Row${i}.swift`), `
    import SwiftUI
    struct Row${i}: View {
      var body: some View { Text("Project item ${i}") }
    }
  `)));
  await writeFile(join(folder, "ContentView.swift"), `
    import SwiftUI
    struct ContentView: View {
      @State private var selected = 0
      @State private var name = ""
      @State private var enabled = false
      var body: some View {
        List {
          Section("Project dashboard") {
            Text("Selected: \\(selected)")
            Button("Select item") { selected += 1 }
            TextField("Project title", text: $name)
            Text("Title: \\(name)")
            Toggle("Show details", isOn: $enabled)
            if enabled {
              Text("Details enabled")
              ForEach(1..<31) { index in
                Text("Dynamic item \\(index)")
              }
            }
            LazyVStack {
              ${rows.map((i) => `Row${i}()`).join("\n")}
            }
          }
        }
      }
    }
  `);
  await page.goto("/");
  await page.getByLabel("Project folder").setInputFiles(folder);
  const phone = page.getByRole("region", { name: "Phone preview" });
  await expect(phone.getByText("Project dashboard")).toBeVisible();
  await expect(phone.getByText(/^Project item \d+$/)).toHaveCount(96);
  await expect(phone.getByText("Selected: 0")).toBeVisible();
  const select = phone.getByRole("button", { name: "Select item" });
  await select.click();
  await select.click();
  await expect(phone.getByText("Selected: 2")).toBeVisible();
  await phone.getByRole("textbox", { name: "Project title" }).fill("Kitchen inventory");
  await expect(phone.getByText("Title: Kitchen inventory")).toBeVisible();
  await phone.getByRole("checkbox", { name: "Show details" }).check();
  await expect(phone.getByText("Details enabled")).toBeVisible();
  await expect(phone.getByText(/^Dynamic item \d+$/)).toHaveCount(30);
});
