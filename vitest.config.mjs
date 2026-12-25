import { configDefaults, defineConfig } from 'vitest/config';

// Testes unitários do Law Web e de @fokus/ui (npm run test:law-web). A cobertura só é medida com --coverage
// (npm run test:law-web:coverage, que o CI usa). Os limites são o piso medido em 15/12/2026, com 1 ponto de
// folga: o CI falha se a cobertura cair. Quando ela subir, suba o piso junto (etapa 5, REI-777).
export default defineConfig({
  test: {
    // Têm outro executor: as telas do Law e o Cloud (Playwright e node --test), os scripts (node --test) e o
    // Fokus Styles (Vitest com configuração própria, em jsdom).
    exclude: [...configDefaults.exclude, 'apps/law-web/e2e/**', 'apps/cloud/**', 'scripts/**', 'packages/styles/**'],
    coverage: {
      provider: 'v8',
      reporter: ['text-summary', 'json-summary'],
      reportsDirectory: 'coverage/law-web',
      exclude: ['**/*.test.{ts,tsx}', '**/e2e/**', 'packages/contracts/**'],
      thresholds: { statements: 75, branches: 70, functions: 73, lines: 78 },
    },
  },
});
