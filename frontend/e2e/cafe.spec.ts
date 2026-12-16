import { expect, test } from "@playwright/test";

const folder = process.env.SWIFTLAB_CAFE_DIR;

test("runs the original Campus Café project without editing its Swift source", async ({ page }) => {
  test.skip(!folder, "Set SWIFTLAB_CAFE_DIR to the extracted original Campus Café folder.");
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Open Folder" })).toBeEnabled();
  await page.getByLabel("Project folder").setInputFiles(folder!);

  const phone = page.getByRole("region", { name: "Phone preview" });
  await expect(phone.getByText("Campus Café", { exact: true })).toBeVisible({ timeout: 30_000 });
  for (const name of ["cafe-tea", "cafe-coffee", "cafe-sandwich", "cafe-water"]) {
    const image = phone.getByRole("img", { name, exact: true });
    await expect(image).toBeVisible();
    await expect.poll(() => image.evaluate((node: HTMLImageElement) => node.naturalWidth)).toBeGreaterThan(0);
  }
  const checkout = phone.getByRole("button", { name: "Checkout" });
  await expect(checkout).toBeDisabled();

  const coffee = phone.getByRole("button", { name: /Coffee/ });
  const sheet = phone.getByRole("dialog", { name: "Sheet" });
  await coffee.click();
  await expect(sheet.getByRole("button", { name: "Decrease quantity" })).toBeDisabled();
  await sheet.getByRole("button", { name: "Increase quantity" }).click();
  await sheet.getByRole("button", { name: "Increase quantity" }).click();
  await sheet.getByRole("button", { name: "Decrease quantity" }).click();
  await expect(sheet.getByText("$1.60", { exact: true })).toBeVisible();
  await sheet.getByRole("button", { name: "Add to cart" }).click();
  await expect(sheet).toBeHidden();
  await expect(phone.getByText("$1.60", { exact: true })).toBeVisible();

  await coffee.click();
  await expect(sheet.getByRole("button", { name: "Decrease quantity" })).toBeDisabled();
  await sheet.getByRole("button", { name: "Add to cart" }).click();
  await phone.getByRole("button", { name: /Cheese sandwich/ }).click();
  await sheet.getByRole("button", { name: "Add to cart" }).click();
  await expect(phone.getByText("$3.65", { exact: true })).toBeVisible();

  await checkout.click();
  await expect(phone.getByText("Invoice", { exact: true })).toBeVisible();
  await expect(phone.getByText("3 × $0.80", { exact: true })).toBeVisible();
  await expect(phone.getByText("1 × $1.25", { exact: true })).toBeVisible();
  await expect(phone.getByText("$3.65", { exact: true })).toBeVisible();
  const confirm = phone.getByRole("button", { name: "Confirm", exact: true });
  const alert = phone.getByRole("alertdialog", { name: "Confirm checkout?" });
  await confirm.click();
  await expect(alert.getByText("Complete the order for $3.65?")).toBeVisible();
  await alert.getByRole("button", { name: "Cancel" }).click();
  await expect(alert).toBeHidden();
  await confirm.click();
  await alert.getByRole("button", { name: "Yes" }).click();
  await expect(alert).toBeHidden();
  await expect(phone.getByText("Invoice", { exact: true })).toBeVisible();
  await phone.getByRole("button", { name: /Back/ }).click();
  await expect(phone.getByText("Campus Café", { exact: true })).toBeVisible();
  await expect(phone.getByText("$3.65", { exact: true })).toBeVisible();
  await expect(phone.getByRole("alert")).toHaveCount(0);
});
