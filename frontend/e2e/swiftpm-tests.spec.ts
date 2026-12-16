import { expect, test } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

test("runs SwiftPM library tests and shows the report in Console", async ({ page }, info) => {
  const folder = info.outputPath("SwiftPM Library Tests");
  await mkdir(join(folder, "Sources", "MathKit"), { recursive: true });
  await mkdir(join(folder, "Tests", "MathKitTests"), { recursive: true });
  await Promise.all([
    writeFile(join(folder, "Package.swift"), `// swift-tools-version: 6.0
import PackageDescription
let package = Package(name: "MathKit", targets: [
    .target(name: "MathKit"), .testTarget(name: "MathKitTests", dependencies: ["MathKit"])
])
`),
    writeFile(join(folder, "Sources", "MathKit", "Square.swift"), 'public func square(_ n: Int) -> Int { n * n }'),
    writeFile(join(folder, "Tests", "MathKitTests", "SquareTests.swift"), `import XCTest
import MathKit
final class SquareTests: XCTestCase {
    func testSquare() { XCTAssertEqual(square(7), 49) }
}
`),
  ]);
  await page.goto("/");
  const initial = page.waitForResponse((res) => res.url().endsWith("/api/swift-run"));
  await page.getByLabel("Project folder").setInputFiles(folder);
  await initial;
  const run = page.waitForResponse((res) => res.url().endsWith("/api/swift-run"), { timeout: 65_000 });
  await page.getByRole("button", { name: "Test Package", exact: true }).click();
  expect(await (await run).json()).toMatchObject({ engine: "Swift 6.2 · Linux", exitCode: 0 });
  await expect(page.getByRole("tabpanel")).toContainText("Executed 1 test, with 0 failures");
});
