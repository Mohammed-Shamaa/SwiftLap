import { defineConfig } from "@playwright/test";
import shared from "./playwright.config";

// These tests run in the separate Linux compiler job, with a real Swift toolchain.
export default defineConfig(shared, {
  testIgnore: ["linux-swift.spec.ts", "github-swiftpm.spec.ts", "swiftpm-tests.spec.ts"],
});
