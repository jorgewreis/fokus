import { readFile, readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import process from 'node:process';

const root = resolve(import.meta.dirname, '..');
const pagesDirectory = resolve(root, 'public/backoffice/pages');
const router = await readFile(resolve(root, 'public/backoffice/assets/js/backoffice-router.js'), 'utf8');
const template = await readFile(resolve(root, 'docs/templates/backoffice-record-page.html'), 'utf8');
const pages = (await readdir(pagesDirectory)).filter((file) => file.endsWith('.html'));
const errors = [];

for (const requirement of ['mount(pageId, page, markup, signal)', 'unmountCurrent()', 'AbortController', 'BackofficePageRegistry']) {
    if (!router.includes(requirement)) errors.push(`Router não expõe o contrato obrigatório: ${requirement}`);
}

for (const requirement of ['fs-page-layout', 'fs-page-header-display', 'fs-card fs-card-panel', 'fs-filter-form', 'fs-table fs-table-records', 'backoffice-records-drawer']) {
    if (!template.includes(requirement)) errors.push(`Template não contém a composição obrigatória: ${requirement}`);
}

const legacyFragments = new Set([
    'companies.html', 'modules.html', 'pagamentos.html', 'platform-dashboard-final.html',
    'product-interests.html', 'products.html', 'subscription-plans.html',
    'subscriptions.html', 'vouchers.html',
]);

// REI-164: os dois botões do cabeçalho precisam manter um anel em :focus-visible.
const dashboardCss = await readFile(resolve(root, 'public/backoffice/assets/css/pages/admin-dashboard.css'), 'utf8');
for (const control of ['.admin-user-details:focus-visible', '.admin-notifications-button:focus-visible']) {
    const rule = [...dashboardCss.matchAll(/([^{}]+)\{([^}]*)\}/g)].find(([, selectors, body]) => selectors.includes(control) && /outline:\s*3px solid/.test(body));
    if (!rule) errors.push(`O cabeçalho perdeu o foco visível obrigatório em ${control}.`);
}

// REI-793: o fokus.css já vem do index.html; fragmento que o carregue de novo reprocessa a folha a cada navegação.
const shellUsesShared = (await readFile(resolve(root, 'public/backoffice/index.html'), 'utf8')).includes('/assets/css/shared/fokus.css');


for (const page of pages) {
    const contents = await readFile(resolve(pagesDirectory, page), 'utf8');
    if ((!contents.includes('<main') || !contents.includes('fs-container-fluid')) && !legacyFragments.has(page)) {
        errors.push(`${page} não possui container oficial de página.`);
    }
    if ((contents.includes('<style') || contents.includes('style=')) && !legacyFragments.has(page)) {
        errors.push(`${page} contém estilo local inline.`);
    }
    if (shellUsesShared && contents.includes('/assets/css/shared/fokus.css')) {
        errors.push(`${page} carrega de novo o fokus.css, que o index.html já carrega.`);
    }
    if (/window\.(confirm|prompt|alert)\(|[^.\w](confirm|prompt|alert)\(/.test(contents)) {
        errors.push(`${page} usa diálogo nativo do navegador.`);
    }
}

// REI-793: a paginação das listas sai de um só lugar. Página que volte a montar
// a sua própria lista de páginas reabre as 10 cópias que divergiam em rótulo e foco.
const scriptsDirectory = resolve(root, 'public/backoffice/assets/js');
const pagination = await readFile(resolve(scriptsDirectory, 'backoffice-pagination.js'), 'utf8');
for (const requirement of ['export const compact', 'export const numbered', 'aria-current="page"', 'Página anterior', 'Próxima página']) {
    if (!pagination.includes(requirement)) errors.push(`backoffice-pagination.js perdeu o contrato obrigatório: ${requirement}`);
}
for (const script of (await readdir(scriptsDirectory)).filter((file) => file.endsWith('-page.js'))) {
    const contents = await readFile(resolve(scriptsDirectory, script), 'utf8');
    if (contents.includes('fs-pagination')) {
        errors.push(`${script} monta a própria paginação; use backoffice-pagination.js.`);
    }
}

if (errors.length) {
    console.error('Contrato visual do Backoffice inválido:\n- ' + errors.join('\n- '));
    process.exitCode = 1;
} else {
    console.log(`Contrato visual do Backoffice válido para ${pages.length} páginas.`);
}
