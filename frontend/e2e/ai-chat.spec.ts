import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";

test.skip(process.env.SWIFTLAB_TEST_GEMINI_FREE !== "true", "Only run against a confirmed Gemini Free Tier project.");

test("retries the same image once and displays one live Gemini reply", async ({ page, context, baseURL }) => {
  const id = randomUUID();
  const origin = new URL(baseURL!).origin;
  const name = "Gemini smoke " + id.slice(0, 8);
  const signUp = await page.request.post("/api/auth/sign-up/email", {
    headers: { origin },
    data: { email: `swiftlab-ai-${id}@example.com`, name, password: id + "-SwiftLab" },
  });
  expect(signUp.ok()).toBe(true);
  try {
    await page.goto("/");
    await page.getByRole("button", { name: "New Project" }).first().click();
    await page.getByLabel("Project name").fill(name);
    await page.getByRole("button", { name: "Create", exact: true }).click();
    await page.getByRole("button", { name: "AI Chat", exact: true }).click();

    const input = page.getByRole("textbox", { name: "Message for SwiftLab AI" });
    const requests: (string | null)[] = [];
    await page.route("**/api/ai-chat", async (route) => {
      requests.push(route.request().postData());
      if (requests.length === 1) {
        await route.fulfill({ status: 503, json: { message: "Simulated temporary Gemini failure.", retryable: true } });
      } else if (requests.length === 2) {
        await route.continue();
      } else {
        await route.abort();
      }
    });
    await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin });
    await page.evaluate(async () => {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 96;
      const context = canvas.getContext("2d")!;
      context.fillStyle = "#20bb26";
      context.fillRect(0, 0, 96, 96);
      const png = await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("Could not create the test PNG.")), "image/png"));
      await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
    });
    await expect(input).toBeFocused();
    await input.press("ControlOrMeta+V");
    const preview = page.getByAltText("Attached image preview");
    await expect(preview).toBeVisible();
    await expect.poll(() => preview.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(96);
    expect(requests).toHaveLength(0);
    await input.fill("What is the dominant color in the attached image? Answer with the English color name.");
    const response = page.waitForResponse(
      (res) => res.url().endsWith("/api/ai-chat") && requests.length === 2, { timeout: 56_000 },
    );
    await input.press("Enter");
    const reply = await response;
    expect(reply.request().postDataJSON().image.mimeType).toBe("image/png");
    const picture = await reply.json();
    expect(reply.ok(), `HTTP ${reply.status()}: ${picture.message ?? ""}`).toBe(true);
    expect(picture.text, picture.message).toMatch(/green/i);
    await expect(page.getByRole("log")).toContainText(/green/i);
    await expect(page.getByAltText("Image sent with this message")).toBeVisible();
    await expect(preview).toHaveCount(0);
    expect(requests).toHaveLength(2);
    expect(requests[1]).toBe(requests[0]);
    await expect(page.locator(".ai-message.ai-user")).toHaveCount(1);
    await expect(page.locator(".ai-message.ai-answer")).toHaveCount(1);
    console.log("Image reply: " + picture.model + " identified the green image.");
  } finally {
    const list = await page.request.get("/api/account/projects");
    if (list.ok()) {
      const projects: { id: string; name: string }[] = await list.json();
      for (const project of projects.filter((item) => item.name === name)) {
        await page.request.delete("/api/account/projects/" + project.id, { headers: { origin } });
      }
    }
    await page.request.post("/api/auth/sign-out", { headers: { origin } });
  }
});
