import { expect, test } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

test("fetches a public GitHub dependency and runs SwiftPM offline", async ({ page }, info) => {
  const folder = info.outputPath("GitHub Swift Package");
  await mkdir(join(folder, "Sources", "App"), { recursive: true });
  await writeFile(join(folder, "Package.swift"), `// swift-tools-version: 6.0
import PackageDescription
let package = Package(name: "SwiftLabPackage", dependencies: [
    .package(url: "https://github.com/apple/swift-log.git", exact: "1.6.4")
], targets: [
    .executableTarget(name: "Alternate"),
    .executableTarget(name: "App", dependencies: [.product(name: "Logging", package: "swift-log")])
])
`);
  await writeFile(join(folder, "Sources", "App", "main.swift"), `import Logging
let logger = Logger(label: "swiftlab.github.smoke")
print("Dependency works: " + logger.label)
`);
  await mkdir(join(folder, "Sources", "Alternate"), { recursive: true });
  await writeFile(join(folder, "Sources", "Alternate", "main.swift"), 'print("Unexpected executable")');
  await page.goto("/");
  const run = page.waitForResponse((response) => response.url().endsWith("/api/swift-run"), { timeout: 65_000 });
  await page.getByLabel("Project folder").setInputFiles(folder);
  await run;
  await page.getByRole("textbox", { name: "SwiftPM executable product" }).fill("App");
  const selectedRun = page.waitForResponse((response) => response.url().endsWith("/api/swift-run"), { timeout: 65_000 });
  await page.getByRole("button", { name: "Run", exact: true }).click();
  const response = await selectedRun;
  const result = await response.json();
  expect(result).toMatchObject({ engine: "Swift 6.2 · Linux", exitCode: 0 });
  expect(result.output).toContain("Dependency works: swiftlab.github.smoke");
  await expect(page.getByRole("tabpanel").getByText(/Dependency works: swiftlab.github.smoke/)).toBeVisible();
});
