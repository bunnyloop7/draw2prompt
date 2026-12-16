import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "tests/e2e",
  workers: 1,
  retries: 0,
  forbidOnly: true,
  outputDir: "test-results/draw2prompt-e2e",
  updateSnapshots: "none",
  snapshotPathTemplate: "{testDir}/snapshots/{projectName}/{arg}{ext}",
  use: {
    headless: true,
    viewport: { width: 1180, height: 780 },
    deviceScaleFactor: 1,
    trace: "retain-on-failure",
    screenshot: "only-on-failure"
  },
  projects: [{ name: "chromium", use: { browserName: "chromium" } },
    { name: "webkit", use: { browserName: "webkit" } }],
  webServer: {
    command: "node scripts/ci/serve-e2e.mjs",
    url: "http://127.0.0.1:4174/e2e/",
    reuseExistingServer: false
  }
});
