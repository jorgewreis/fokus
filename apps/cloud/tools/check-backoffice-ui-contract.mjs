import { access, readFile, readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import process from 'node:process';
import vm from 'node:vm';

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

// REI-792 etapa 4a: o registro de páginas do router é a única lista de páginas.
// Rota, rótulo, ícone, grupo, permissão e papel saem dele para o router, o menu lateral
// e o menu do celular; o shell não pode voltar a ter lista própria.
const registryWindow = {};
vm.runInNewContext(router, { window: registryWindow, DOMException: class extends Error {} });
const registry = Object.values(registryWindow.BackofficePageRegistry || {});
const navigation = registryWindow.BackofficeNavigation;
if (!registry.length || !navigation) errors.push('Router não expõe BackofficePageRegistry e BackofficeNavigation.');
const groupIds = new Set((navigation?.groups || []).map((group) => group.id));
const iconsDirectory = resolve(root, 'public/backoffice/assets/icons');
const exists = (path) => access(path).then(() => true, () => false);
for (const group of navigation?.groups || []) {
    if (!group.label || !group.icon) errors.push(`Grupo ${group.id} do menu sem rótulo ou ícone.`);
    else if (!(await exists(resolve(iconsDirectory, group.icon)))) errors.push(`Grupo ${group.id} usa ícone inexistente: ${group.icon}`);
    if (!registry.some((page) => page.group === group.id && page.navigation !== false)) errors.push(`Grupo ${group.id} do menu não tem página.`);
}
const shellRoutes = /->where\('page', '([^']+)'\)/.exec(await readFile(resolve(root, 'routes/web.php'), 'utf8'))?.[1].split('|') || [];
// Endereços antigos que o servidor ainda serve; no backoffice abrem "Página não encontrada" (REI-793).
// eventos-do-sistema saiu desta lista porque voltou como página do registro (REI-792); agora a
// verificação exige que ela continue no registro.
const legacyServerRoutes = new Set(['sessoes-ativas', 'relatorios-de-auditoria']);
const registryRoutes = new Set();
for (const page of registry) {
    for (const field of ['id', 'route', 'label', 'icon', 'fragment']) {
        if (!page[field]) errors.push(`Página ${page.id || '?'} do registro sem ${field}.`);
    }
    if (page.icon && !(await exists(resolve(iconsDirectory, page.icon)))) errors.push(`Página ${page.id} usa ícone inexistente: ${page.icon}`);
    if (page.navigation === false) {
        if (!page.navigationExclusion) errors.push(`Página ${page.id} fica fora do menu sem navigationExclusion explicando o motivo.`);
    } else if (!groupIds.has(page.group)) {
        errors.push(`Página ${page.id} aponta para grupo inexistente: ${page.group}`);
    }
    if (page.permission !== undefined && !/^platform\.[a-z_.]+$/.test(page.permission)) errors.push(`Página ${page.id} com permissão inválida: ${page.permission}`);
    if (page.role !== undefined && !['superadministrador', 'administrador_comercial'].includes(page.role)) errors.push(`Página ${page.id} com papel inválido: ${page.role}`);
    if (!(await exists(resolve(pagesDirectory, `${page.fragment}.html`)))) errors.push(`Página ${page.id} sem fragmento pages/${page.fragment}.html.`);
    for (const route of [page.route, ...(page.aliases || [])]) {
        if (registryRoutes.has(route)) errors.push(`Rota ${route} declarada duas vezes no registro.`);
        registryRoutes.add(route);
        if (!shellRoutes.includes(route)) errors.push(`Rota ${route} (${page.id}) não está na lista de routes/web.php; o endereço direto daria 404.`);
    }
}
for (const route of shellRoutes) {
    if (!registryRoutes.has(route) && !legacyServerRoutes.has(route)) errors.push(`routes/web.php serve /backoffice/${route}, que não existe no registro de páginas.`);
}
const shellSources = await Promise.all(['public/backoffice/index.html', 'public/backoffice/assets/js/backoffice-shell.js', 'public/backoffice/assets/js/backoffice-command-palette.js'].map((path) => readFile(resolve(root, path), 'utf8')));
for (const [index, source] of shellSources.entries()) {
    const file = ['index.html', 'backoffice-shell.js', 'backoffice-command-palette.js'][index];
    for (const forbidden of ['data-sidebar-item=', 'data-platform-permission', 'data-platform-role', 'data-sidebar-group']) {
        if (source.includes(forbidden)) errors.push(`${file} voltou a ter lista de menu própria (${forbidden}); o menu sai do registro de páginas.`);
    }
    for (const page of registry) {
        if (source.includes(`/backoffice/${page.route}"`) || source.includes(`"${page.route}": "${page.id}"`)) errors.push(`${file} repete a rota ${page.route}; use o registro de páginas.`);
    }
}

// REI-792 etapa 6: cor de tela só sai de token, para o modo escuro valer em todo o admin.
// Fora dos arquivos de token, CSS do backoffice não pode ter hex, rgb() nem rgba() literais
// (nem como fallback de var()). Exceções exigem arquivo e valor exatos, com o motivo.
const cssDirectory = resolve(root, 'public/backoffice/assets/css');
const tokenFiles = new Set([
    'base/colors.css', // paleta de base (umber, gray, blue...)
    'base/variables.css', // variáveis globais legadas
    'themes/theme.css', // tokens semânticos --bo-* em light-dark(claro, escuro)
]);
const rawColorAllowlist = new Map([
    // Impressão sai sempre em branco e preto puros, seja qual for o tema da tela.
    ['utilities/print.css', new Set(['#fff', '#000'])],
]);
const cssFiles = (await readdir(cssDirectory, { recursive: true }))
    .map((file) => file.replaceAll('\\', '/'))
    .filter((file) => file.endsWith('.css'));
for (const file of cssFiles) {
    if (tokenFiles.has(file)) continue;
    const css = (await readFile(resolve(cssDirectory, file), 'utf8')).replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, ' '));
    const allowed = rawColorAllowlist.get(file) || new Set();
    for (const match of css.matchAll(/#[0-9a-fA-F]{3,8}\b|\brgba?\(/g)) {
        const value = match[0].toLowerCase();
        if (allowed.has(value)) continue;
        // Seletor de id (#admin-menu) não é cor: só vale como cor depois de ":" de declaração.
        if (value.startsWith('#') && !/:[^;{}]*$/.test(css.slice(css.lastIndexOf('\n', match.index) + 1, match.index))) continue;
        const line = css.slice(0, match.index).split('\n').length;
        errors.push(`${file}:${line} usa cor literal ${match[0]}; use um token --bo-* de themes/theme.css.`);
    }
}

if (errors.length) {
    console.error('Contrato visual do Backoffice inválido:\n- ' + errors.join('\n- '));
    process.exitCode = 1;
} else {
    console.log(`Contrato visual do Backoffice válido para ${pages.length} páginas.`);
}
