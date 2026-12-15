import { defineConfig } from 'vitest/config';

// A cobertura só é medida com --coverage (npm run test:law-api:coverage, que o CI usa). Os limites são o piso
// medido em 15/12/2026 nos testes unitários (sem MySQL), com 1 ponto de folga: o CI falha se a cobertura cair.
// Quando ela subir, suba o piso junto (etapa 5, REI-777).
export default defineConfig({
  test: {
    coverage: {
      provider: 'v8',
      reporter: ['text-summary', 'json-summary'],
      reportsDirectory: '../../coverage/law-api',
      exclude: ['test/**'],
      thresholds: { statements: 50, branches: 48, functions: 51, lines: 53 },
    },
  },
});
