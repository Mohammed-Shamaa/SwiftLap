import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  use: {
    baseURL: process.env.SWIFTLAB_WEB_URL ?? "http://localhost:3000",
    channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
  },
});
