import { AxeBuilder } from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { showAreaTabs } from './support/backoffice-navigation.mjs';

const permissions = ['platform.payments.view', 'platform.subscriptions.manage', 'platform.reconciliation.view', 'platform.refunds.request', 'platform.companies.view'];
const base = { product_name: 'Fokus Law', plan_name: 'Law Institucional', law: null };
const items = [
    { ...base, id: 'ASS-1', kind: 'atraso', company_id: 'COM-1', company_name: 'Comarca Modelo', title: 'Pagamento recusado', note: 'Última recusa', amount: 2400, at: '2026-12-12T13:00:00Z', law: { effect: 'Em tolerância', until: '2026-12-30T13:00:00Z', units: 2 } },
    { ...base, id: 'RCA-1', kind: 'divergencia', company_id: 'COM-2', company_name: 'Escritório Modelo', title: 'Pagamento divergente', note: 'No Cloud: recusado. No Mercado Pago: aprovado.', amount: 320, at: '2026-12-14T13:00:00Z' },
    { ...base, id: 'RFD-1', kind: 'reembolso', company_id: 'COM-2', company_name: 'Escritório Modelo', title: 'Pedido de reembolso', note: 'Erro técnico de cobrança', amount: 20, at: '2026-12-15T13:00:00Z' },
    { ...base, id: 'ASS-2', kind: 'pendente', company_id: 'COM-3', company_name: 'Clínica Modelo', plan_name: null, title: 'Primeira assinatura', note: 'Aguarda pagamento', amount: null, at: '2026-12-16T13:00:00Z', law: { effect: 'Acesso ainda não liberado', until: null, units: 0 } },
];
const summary = { overdue: { amount: 2400, count: 1 }, upcoming: { amount: 5900, count: 5 }, refunds: { amount: 20, count: 1 }, divergences: 1 };
const reply = (data = items, changes = {}) => ({ summary, counts: { atraso: 1, divergencia: 1, reembolso: 1, pendente: 1 }, data, meta: { total: data.length, current_page: 1, last_page: 1, per_page: 20 }, ...changes });

const open = async (page, { path = '/backoffice/cobranca', width = 1440, granted = permissions, respond } = {}) => {
    const seen = [];
    await page.setViewportSize({ width, height: 900 });
    await page.route('**/*', (route) => new URL(route.request().url()).hostname === '127.0.0.1' ? route.fallback() : route.abort());
    await page.route('**/api/backoffice/auth/me', (route) => route.fulfill({ json: { admin: { id: 'PAD_FILA', name: 'Admin sintético', role: 'administrador_comercial', permissions: granted } } }));
    await page.route('**/api/backoffice/billing/queue?**', (route) => {
        const query = Object.fromEntries(new URL(route.request().url()).searchParams);
        seen.push(query);
        return respond ? respond(route, query) : route.fulfill({ json: reply(items.filter((item) => !query.kind || item.kind === query.kind)) });
    });
    await page.goto(path);
    await expect(page.locator('#page-content')).toHaveAttribute('data-backoffice-page', 'billing-queue');
    return seen;
};
const row = (page, name) => page.getByRole('row').filter({ hasText: name });
const metric = (page, label) => page.locator('.backoffice-metric').filter({ hasText: label });
const filters = (page) => page.getByRole('group', { name: 'Tipo de item' });

test('a fila mostra os totais, o que houve, o valor e o efeito no Law', async ({ page }) => {
    await open(page);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Fila de trabalho');
    await expect(metric(page, 'Em atraso')).toHaveText(/R\$\s2\.400,00\s*1 assinatura/);
    await expect(metric(page, 'A receber em 7 dias')).toHaveText(/R\$\s5\.900,00\s*5 renovações/);
    await expect(metric(page, 'Reembolsos a decidir')).toHaveText(/R\$\s20,00\s*1 pedido/);
    await expect(metric(page, 'Divergências')).toContainText('1');
    await expect(page.getByRole('heading', { level: 2 })).toHaveText('4 itens na fila');
    await showAreaTabs(page);
    await expect(page.getByRole('navigation', { name: 'Seções de Cobrança' }).getByRole('link', { name: 'Fila de trabalho' })).toHaveAttribute('aria-current', 'page');

    const late = row(page, 'Comarca Modelo');
    await expect(late).toContainText('Fokus Law, Law Institucional');
    await expect(late).toContainText('Pagamento recusado');
    await expect(late).toContainText('Última recusa');
    await expect(late).toContainText('12/12/2026');
    await expect(late).toContainText('Em tolerância');
    await expect(late).toContainText('Até 30/12/2026, em 2 unidades');
    await expect(row(page, 'Pedido de reembolso').getByRole('cell').filter({ hasText: 'Nenhum' })).toHaveCount(1);
    // Sem valor registrado, a fila diz isso em vez de mostrar R$ 0,00.
    await expect(row(page, 'Clínica Modelo')).toContainText('Não informado');
    await expect(row(page, 'Clínica Modelo')).toContainText('Nenhuma unidade ligada');
});

