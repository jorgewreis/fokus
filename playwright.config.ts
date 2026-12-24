import { defineConfig } from '@playwright/test';

// O front precisa estar construído com as variáveis de scripts/test/e2e-env.mjs.
// "npm run test:e2e:ci" faz o build e roda a suíte; o globalSetup abaixo recusa um build sem elas.
const baseURL = 'http://127.0.0.1:3400';

export default defineConfig({
  testDir: './apps/law-web/e2e',
  globalSetup: './scripts/test/e2e-guard.mjs',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  // No CI, além da lista no log, um relatório HTML com traços das falhas sobe como artefato do workflow.
  reporter: process.env.CI ? [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]] : 'list',
  // As máquinas do CI desenham sem placa de vídeo, e as do Safari e do Firefox chegam a poucos quadros por segundo.
  expect: { timeout: process.env.CI ? 10_000 : 5_000 },
  use: {
    baseURL,
    browserName: 'chromium',
    headless: true,
    trace: process.env.CI ? 'retain-on-failure' : 'off',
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
