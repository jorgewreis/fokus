import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { E2E_BUILD_ENV } from './e2e-env.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const defaultBuildDir = join(root, 'apps', 'law-web', '.next');

function* files(dir, extension) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* files(path, extension);
    else if (entry.name.endsWith(extension)) yield path;
  }
}

function anyFileContains(dir, extension, needle) {
  if (!existsSync(dir)) return false;
  for (const path of files(dir, extension)) if (readFileSync(path, 'utf8').includes(needle)) return true;
  return false;
}

/**
 * Confere, no próprio build, se ele foi feito com as variáveis do e2e. Devolve a lista do que falta
 * (vazia quando tudo está certo). O build é a fonte da verdade: o ambiente do shell na hora do teste não conta.
 */
export function missingBuildSettings(buildDir = defaultBuildDir) {
  if (!existsSync(join(buildDir, 'BUILD_ID'))) {
    return ['o front ainda não foi construído (falta apps/law-web/.next)'];
  }
  const missing = [];
  const clientBundle = join(buildDir, 'static');
  for (const name of ['NEXT_PUBLIC_LAW_API_BASE_URL', 'NEXT_PUBLIC_LAW_LEGACY_SITE_ORIGIN']) {
    if (!anyFileContains(clientBundle, '.js', E2E_BUILD_ENV[name])) missing.push(`${name}=${E2E_BUILD_ENV[name]}`);
  }
  const routes = join(buildDir, 'routes-manifest.json');
  const headers = existsSync(routes) ? readFileSync(routes, 'utf8') : '';
  if (!headers.includes(E2E_BUILD_ENV.LAW_WEB_FRAME_ANCESTORS)) {
    missing.push(`LAW_WEB_FRAME_ANCESTORS=${E2E_BUILD_ENV.LAW_WEB_FRAME_ANCESTORS}`);
  }
  return missing;
}

/** globalSetup do Playwright: falha cedo, com a causa, em vez de 7 testes quebrados sem explicação. */
export default function e2eGuard() {
  const missing = missingBuildSettings();
  if (missing.length === 0) return;
  throw new Error([
    'O build do front não foi feito com as variáveis que o e2e exige:',
    ...missing.map((item) => `  - ${item}`),
    '',
    'Rode "npm run test:e2e:ci": ele constrói o front com os valores certos e executa a suíte.',
    'Detalhes em docs/testing/e2e.md.',
  ].join('\n'));
}
