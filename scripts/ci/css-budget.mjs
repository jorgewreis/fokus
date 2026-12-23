// Orçamento de CSS inicial do Fokus Law (REI-777): soma o CSS que cada rota carrega ao abrir, a partir do build
// do Next (`apps/law-web/.next`), e falha se alguma passar do limite. Rode depois de `npm run build:law-web`
// (no CI, depois de `test:e2e:ci`, que constrói o front).
//
// O limite é uma catraca: fica logo acima do maior valor medido e só desce. A meta do plano é 150 KB por rota.
// Quando um PR reduzir o CSS, baixe LIMIT_KB para perto do novo máximo; nunca suba sem justificar no PR.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import vm from 'node:vm';

const LIMIT_KB = 135;
const GOAL_KB = 150;

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const nextDir = join(root, 'apps', 'law-web', '.next');
const appDir = join(nextDir, 'server', 'app');
if (!existsSync(appDir)) {
  console.error(`Build do law-web não encontrado em ${relative(root, nextDir)}. Rode npm run build:law-web antes.`);
  process.exit(1);
}

const manifests = [];
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path);
    else if (name === 'page_client-reference-manifest.js') manifests.push(path);
  }
})(appDir);

const kb = (bytes) => bytes / 1024;
const rows = [];
for (const file of manifests) {
  const route = '/' + relative(appDir, dirname(file)).replace(/\\/g, '/');
  const context = {};
  context.globalThis = context;
  vm.runInNewContext(readFileSync(file, 'utf8'), context);
  const manifest = Object.values(context.__RSC_MANIFEST ?? {})[0];
  if (!manifest?.entryCSSFiles) throw new Error(`Formato de manifesto desconhecido em ${relative(root, file)}`);
  const segment = route === '/' ? '' : route;
  // CSS da página e de todos os layouts acima dela: é o que o navegador baixa antes de pintar a rota.
  const sheets = new Set();
  for (const [entry, files] of Object.entries(manifest.entryCSSFiles)) {
    const name = entry.replace(/^\[project\]\/apps\/law-web\/app/, '');
    const isLayout = name.endsWith('/layout') && `${segment}/`.startsWith(`${name.slice(0, -'/layout'.length)}/`);
    if (isLayout || name === `${segment}/page`) for (const { path } of files) sheets.add(path);
  }
  if (route.includes('_global-error')) continue;
  if (sheets.size === 0) throw new Error(`Nenhum CSS encontrado para ${route}: o formato do manifesto mudou?`);
  let raw = 0;
  let gzip = 0;
  for (const sheet of sheets) {
    const bytes = readFileSync(join(nextDir, sheet.replace(/^_next\//, '').replace(/^\/?/, '')));
    raw += bytes.length;
    gzip += gzipSync(bytes).length;
  }
  rows.push({ rota: route, 'CSS (KB)': +kb(raw).toFixed(1), 'gzip (KB)': +kb(gzip).toFixed(1), arquivos: sheets.size });
}

rows.sort((a, b) => b['CSS (KB)'] - a['CSS (KB)']);
console.table(rows);
const over = rows.filter((row) => row['CSS (KB)'] > LIMIT_KB);
const aboveGoal = rows.filter((row) => row['CSS (KB)'] > GOAL_KB).length;
console.log(`Limite atual: ${LIMIT_KB} KB por rota. Meta: ${GOAL_KB} KB (${aboveGoal} de ${rows.length} rotas acima da meta).`);
if (over.length > 0) {
  console.error(`CSS inicial acima do limite em: ${over.map((row) => `${row.rota} (${row['CSS (KB)']} KB)`).join(', ')}`);
  process.exit(1);
}
