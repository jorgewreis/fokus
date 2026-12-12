// Um comando só para o e2e: constrói o front com as variáveis do CI e roda o Playwright.
// Argumentos extras vão para o Playwright, por exemplo: npm run test:e2e:ci -- apps/law-web/e2e/people.spec.ts
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { E2E_BUILD_ENV } from './e2e-env.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

// Chama o Node diretamente (sem shell), então os argumentos não passam por reinterpretação.
function run(args, env) {
  const result = spawnSync(process.execPath, args, { cwd: root, stdio: 'inherit', env: { ...process.env, ...env } });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

const npmCli = process.env.npm_execpath;
if (!npmCli) {
  console.error('Rode pelo npm: npm run test:e2e:ci');
  process.exit(1);
}
const playwrightCli = resolve(root, 'node_modules', '@playwright', 'test', 'cli.js');

run([npmCli, 'run', 'build', '--workspace', '@fokus/law-web'], E2E_BUILD_ENV);
run([playwrightCli, 'test', '--config=playwright.config.ts', ...process.argv.slice(2)], {});
