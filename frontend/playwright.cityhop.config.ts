import { defineConfig } from "@playwright/test";
import shared from "./playwright.config";

const baseURL = "http://127.0.0.1:3164";

export default defineConfig(shared, {
  testMatch: ["cityhop-webkit.spec.ts", "habittracker.spec.ts", "trailboard.spec.ts", "wesplit.spec.ts", "icecubes-placeholder.spec.ts"],
  forbidOnly: true,
  workers: 1,
  retries: 0,
  reporter: "list",
  use: { baseURL },
  webServer: {
    command: "npm run start -- --hostname 127.0.0.1 --port 3164",
    url: baseURL,
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
