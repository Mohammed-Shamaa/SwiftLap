import { defineConfig } from "@playwright/test";

const baseURL = process.env.SWIFTLAB_WEB_URL ?? "http://localhost:3000";
const hosted = new URL(baseURL).protocol === "https:";

export default defineConfig({
  testDir: "./e2e",
  timeout: hosted ? 90_000 : 30_000,
  expect: { timeout: hosted ? 25_000 : 5000 },
  use: {
    baseURL,
    channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
  },
});
