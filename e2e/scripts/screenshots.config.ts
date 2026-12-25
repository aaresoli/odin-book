import { fileURLToPath } from "node:url";
import { defineConfig } from "@playwright/test";
import baseConfig from "../playwright.config";

// The base config's server commands use paths relative to e2e/.
const e2eDir = fileURLToPath(new URL("..", import.meta.url));
const webServer = baseConfig.webServer
  ? (Array.isArray(baseConfig.webServer) ? baseConfig.webServer : [baseConfig.webServer]).map((server) => ({
      ...server,
      cwd: e2eDir,
    }))
  : undefined;

/**
 * Captures the README screenshots (`docs/screenshots/*.png`) from the real app.
 *
 *   npm run screenshots            # in e2e/, see CONTRIBUTING.md → "README screenshots"
 *
 * - Reuses the e2e servers (production API build + `vite preview`, or E2E_WEB_SERVER=off).
 * - `globalSetup` re-seeds the database in DATABASE_URL first (destructive; refuses to run
 *   without an explicit DATABASE_URL). SCREENSHOTS_SEED=0 skips seeding.
 */
export default defineConfig({
  ...baseConfig,
  webServer,
  testDir: ".",
  testMatch: "screenshots.spec.ts",
  globalSetup: "./screenshots.setup.ts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 90_000,
  reporter: [["list"]],
  outputDir: "../test-results/screenshots",
  projects: [{ name: "screenshots" }],
});
