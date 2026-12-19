import { defineConfig, devices } from '@playwright/test';

// Evidência de REI-691: os fluxos críticos em mais de uma combinação de motor e janela.
// Uso: npm run test:e2e:cross -- [argumentos do Playwright]
// O front precisa estar construído como no e2e comum (npm run test:e2e:ci faz o build).
//
// LIMITE: o emulador do Chromium NÃO é Safari nem Chrome do Android. Estas combinações pegam problema de
// layout e de teclado, mas não substituem o aparelho real (cookie de primeira parte no iframe, redirecionamento
// do login, teclado virtual). WebKit e Firefox entram com CROSS_BROWSER_ENGINES=all, em máquina que tenha
// `npx playwright install firefox webkit`.
const baseURL = 'http://127.0.0.1:3400';
const allEngines = process.env.CROSS_BROWSER_ENGINES === 'all';

export default defineConfig({
  testDir: './apps/law-web/e2e',
  globalSetup: './scripts/test/e2e-guard.mjs',
  fullyParallel: true,
  retries: 0,
  reporter: [['list'], ['json', { outputFile: 'test-results/cross-browser.json' }]],
  use: {
    baseURL,
    headless: true,
    // Máquina com o Chromium do Playwright em outro caminho: CHROMIUM_EXECUTABLE_PATH=/caminho/chrome
    ...(process.env.CHROMIUM_EXECUTABLE_PATH
      ? { launchOptions: { executablePath: process.env.CHROMIUM_EXECUTABLE_PATH, args: ['--no-sandbox'] } }
      : {}),
  },
  webServer: {
    command: 'npm run start --workspace @fokus/law-web',
    url: baseURL,
    reuseExistingServer: true,
    timeout: 120_000,
    env: { HOSTNAME: '127.0.0.1', PORT: '3400' },
  },
  projects: [
    { name: 'chromium-desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } } },
    { name: 'chromium-android-pixel7', use: { ...devices['Pixel 7'] } },
    { name: 'chromium-reflow-320', use: { ...devices['Desktop Chrome'], viewport: { width: 320, height: 640 } } },
    ...(allEngines
      ? [
          { name: 'webkit-iphone14', use: { ...devices['iPhone 14'] } },
          { name: 'webkit-desktop', use: { ...devices['Desktop Safari'] } },
          { name: 'firefox-desktop', use: { ...devices['Desktop Firefox'] } },
        ]
      : []),
  ],
});
