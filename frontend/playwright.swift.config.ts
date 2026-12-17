import { defineConfig } from "@playwright/test";
import shared from "./playwright.config";

const baseURL = "http://localhost:3166";
export default defineConfig(shared, {
  testMatch: ["linux-swift.spec.ts", "github-swiftpm.spec.ts", "swiftpm-tests.spec.ts"],
  timeout: 120_000,
  workers: 1,
  forbidOnly: true,
  reporter: "list",
  use: { baseURL },
  webServer: {
    command: "npm run start -- --hostname 127.0.0.1 --port 3166",
    url: baseURL,
    env: { VERCEL: "1", SWIFTLAB_WEB_ORIGIN: baseURL },
    timeout: 60_000,
  },
});
