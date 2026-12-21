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
    // Leitura da API só pelo TanStack Query (REI-777, etapa 3b): efeito com fetch à mão é onde nasciam a corrida entre
    // respostas, a falta de cancelamento e a mesma lista lida várias vezes. Escrita sai de um evento, não de um efeito.
    files: ['apps/law-web/**/*.{ts,tsx}'],
    ignores: ['apps/law-web/**/*.test.{ts,tsx}', 'apps/law-web/e2e/**'],
    rules: {
      'no-restricted-syntax': ['error', {
        selector: "CallExpression[callee.name=/^use(Layout)?Effect$/] CallExpression[callee.name=/^(lawGet|lawSend|fetchLaw|fetchWorkspaces|fetch)$/]",
        message: 'Leia a API com useQuery (lib/law-query) e grave a partir do evento que pediu a mudança, não dentro de um efeito.',
      }],
    },
  },
  {
    // Ícones PNG pequenos, estáticos e já dimensionados (width/height): next/image não traria ganho
    // e exigiria um loader só para eles. Qualquer outro <img> continua avisando.
    files: ['apps/law-web/app/app-shell.tsx', 'apps/law-web/app/fokus-symbol.tsx', 'apps/law-web/app/stream-icon.tsx', 'packages/ui/src/index.tsx'],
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