test('cada item leva ao lugar onde se resolve', async ({ page }) => {
    await open(page);
    await expect(row(page, 'Comarca Modelo').getByRole('link')).toHaveAttribute('href', '/backoffice/empresa?id=COM-1&aba=contrato');
    await expect(row(page, 'Clínica Modelo').getByRole('link', { name: 'Abrir contrato de Clínica Modelo' })).toBeVisible();
    await expect(row(page, 'Pedido de reembolso').getByRole('link', { name: 'Abrir reembolso de Escritório Modelo' })).toHaveAttribute('href', '/backoffice/reembolsos?id=RFD-1');
    const alert = { id: 'RCA-1', company_name: 'Escritório Modelo', type: 'payment_status', internal_status: 'recusado', mercado_pago_status: 'approved', impact: 'alto', status: 'aberta' };
    await page.route('**/api/backoffice/reconciliation?**', (route) => route.fulfill({ json: { data: [alert], meta: { total: 1, current_page: 1, last_page: 1, per_page: 15 } } }));
    await page.route('**/api/backoffice/reconciliation/RCA-1', (route) => route.fulfill({ json: alert }));
    await page.evaluate(() => { window.__sameDocument = true; });
    await row(page, 'Pagamento divergente').getByRole('link', { name: 'Analisar divergência de Escritório Modelo' }).click();
    await expect(page).toHaveURL(/\/backoffice\/conciliacao\?id=RCA-1$/);
    await expect(page.locator('#billing-detail-sections')).toContainText('Escritório Modelo');
    expect(await page.evaluate(() => window.__sameDocument)).toBe(true);
});

test('quem não abre a ficha da empresa vai para a lista de assinaturas', async ({ page }) => {
    await open(page, { granted: permissions.filter((permission) => permission !== 'platform.companies.view') });
    await expect(row(page, 'Comarca Modelo').getByRole('link')).toHaveAttribute('href', '/backoffice/assinaturas?q=Comarca%20Modelo');
});

