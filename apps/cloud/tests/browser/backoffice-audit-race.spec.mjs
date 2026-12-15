import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { inlineBackofficePagination } from './support/inline-backoffice-pagination.mjs';

// A página também importa o records-drawer.js (drawer do detalhe do acesso, REI-792 etapa 4c).
// Fora do shell (data: URL) a importação relativa não resolve: entra o próprio código do módulo,
// sem o `export`, como o auxiliar já faz com a paginação.
const RECORDS_DRAWER_SOURCE = readFileSync(new URL('../../public/backoffice/assets/js/records-drawer.js', import.meta.url), 'utf8')
    .replace(/^export function /m, 'function ');
const source = inlineBackofficePagination(readFileSync(new URL('../../public/backoffice/assets/js/audit-page.js', import.meta.url), 'utf8'))
    .replace('import { createRecordsDrawer } from "./records-drawer.js";\n', `${RECORDS_DRAWER_SOURCE}\n`);
// Os fragmentos reais das páginas (REI-792 etapa 4c): a tabela tem os estados da Página de lista
// (esqueleto, vazio e erro com "Tentar novamente") fora do <tbody>.
const fragment = (mode) => readFileSync(new URL(`../../public/backoffice/pages/audit-${mode}.html`, import.meta.url), 'utf8')
    .replace(/<link[^>]*data-page-css[^>]*>/, '');

for (const mode of ['access', 'activity']) {
    test(`${mode}: somente a consulta atual altera a tela, inclusive após erro e desmontagem`, async ({ page }) => {
        // Antes a fixture era uma marcação mínima com os ids; agora é o fragmento real da página.
        await page.setContent(`<div id="root">${fragment(mode)}</div>`);
        await page.evaluate(async ({ source }) => {
            const module = await import(`data:text/javascript;base64,${btoa(unescape(encodeURIComponent(source)))}`);
            window.pending = [];
            window.abortController = new AbortController();
            window.mountPromise = module.mount(document.querySelector('#root'), { signal: window.abortController.signal, api: { request: () => new Promise((resolve, reject) => window.pending.push({ resolve, reject })) } });
        }, { source });
        const data = (name, current = 1) => ({ data: mode === 'access' ? [{ user: name, user_type: 'interno', status: 'success' }] : [{ action: name, actor_name: name }], meta: { total: 40, current_page: current, last_page: 2, per_page: 20 } });
        const body = page.locator(mode === 'access' ? '#access-body' : '#audit-events-body');
        const summary = page.locator(mode === 'access' ? '#access-summary' : '#audit-activity-summary');
        const pageSummary = page.locator(mode === 'access' ? '#access-page-summary' : '#audit-activity-page-summary');
        const pagination = page.locator(mode === 'access' ? '#access-pagination' : '#audit-activity-pagination');
        // Estados da Página de lista: carregando e erro ficam fora do <tbody>, no contêiner da tabela.
        const loading = page.locator('.backoffice-data-table [data-fs-datatable-loading]');
        const errorState = page.locator('.backoffice-data-table [data-fs-datatable-error]');
        await page.evaluate((value) => window.pending[0].resolve(value), data('Primeiro'));
        await expect(body).toContainText('Primeiro');
        await page.evaluate(async () => { window.disposeAudit = await window.mountPromise; });
        if (mode === 'access') {
            await page.locator('#access-filters').evaluate((form) => form.requestSubmit());
            await page.locator('#access-filters').evaluate((form) => form.requestSubmit());
        } else {
            await pagination.locator('[data-audit-page="2"]').click();
            // Simulate an already queued second page request after the first response clears pagination.
            await pagination.evaluate((node) => { node.innerHTML = '<button data-audit-page="1">1</button>'; node.querySelector('button').click(); });
        }
        await expect(body).not.toContainText('Primeiro');
        await expect(summary).toBeEmpty();
        await expect(pageSummary).toBeEmpty();
        await page.evaluate((value) => window.pending[2].resolve(value), data('Atual'));
        await expect(body).toContainText('Atual');
        await page.evaluate(() => window.pending[1].reject(new Error('Erro antigo')));
        await expect(body).toContainText('Atual');
        if (mode === 'access') await expect(page.locator('#access-message')).toBeHidden();
        if (mode === 'access') await page.locator('#access-filters').evaluate((form) => form.requestSubmit());
        else await pagination.locator('[data-audit-page="2"]').click();
        if (mode === 'access') await page.locator('#access-filters').evaluate((form) => form.requestSubmit());
        else await pagination.evaluate((node) => { node.innerHTML = '<button data-audit-page="1">1</button>'; node.querySelector('button').click(); });
        await page.evaluate(() => window.pending[4].reject(new Error('Erro atual')));
        await page.evaluate((value) => window.pending[3].resolve(value), data('Sucesso antigo'));
        await expect(body).not.toContainText('Atual');
        await expect(summary).toBeEmpty();
        await expect(pageSummary).toBeEmpty();
        await expect(pagination).toBeEmpty();
        if (mode === 'access') await expect(page.locator('#access-message')).toHaveText('Erro atual');
        // O erro saiu do <tbody> para o estado de erro da tabela (role="alert"); a mensagem é a mesma.
        else await expect(errorState).toContainText('Erro atual');
        if (mode === 'access') await page.locator('#access-filters').evaluate((form) => form.requestSubmit());
        else await page.getByRole('button', { name: 'Tentar novamente' }).click();
        await page.evaluate((value) => window.pending[5].resolve(value), data('Recuperado'));
        await expect(body).toContainText('Recuperado');
        if (mode === 'access') await page.locator('#access-filters').evaluate((form) => form.requestSubmit());
        else await pagination.locator('[data-audit-page="2"]').click();
        await page.evaluate(() => { window.abortController.abort(); window.disposeAudit(); window.pending[6].resolve({ data: [], meta: {} }); });
        // O texto de carregamento saiu do <tbody> para o esqueleto da tabela; a lista fica vazia.
        await expect(loading).toContainText(mode === 'access' ? 'Carregando acessos' : 'Carregando eventos');
        await expect(body).toBeEmpty();
    });
}

