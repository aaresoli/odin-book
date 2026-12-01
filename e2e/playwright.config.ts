import { defineConfig, devices } from "@playwright/test";
import { apiURL, baseURL } from "./support/env";

/**
 * Servers:
 * - By default Playwright starts the **production builds** itself: the compiled API
 *   (`npm start` in odin-book-backend, with RATE_LIMITS=off) and `vite preview` of the
 *   built SPA. Build both first (see CONTRIBUTING.md → "End-to-end tests").
 * - E2E_WEB_SERVER=api   → start only the API (the SPA is served elsewhere, e.g. the nginx image in CI).
 * - E2E_WEB_SERVER=off   → start nothing (servers already running, e.g. dev servers).
 * Locally an already-running server on the same URL is reused.
 */
const mode = process.env.E2E_WEB_SERVER ?? "all";
const isCI = Boolean(process.env.CI);
const apiPort = new URL(apiURL).port || "3000";
const webPort = new URL(baseURL).port || "4173";

const apiServer = {
  name: "api",
  command: "npm --prefix ../odin-book-backend start",
  url: `${apiURL}/health`,
  env: {
    PORT: apiPort,
    // Never in production: the API ignores it when NODE_ENV=production (D15).
    RATE_LIMITS: "off",
    CLIENT_URL: process.env.CLIENT_URL ?? new URL(baseURL).origin,
  },
  reuseExistingServer: !isCI,
  timeout: 60_000,
  stdout: (isCI ? "pipe" : "ignore") as "pipe" | "ignore",
  stderr: "pipe" as const,
};

const webServer = {
  name: "web",
  command: `npm --prefix ../odin-book-frontend run preview -- --host 127.0.0.1 --port ${webPort} --strictPort`,
  url: baseURL,
  reuseExistingServer: !isCI,
  timeout: 60_000,
};

export default defineConfig({
  testDir: "./tests",
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  forbidOnly: isCI,
  retries: isCI ? 1 : 0,
  workers: isCI ? 2 : undefined,
  reporter: isCI
    ? [["github"], ["html", { open: "never" }], ["list"]]
    : [["list"], ["html", { open: "never" }]],
  use: {
    baseURL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
    viewport: { width: 1280, height: 800 },
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } },
    },
  ],
  webServer:
    mode === "off" ? undefined : mode === "api" ? [apiServer] : [apiServer, webServer],
});