test('filtro e busca ficam no endereço e valem para a exportação', async ({ page }) => {
    const seen = await open(page);
    await expect(filters(page).getByRole('button')).toHaveText([/^Tudo\s*4$/, /^Atraso\s*1$/, /^Divergência\s*1$/, /^Reembolso\s*1$/, /^Pendente\s*1$/]);
    await expect(filters(page).getByRole('button', { name: 'Tudo' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('link', { name: 'Exportar' })).toHaveAttribute('href', '/api/backoffice/billing/queue/export');

    await filters(page).getByRole('button', { name: 'Reembolso' }).click();
    await expect(page).toHaveURL(/\/cobranca\?tipo=reembolso$/);
    await expect(page.getByRole('heading', { level: 2 })).toHaveText('1 item na fila');
    await expect(filters(page).getByRole('button', { name: 'Reembolso' })).toHaveAttribute('aria-pressed', 'true');
    await expect(filters(page).getByRole('button', { name: 'Reembolso' })).toBeFocused();

    await page.getByRole('searchbox', { name: 'Empresa' }).fill('Escritório');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/cobranca\?tipo=reembolso&q=Escrit%C3%B3rio$/);
    await expect.poll(() => seen.at(-1)).toEqual({ kind: 'reembolso', q: 'Escritório', page: '1' });
    await expect(page.getByRole('link', { name: 'Exportar' })).toHaveAttribute('href', '/api/backoffice/billing/queue/export?kind=reembolso&q=Escrit%C3%B3rio');

    await page.reload();
    await expect(page.getByRole('searchbox', { name: 'Empresa' })).toHaveValue('Escritório');
    await expect.poll(() => seen.at(-1)).toEqual({ kind: 'reembolso', q: 'Escritório', page: '1' });

    await page.getByRole('button', { name: 'Limpar filtros' }).click();
    await expect(page).toHaveURL(/\/cobranca$/);
    await expect(page.getByRole('searchbox', { name: 'Empresa' })).toBeFocused();
    await expect(page.getByRole('heading', { level: 2 })).toHaveText('4 itens na fila');
});

test('a paginação troca de página, guarda o endereço e mantém o foco', async ({ page }) => {
    const seen = await open(page, { respond: (route, query) => route.fulfill({ json: reply(items, { meta: { total: 45, current_page: Number(query.page), last_page: 3, per_page: 20 } }) }) });
    await page.getByRole('navigation', { name: 'Paginação da fila' }).getByRole('button', { name: 'Próxima página' }).click();
    await expect(page).toHaveURL(/\/cobranca\?page=2$/);
    await expect.poll(() => seen.at(-1)).toEqual({ page: '2' });
    await expect(page.getByRole('navigation', { name: 'Paginação da fila' }).locator('[aria-current="page"]')).toBeFocused();
    // Trocar o filtro volta à primeira página.
    await filters(page).getByRole('button', { name: 'Atraso' }).click();
    await expect.poll(() => seen.at(-1)).toEqual({ kind: 'atraso', page: '1' });
});

test('"Nova assinatura" abre o cadastro na página de Assinaturas', async ({ page }) => {
    await open(page);
    await page.getByRole('link', { name: 'Nova assinatura' }).click();
    await expect(page.locator('#page-content')).toHaveAttribute('data-backoffice-page', 'subscriptions');
    await expect(page.locator('#subscription-create-drawer, #subscription-drawer').filter({ visible: true })).toHaveCount(1);
});

test('fila vazia, busca sem resultado e falha têm cada uma a sua explicação', async ({ page }) => {
    let fail = true;
    await open(page, { respond: (route, query) => fail ? route.fulfill({ status: 503, json: { message: 'Serviço indisponível.' } }) : route.fulfill({ json: reply([], query.q ? {} : { counts: { atraso: 0, divergencia: 0, reembolso: 0, pendente: 0 } }) }) });
    await expect(page.getByRole('alert')).toContainText('Serviço indisponível.');
    fail = false;
    await page.getByRole('button', { name: 'Tentar novamente' }).click();
    await expect(page.getByText('Nada atrasado, pendente ou divergente.')).toBeVisible();
    await page.getByRole('searchbox', { name: 'Empresa' }).fill('zzz');
    await page.keyboard.press('Enter');
    await expect(page.getByText('Nenhum item encontrado com estes filtros.')).toBeVisible();
});

test('o perfil vê só os totais, os filtros e as ações que pode usar', async ({ page }) => {
    await open(page, {
        path: '/backoffice/cobranca?tipo=atraso', granted: ['platform.payments.view', 'platform.refunds.request'],
        respond: (route) => route.fulfill({ json: reply([items[2]], { summary: { overdue: null, upcoming: null, refunds: summary.refunds, divergences: null }, counts: { reembolso: 1 } }) }),
    });
    await expect(page.locator('.backoffice-metric')).toHaveCount(1);
    // Tipo que o perfil não consulta é ignorado no endereço; com um tipo só, não há o que filtrar.
    await expect(filters(page)).toHaveCount(0);
    await expect(page.getByRole('heading', { level: 2 })).toHaveText('1 item na fila');
    await expect(page.getByRole('link', { name: 'Nova assinatura' })).toHaveCount(0);
});

for (const width of [1440, 768, 320]) {
    for (const colorScheme of width === 1440 ? ['light', 'dark'] : ['light']) {
        test(`a fila cabe em ${width}px e passa no axe (${colorScheme})`, async ({ page }) => {
            await page.emulateMedia({ colorScheme });
            await open(page, { width });
            await expect(row(page, 'Comarca Modelo')).toBeVisible();
            expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
            const metrics = await page.locator('.backoffice-metric').evaluateAll((cards) => cards.map((card) => card.getBoundingClientRect().top));
            expect(new Set(metrics).size, 'linhas de indicadores').toBe({ 1440: 1, 768: 2, 320: 2 }[width]);
            const search = await page.locator('.backoffice-list-field--search .fs-input-group > *').evaluateAll((parts) => parts.map((part) => part.getBoundingClientRect().height));
            expect(new Set(search).size, 'ícone e campo de busca com a mesma altura').toBe(1);
            expect(await page.locator('.container-content').evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
            const { violations } = await new AxeBuilder({ page }).include('#page-content').analyze();
            expect(violations.map(({ id, nodes }) => [id, nodes.map((node) => node.target.join(' '))])).toEqual([]);
        });
    }
}