for (const mode of ['access', 'activity']) {
    test(`${mode}: navegação mantém foco e informa carregamento, resultado e erro`, async ({ page }) => {
        // Antes a fixture era uma marcação mínima com os ids; agora é o fragmento real da página.
        await page.setContent(`<div id="root">${fragment(mode)}</div>`);
        await page.evaluate(async ({ source }) => {
            const module = await import(`data:text/javascript;base64,${btoa(unescape(encodeURIComponent(source)))}`);
            window.pending = [];
            window.mounted = module.mount(document.querySelector('#root'), { api: { request: () => new Promise((resolve, reject) => window.pending.push({ resolve, reject })) } });
        }, { source });
        const result = (current) => ({ data: [], meta: { total: 40, current_page: current, last_page: 2, per_page: 20 } });
        const nav = page.locator(mode === 'access' ? '#access-pagination' : '#audit-activity-pagination');
        const summary = page.locator(mode === 'access' ? '#access-page-summary' : '#audit-activity-page-summary');
        const selector = mode === 'access' ? 'data-access-page' : 'data-audit-page';
        await page.evaluate((value) => window.pending[0].resolve(value), result(1));
        await page.evaluate(async () => { await window.mounted; });
        const next = nav.locator(`[${selector}="2"]`);
        await next.focus();
        await page.keyboard.press('Enter');
        await expect(summary).toBeFocused();
        await expect(summary).toContainText('Carregando');
        await page.evaluate((value) => window.pending[1].resolve(value), result(2));
        await expect(summary).toBeFocused();
        await expect(summary).toContainText('Nenhum');
        await expect(nav.locator('[aria-current="page"]')).toHaveCount(1);
        const previous = nav.locator(`[${selector}="1"]`);
        await previous.focus();
        await page.keyboard.press('Enter');
        await page.evaluate(() => window.pending[2].reject(new Error('Falha sintética')));
        await expect(summary).toBeFocused();
        await expect(summary).toContainText('Não foi possível carregar');
    });
}
