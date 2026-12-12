import { defineConfig, globalIgnores } from 'eslint/config';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    settings: {
      next: {
        rootDir: 'apps/law-web/',
      },
    },
    rules: {
      // `const { campo: _descartado, ...resto } = objeto` é a forma de omitir uma chave sem mutar o objeto.
      '@typescript-eslint/no-unused-vars': ['warn', { ignoreRestSiblings: true }],
    },
  },
  {
    // Ícones PNG pequenos, estáticos e já dimensionados (width/height): next/image não traria ganho
    // e exigiria um loader só para eles. Qualquer outro <img> continua avisando.
    files: ['apps/law-web/app/app-shell.tsx', 'apps/law-web/app/stream-icon.tsx', 'packages/ui/src/index.tsx'],
    rules: { '@next/next/no-img-element': 'off' },
  },
  globalIgnores([
    '**/.next/**',
    '**/dist/**',
    '**/coverage/**',
    '**/test-results/**',
    '**/playwright-report/**',
    'apps/cloud/**',
    'apps/law/**',
    'packages/styles/**',
  ]),
]);
