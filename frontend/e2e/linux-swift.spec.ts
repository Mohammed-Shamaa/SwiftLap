import { expect, test } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

test("official Linux Swift runs two files in Console", async ({ page }, info) => {
  const folder = info.outputPath("Linux Swift smoke");
  await mkdir(folder, { recursive: true });
  await Promise.all([
    writeFile(join(folder, "main.swift"), 'print(square(7))'),
    writeFile(join(folder, "Math.swift"), 'func square<T: BinaryInteger>(_ n: T) -> T { n * n }'),
  ]);
  await page.goto("/");
  const run = page.waitForResponse((response) => response.url().endsWith("/api/swift-run"));
  await page.getByLabel("Project folder").setInputFiles(folder);
  const response = await run;
  expect(await response.json()).toMatchObject({ engine: "Swift 6.2 · Linux", exitCode: 0, output: "49\n" });
  await expect(page.getByRole("tabpanel").getByText("49", { exact: true })).toBeVisible();
});
