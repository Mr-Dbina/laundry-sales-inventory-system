import { defineConfig, devices } from '@playwright/test';

// One shared temp-DB server, so tests run serially in file order.
export default defineConfig({
  testDir: 'e2e',
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  use: { baseURL: 'http://127.0.0.1:3199', trace: 'retain-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'npx tsx e2e/server.ts',
    url: 'http://127.0.0.1:3199/api/v1/health',
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
