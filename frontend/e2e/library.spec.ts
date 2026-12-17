import { expect, test } from "@playwright/test";

test("recovers an offline edit after closing the tab and deletes the project", async ({ page, context }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "New Project" }).first().click();
  await page.getByLabel("Project name").fill("Offline recovery check");
  await page.getByRole("button", { name: "Create", exact: true }).click();
  const editor = page.getByRole("textbox", { name: /ContentView.swift/ });
  await editor.focus();
  await context.setOffline(true);
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.insertText('import SwiftUI\nstruct ContentView: View { var body: some View { Text("Recovered offline edit") } }');
  await page.close();
  await context.setOffline(false);
  const reopened = await context.newPage();
  await reopened.goto("/");
  await reopened.getByRole("button", { name: /Offline recovery check.*Open project/ }).click();
  await expect(reopened.locator(".view-lines")).toContainText("Recovered offline edit");
  await reopened.getByRole("button", { name: "Projects", exact: true }).click();
  reopened.once("dialog", (dialog) => dialog.accept());
  await reopened.getByRole("button", { name: "Delete Offline recovery check" }).click();
  await expect(reopened.getByRole("button", { name: /Offline recovery check/ })).toHaveCount(0);
  await reopened.reload();
  await expect(reopened.getByRole("heading", { name: "My Projects" })).toBeVisible();
  await expect(reopened.getByRole("button", { name: /Offline recovery check/ })).toHaveCount(0);
});
