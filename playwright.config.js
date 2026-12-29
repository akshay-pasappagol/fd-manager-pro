import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "tests/e2e",
  forbidOnly: !!process.env.CI,
  retries: 0,
  workers: process.env.CI ? 2 : 4,
  reporter: "list",
  timeout: 20_000,
  use: { actionTimeout: 5_000, baseURL: "http://localhost:4173/fd-manager-pro/", trace: "retain-on-failure", timezoneId: "Asia/Kolkata", locale: "en-IN" },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "phone", use: { ...devices["Pixel 7"] } },
  ],
  webServer: { command: "node scripts/serve.js", url: "http://localhost:4173/fd-manager-pro/", reuseExistingServer: false },
});
