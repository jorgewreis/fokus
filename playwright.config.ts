import { defineConfig } from '@playwright/test';

const baseURL = 'http://127.0.0.1:3400';

export default defineConfig({
  testDir: './apps/law-web/e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: 'list',
  use: {
    baseURL,
    browserName: 'chromium',
    headless: true,
  },
  webServer: {
    command: 'npm run start --workspace @fokus/law-web',
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    env: {
      HOSTNAME: '127.0.0.1',
      PORT: '3400',
    },
  },
});
