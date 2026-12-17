import { defineConfig } from "@playwright/test";

const baseURL = process.env.SWIFTLAB_WEB_URL ?? "http://localhost:3000";
const hosted = new URL(baseURL).protocol === "https:";

export default defineConfig({
  testDir: "./e2e",
  timeout: hosted || process.env.CI ? 90_000 : 30_000,
  workers: process.env.CI ? 1 : undefined,
  expect: { timeout: hosted ? 25_000 : 5000 },
  use: {
    baseURL,
    channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
  },
});
