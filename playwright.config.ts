import { defineConfig, devices } from "@playwright/test";

/**
 * Smoke-level end-to-end config.
 *
 * Playwright drives the Vite dev server in a normal browser, where the Tauri IPC
 * bridge is absent. The app is built to degrade gracefully in that case, so these
 * tests cover routing, layout and rendering rather than download behaviour.
 */
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: "http://localhost:1420",
    trace: "on-first-retry",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: "npm run dev",
    url: "http://localhost:1420",
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
