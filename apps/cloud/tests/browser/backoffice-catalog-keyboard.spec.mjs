import { test, expect } from '@playwright/test';
import { chooseRowAction, rowMenuTrigger } from './support/row-actions.mjs';
import { showAreaTabs } from './support/backoffice-navigation.mjs';
import { openFilters } from './support/list-filters.mjs';

// Catálogo no padrão "Página de lista" (REI-792 etapa 4c, sétima e última migração):
// Produtos, Planos e Interessados funcionam só com teclado. Filtros na ordem do Tab,
// Aplicar e Limpar filtros, ações da linha com nome que diz a ação e o registro, detalhe
// no drawer com o foco de volta à linha, pausar pela confirmação sem campo (alertdialog:
// Esc não altera nada, confirmar altera uma única vez), "Tentar novamente", estados vazios
// e, depois de cada redesenho da lista, o foco no botão equivalente da mesma linha.

const admin = {
    id: 'PAD_CAT_KEY', name: 'Admin sintético', role: 'superadministrador',
    permissions: ['platform.catalog.manage', 'platform.catalog.publish', 'platform.product_interests.manage'],
};

const product = (id, name, code, status, extra = {}) => ({
    id, name, code, status, version: 1, display_order: 1, publication_pending: false, published_catalog_version: 2, release_version: 'v2.0',
    technical_description: 'Descrição técnica sintética.', commercial_content: 'Conteúdo comercial sintético.', plans: [], modules: [], ...extra,
});
const plan = (id, name, code, status, publication, extra = {}) => ({
    id, name, full_name: name, code, status, publication_state: publication, product_id: 'PRD_LAW', product_name: 'Fokus Law', product_code: 'law',
    segment: 'advocacia', monthly_amount: 24.9, annual_amount: 249, subscription_count: 0, published_version: 1, release_version: 'v1.0',
    module_ids: [], personalization_defaults: [], version: 1, ...extra,
});
const interest = (id, name, status) => ({
    id, name, email: `${id.toLowerCase()}@example.test`, products: ['law'], profiles: ['Advocacia'], status,
    last_submitted_at: '2026-12-01T12:00:00Z', consented_at: '2026-12-01T12:00:00Z', privacy_version: '1',
});

const setup = async (page, { failures = 0, products, plans, interests } = {}) => {
    const state = {
        failures,
        mutations: [],
        listRequests: 0,
        products: products ?? [
            product('PRD_LAW', 'Fokus Law', 'law', 'ativo'),
            product('PRD_LEAD', 'Fokus Lead', 'lead', 'ativo'),
            product('PRD_ACAD', 'Fokus Academy', 'academy', 'pausado'),
        ],
        plans: plans ?? [
            plan('PLN_ESSENCIAL', 'Essencial', 'law-essencial', 'ativo', 'publicado'),
            plan('PLN_PRO', 'Profissional', 'law-pro', 'ativo', 'publicado', { monthly_amount: 49.9, annual_amount: 499 }),
            plan('PLN_ANTIGO', 'Antigo', 'law-antigo', 'pausado', 'rascunho'),
        ],
        interests: interests ?? [
            interest('INT_ANA', 'Ana Sintética', 'novo'),
            interest('INT_BRUNO', 'Bruno Sintético', 'contatado'),
        ],
    };
    const fail = (route) => {
        if (state.failures <= 0) return false;
        state.failures -= 1;
        route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ message: 'Serviço indisponível.' }) });
        return true;
    };
    await page.route('**/api/backoffice/auth/me', (route) => route.fulfill({ json: { admin } }));
    await page.route((url) => url.pathname.startsWith('/api/backoffice/catalog') || url.pathname === '/api/backoffice/plans', (route) => {
        const request = route.request();
        const { pathname } = new URL(request.url());
        if (pathname.endsWith('/impact')) return route.fulfill({ json: { companies: 0, law_units: 0 } });
        if (request.method() === 'GET') {
            state.listRequests += 1;
            if (fail(route)) return undefined;
            if (pathname === '/api/backoffice/catalog/products') return route.fulfill({ json: { products: state.products } });
            if (pathname === '/api/backoffice/plans') return route.fulfill({ json: state.plans });
            return route.fulfill({ json: { products: state.products.map((item) => ({ ...item, plans: state.plans.filter((entry) => entry.product_id === item.id) })), publications: [], options: {} } });
        }
        state.mutations.push({ method: request.method(), path: pathname });
        const [, kind, id, action] = pathname.replace('/api/backoffice/catalog/', '/').split('/');
        const collection = kind === 'plans' ? state.plans : state.products;
        const record = collection.find((item) => item.id === id);
        if (record && action === 'pause') record.status = 'pausado';
        if (record && action === 'activate') record.status = 'ativo';
        // Exclusão confirmada: o registro sai da lista, como no servidor.
        if (record && request.method() === 'DELETE') collection.splice(collection.indexOf(record), 1);
        return route.fulfill({ json: { ok: true } });
    });
    await page.route((url) => url.pathname.startsWith('/api/backoffice/product-interests'), (route) => {
        const request = route.request();
        const url = new URL(request.url());
        if (url.pathname === '/api/backoffice/product-interests-options') {
            return route.fulfill({ json: { products: [], meta: { current_page: 1, has_more: false }, historical_index_ready: true } });
        }
        const id = url.pathname.split('/')[4];
        if (!id) {
            state.listRequests += 1;
            if (fail(route)) return undefined;
            const status = url.searchParams.get('status') || '';
            const data = state.interests.filter((item) => !status || item.status === status);
            return route.fulfill({ json: { data, meta: { total: data.length, current_page: 1, last_page: 1 } } });
        }
        const record = state.interests.find((item) => item.id === id);
        if (request.method() === 'PATCH') {
            state.mutations.push({ method: 'PATCH', path: url.pathname });
            record.status = request.postDataJSON().status;
            return route.fulfill({ json: { interest: record } });
        }
        return route.fulfill({ json: { interest: record } });
    });
    return state;
};

const focusedId = (page) => page.evaluate(() => document.activeElement?.id || document.activeElement?.getAttribute('aria-label') || document.activeElement?.tagName);
const focusIsInside = (page, selector) => page.evaluate((target) => document.querySelector(target)?.contains(document.activeElement) ?? false, selector);

// Avança com Tab até o alvo, sem mouse; falha se passar do limite.
const tabUntil = async (page, locator, { limit = 40, key = 'Tab' } = {}) => {
    for (let step = 0; step < limit; step += 1) {
        if (await locator.evaluate((element) => element === document.activeElement)) return step;
        await page.keyboard.press(key);
    }
    await expect(locator).toBeFocused();
    return limit;
};

const expectAmberRing = async (locator) => {
    const ring = await locator.evaluate((element) => {
        const style = getComputedStyle(element);
        return { width: style.outlineWidth, style: style.outlineStyle, color: style.outlineColor };
    });
    expect(ring.width).toBe('3px');
    expect(ring.style).toBe('solid');
    // --admin-signal: #ED9B33.
    expect(ring.color).toBe('rgb(237, 155, 51)');
};

for (const [name, viewport] of [['desktop', { width: 1440, height: 900 }], ['mobile', { width: 375, height: 812 }]]) {
    test(`Produtos: jornada completa só com teclado (${name})`, async ({ page }) => {
        const errors = [];
        page.on('pageerror', (error) => errors.push(error.message));
        await page.setViewportSize(viewport);
        const state = await setup(page);

        await page.goto('/backoffice/produtos');
        await expect(page.locator('#page-content')).toHaveAttribute('data-backoffice-page', 'products');
        const rows = page.locator('#product-list tr');
        await expect(rows).toHaveCount(3);
        await expect(rows.first().locator('th[scope="row"]')).toContainText('Fokus Law');
        await expect(rows.first().locator('th[scope="row"] .backoffice-mono')).toHaveText('law');
        await expect(rows.first().locator('td[data-label="Versão do catálogo"]')).toHaveText('v2.0');
        await expect(page.locator('#product-filter-form')).toHaveAttribute('role', 'search');
        await expect(page.locator('#product-filter-clear')).toBeHidden();
        await expect(page.locator('#product-table-summary')).toHaveText('3 registros encontrados');
        // Status por tom: o texto diz o status; o tom vem de data-tone.
        await expect(rows.first().locator('td[data-label="Status"] .backoffice-status[data-tone="success"]')).toHaveText('Ativo');
        await expect(rows.nth(2).locator('td[data-label="Status"] .backoffice-status[data-tone="warning"]')).toHaveText('Pausado');

        // Cabeçalho com uma única ação primária; depois dela, busca, status e Aplicar.
        const create = page.locator('#product-new');
        await expect(page.locator('.backoffice-list-header .fs-btn-primary')).toHaveCount(1);
        await create.focus();
        await expectAmberRing(create);
        // As abas da área vêm logo depois do cabeçalho, uma parada por página.
        await showAreaTabs(page);
        await create.focus();
        const tabs = page.getByRole('navigation', { name: 'Seções de Catálogo' }).getByRole('link');
        await page.keyboard.press('Tab');
        await expect(tabs.first()).toBeFocused();
        await tabUntil(page, tabs.last(), { limit: 5 });
        await openFilters(page);
        await tabs.last().focus();
        const order = [];
        for (let step = 0; step < 8 && order.at(-1) !== 'product-filter-submit'; step += 1) {
            await page.keyboard.press('Tab');
            order.push(await focusedId(page));
        }
        expect(order).toEqual(['product-search', 'product-filters-toggle', 'product-status-filter', 'product-filter-submit']);

        await tabUntil(page, page.locator('#product-search'), { key: 'Shift+Tab', limit: 4 });
        await page.keyboard.type('Lead');
        await page.keyboard.press('Enter');
        await expect(rows).toHaveCount(1);
        await expect(page.locator('#product-table-summary')).toHaveText('1 registro encontrado');

        // Limpar filtros aparece com filtro ativo e devolve a lista completa, com o foco na busca.
        const clear = page.locator('#product-filter-clear');
        await expect(clear).toBeVisible();
        await tabUntil(page, clear, { limit: 6 });
        await expectAmberRing(clear);
        await page.keyboard.press('Enter');
        await expect(page.locator('#product-search')).toBeFocused();
        await expect(page.locator('#product-search')).toHaveValue('');
        await expect(rows).toHaveCount(3);
        await expect(clear).toBeHidden();

        // Ação da linha: o texto diz a ação; o nome acessível, também o produto.
        const details = page.getByRole('button', { name: 'Ver detalhes do produto Fokus Law', exact: true });
        await tabUntil(page, details, { limit: 10 });
        await expectAmberRing(details);
        await expect(details).toHaveText('Ver detalhes');
        await expect(details).toHaveCSS('height', '32px');

        // Detalhe: Enter abre o drawer e o foco entra nele; Esc fecha e devolve o foco à linha.
        await page.keyboard.press('Enter');
        await expect(page.locator('#product-drawer')).toBeVisible();
        await expect(page.locator('#product-drawer')).toHaveClass(/backoffice-list-drawer/);
        await expect(page.locator('#product-drawer-kicker')).toHaveText('Consulta');
        await expect(page.locator('#product-view-code')).toHaveClass(/backoffice-mono/);
        await expect.poll(() => focusIsInside(page, '#product-drawer')).toBe(true);
        await page.keyboard.press('Escape');
        await expect(page.locator('#product-drawer')).toBeHidden();
        await expect(details).toBeFocused();

        // Pausar: confirmação sem campo (alertdialog). Esc não altera nada.
        const pause = page.getByRole('button', { name: 'Pausar produto Fokus Law', exact: true, includeHidden: true });
        await tabUntil(page, rowMenuTrigger(pause), { limit: 3 });
        await expectAmberRing(rowMenuTrigger(pause));
        await chooseRowAction(page, pause);
        const dialog = page.getByRole('alertdialog', { name: 'Pausar produto?' });
        await expect(dialog).toBeVisible();
        await expect(dialog.getByRole('button', { name: 'Voltar' })).toBeFocused();
        await page.keyboard.press('Escape');
        await expect(page.locator('dialog.backoffice-dialog')).toHaveCount(0);
        await expect(rowMenuTrigger(pause)).toBeFocused();
        expect(state.mutations).toHaveLength(0);

        // De novo: Tab até "Pausar produto" e Enter confirma uma única vez.
        await chooseRowAction(page, pause);
        await expect(dialog).toBeVisible();
        await tabUntil(page, dialog.getByRole('button', { name: 'Pausar produto', exact: true }), { limit: 4 });
        await page.keyboard.press('Enter');
        await expect.poll(() => state.mutations.length).toBe(1);
        expect(state.mutations[0]).toEqual({ method: 'POST', path: '/api/backoffice/catalog/products/PRD_LAW/pause' });
        await expect(page.locator('dialog.backoffice-dialog')).toHaveCount(0);
        await expect(rows.first().locator('td[data-label="Status"] .backoffice-status[data-tone="warning"]')).toHaveText('Pausado');
        // A linha foi redesenhada: o foco vai para a ação equivalente, Ativar, da mesma linha.
        await expect(rowMenuTrigger(page.getByRole('button', { name: 'Ativar produto Fokus Law', exact: true, includeHidden: true }))).toBeFocused();
        expect(state.mutations).toHaveLength(1);
        expect(errors).toEqual([]);
    });

    test(`Planos: jornada completa só com teclado (${name})`, async ({ page }) => {
        const errors = [];
        page.on('pageerror', (error) => errors.push(error.message));
        await page.setViewportSize(viewport);
        const state = await setup(page);

        await page.goto('/backoffice/planos');
        await expect(page.locator('#page-content')).toHaveAttribute('data-backoffice-page', 'subscription-plans');
        const rows = page.locator('#plan-list tr');
        await expect(rows).toHaveCount(3);
        await expect(rows.first().locator('th[scope="row"]')).toContainText('Essencial');
        await expect(rows.first().locator('th[scope="row"] .backoffice-mono')).toHaveText('law-essencial');
        // Preços em JetBrains Mono, na coluna numérica.
        await expect(rows.first().locator('td.backoffice-col--number[data-label="Valores"] .plan-price-value').first()).toHaveCSS('font-family', /JetBrains Mono/);
        await expect(page.locator('#plan-filter-form')).toHaveAttribute('role', 'search');
        await expect(page.locator('#plan-filter-clear')).toBeHidden();
        await expect(rows.nth(2).locator('td[data-label="Status"] .backoffice-status[data-tone="warning"]')).toHaveText('Pausado');

        const create = page.locator('#plan-new');
        await expect(page.locator('.backoffice-list-header .fs-btn-primary')).toHaveCount(1);
        await create.focus();
        await expectAmberRing(create);
        // As abas da área vêm logo depois do cabeçalho, uma parada por página.
        await showAreaTabs(page);
        await create.focus();
        const tabs = page.getByRole('navigation', { name: 'Seções de Catálogo' }).getByRole('link');
        await page.keyboard.press('Tab');
        await expect(tabs.first()).toBeFocused();
        await tabUntil(page, tabs.last(), { limit: 5 });
        await openFilters(page);
        await tabs.last().focus();
        const order = [];
        for (let step = 0; step < 8 && order.at(-1) !== 'plan-filter-submit'; step += 1) {
            await page.keyboard.press('Tab');
            order.push(await focusedId(page));
        }
        expect(order).toEqual(['plan-search', 'plan-filters-toggle', 'plan-status-filter', 'plan-segment-filter', 'plan-filter-submit']);

        // Status pelo teclado: Pausados (4ª opção) e Aplicar.
        await page.locator('#plan-status-filter').focus();
        await page.keyboard.press('ArrowDown');
        await page.keyboard.press('ArrowDown');
        await page.keyboard.press('ArrowDown');
        await tabUntil(page, page.locator('#plan-filter-submit'), { limit: 3 });
        await page.keyboard.press('Enter');
        await expect(rows).toHaveCount(1);
        await expect(page.locator('#plan-table-summary')).toHaveText('1 registro encontrado');
        const clear = page.locator('#plan-filter-clear');
        await expect(clear).toBeVisible();
        await tabUntil(page, clear, { key: 'Shift+Tab', limit: 5 });
        await page.keyboard.press('Enter');
        await expect(page.locator('#plan-search')).toBeFocused();
        await expect(rows).toHaveCount(3);
        await expect(clear).toBeHidden();

        // Detalhe: Enter abre o drawer; Esc fecha e devolve o foco ao botão da linha
        // (o gatilho registrado do drawer é um botão oculto).
        const details = page.getByRole('button', { name: 'Ver detalhes do plano Profissional', exact: true });
        await tabUntil(page, details, { limit: 14 });
        await expect(details).toHaveText('Ver detalhes');
        await page.keyboard.press('Enter');
        await expect(page.locator('#plan-drawer')).toBeVisible();
        await expect(page.locator('#plan-drawer-kicker')).toHaveText('Consulta');
        await expect.poll(() => focusIsInside(page, '#plan-drawer')).toBe(true);
        await page.keyboard.press('Escape');
        await expect(page.locator('#plan-drawer')).toBeHidden();
        await expect(details).toBeFocused();

        // Pausar: Esc não altera nada; confirmar altera uma única vez.
        const pause = page.getByRole('button', { name: 'Pausar plano Profissional', exact: true, includeHidden: true });
        await tabUntil(page, rowMenuTrigger(pause), { limit: 3 });
        await expectAmberRing(rowMenuTrigger(pause));
        await chooseRowAction(page, pause);
        const dialog = page.getByRole('alertdialog', { name: 'Pausar plano?' });
        await expect(dialog).toBeVisible();
        await expect(dialog.getByRole('button', { name: 'Voltar' })).toBeFocused();
        await page.keyboard.press('Escape');
        await expect(page.locator('dialog.backoffice-dialog')).toHaveCount(0);
        await expect(rowMenuTrigger(pause)).toBeFocused();
        expect(state.mutations).toHaveLength(0);
        await chooseRowAction(page, pause);
        await expect(dialog).toBeVisible();
        await tabUntil(page, dialog.getByRole('button', { name: 'Pausar plano', exact: true }), { limit: 4 });
        await page.keyboard.press('Enter');
        await expect.poll(() => state.mutations.length).toBe(1);
        expect(state.mutations[0]).toEqual({ method: 'POST', path: '/api/backoffice/catalog/plans/PLN_PRO/pause' });
        await expect(rows.nth(1).locator('td[data-label="Status"] .backoffice-status[data-tone="warning"]')).toHaveText('Pausado');
        // Redesenho: Pausar sumiu da linha; o foco vai ao equivalente, Ativar plano.
        await expect(rowMenuTrigger(page.getByRole('button', { name: 'Ativar plano Profissional', exact: true, includeHidden: true }))).toBeFocused();
        expect(state.mutations).toHaveLength(1);
        expect(errors).toEqual([]);
    });

    test(`Interessados: jornada completa só com teclado (${name})`, async ({ page }) => {
        const errors = [];
        page.on('pageerror', (error) => errors.push(error.message));
        await page.setViewportSize(viewport);
        const state = await setup(page);

        await page.goto('/backoffice/interesses');
        const rows = page.locator('#interest-list tr');
        await expect(rows).toHaveCount(2);
        await expect(rows.first().locator('th[scope="row"]')).toHaveText('Ana Sintética');
        await expect(rows.first().locator('td[data-label="Status"] .backoffice-status[data-tone="warning"]')).toHaveText('Novo');
        await expect(rows.nth(1).locator('td[data-label="Status"] .backoffice-status[data-tone="info"]')).toHaveText('Contatado');
        await expect(page.locator('#interest-filter-form')).toHaveAttribute('role', 'search');
        await expect(page.locator('#interest-filter-clear')).toBeHidden();
        // Página de consulta: nenhuma ação primária no cabeçalho.
        await expect(page.locator('.backoffice-list-header .fs-btn-primary')).toHaveCount(0);

        const productField = page.locator('#interest-product-filter');
        await productField.focus();
        await expectAmberRing(productField);
        await openFilters(page);
        await productField.focus();
        const order = [];
        for (let step = 0; step < 6 && order.at(-1) !== 'interest-filter-submit'; step += 1) {
            await page.keyboard.press('Tab');
            order.push(await focusedId(page));
        }
        expect(order).toEqual(['interest-filters-toggle', 'interest-origin-filter', 'interest-profile-filter', 'interest-status-filter', 'interest-filter-submit']);

        // Status Contatado (3ª opção) e Aplicar: a consulta vai ao servidor com o filtro.
        await page.locator('#interest-status-filter').focus();
        await page.keyboard.press('ArrowDown');
        await page.keyboard.press('ArrowDown');
        await tabUntil(page, page.locator('#interest-filter-submit'), { limit: 3 });
        await page.keyboard.press('Enter');
        await expect(rows).toHaveCount(1);
        await expect(rows.first().locator('th[scope="row"]')).toHaveText('Bruno Sintético');
        const clear = page.locator('#interest-filter-clear');
        await expect(clear).toBeVisible();
        await tabUntil(page, clear, { key: 'Shift+Tab', limit: 5 });
        await expectAmberRing(clear);
        await page.keyboard.press('Enter');
        await expect(productField).toBeFocused();
        await expect(page.locator('#interest-status-filter')).toHaveValue('');
        await expect(rows).toHaveCount(2);
        await expect(clear).toBeHidden();

        // Detalhe: o foco vai ao título do detalhe e "Fechar" o devolve à linha.
        const details = page.getByRole('button', { name: 'Ver detalhes do interesse de Bruno Sintético', exact: true });
        await tabUntil(page, details, { limit: 16 });
        await expectAmberRing(details);
        await expect(details).toHaveText('Ver detalhes');
        await page.keyboard.press('Enter');
        await expect(page.locator('#interest-detail')).toBeVisible();
        await expect(page.locator('#interest-detail-name')).toBeFocused();
        await expect(page.locator('#interest-detail-name')).toHaveText('Bruno Sintético');
        await tabUntil(page, page.locator('#interest-detail-close'), { limit: 3 });
        await page.keyboard.press('Enter');
        await expect(page.locator('#interest-detail')).toBeHidden();
        await expect(details).toBeFocused();

        // Salvar status pelo teclado: uma única alteração e a lista recarregada.
        await page.keyboard.press('Enter');
        await expect(page.locator('#interest-detail-name')).toBeFocused();
        await tabUntil(page, page.locator('#interest-detail-status'), { limit: 6 });
        await page.keyboard.press('ArrowDown');
        await tabUntil(page, page.getByRole('button', { name: 'Salvar status' }), { limit: 2 });
        await page.keyboard.press('Enter');
        await expect.poll(() => state.mutations.length).toBe(1);
        expect(state.mutations[0]).toEqual({ method: 'PATCH', path: '/api/backoffice/product-interests/INT_BRUNO' });
        await expect(page.locator('#interest-message')).toContainText('Status atualizado.');
        await expect(rows.nth(1).locator('.backoffice-status[data-tone="success"]')).toHaveText('Qualificado');
        expect(errors).toEqual([]);
    });
}

test('Produtos: lista vazia sem filtro convida a cadastrar; com filtro explica como sair dele', async ({ page }) => {
    await setup(page, { products: [] });
    await page.goto('/backoffice/produtos');
    const empty = page.locator('.backoffice-products-page [data-fs-datatable-empty]');
    await expect(empty).toBeVisible();
    await expect(empty).toContainText('Nenhum produto cadastrado.');
    await expect(empty).toContainText('Use Novo produto para cadastrar o primeiro.');
    await expect(page.locator('#product-list tr')).toHaveCount(0);
    await expect(page.locator('#product-filter-clear')).toBeHidden();
    await page.locator('#product-search').fill('inexistente');
    await expect(empty).toContainText('Nenhum produto encontrado com os filtros informados.');
    await expect(page.locator('#product-filter-clear')).toBeVisible();
});

test('Planos: lista vazia usa o estado vazio, sem linha de colspan', async ({ page }) => {
    await setup(page, { plans: [] });
    await page.goto('/backoffice/planos');
    const empty = page.locator('.backoffice-plans-page [data-fs-datatable-empty]');
    await expect(empty).toBeVisible();
    await expect(empty).toContainText('Nenhum plano cadastrado.');
    await expect(page.locator('#plan-list tr')).toHaveCount(0);
    await expect(page.locator('#plan-table-summary')).toHaveText('0 registros encontrados');
});

test('Interessados: lista vazia mantém a lista visível e explica o filtro', async ({ page }) => {
    await setup(page, { interests: [] });
    await page.goto('/backoffice/interesses');
    await expect(page.locator('#interest-list')).toBeVisible();
    await expect(page.locator('#interest-list .backoffice-list-state-row')).toContainText('Nenhum interesse encontrado.');
    await openFilters(page);
    await page.locator('#interest-profile-filter').fill('Advocacia');
    await page.locator('#interest-filter-submit').press('Enter');
    await expect(page.locator('#interest-list .backoffice-list-state-row')).toContainText('Nenhum interesse encontrado com os filtros informados.');
    await expect(page.locator('#interest-filter-clear')).toBeVisible();
});

for (const [label, path, retryName, rowsSelector, count, titleName, errorText] of [
    ['Produtos', '/backoffice/produtos', 'Tentar novamente', '#product-list tr', 3, 'Produtos cadastrados', 'Não foi possível carregar os produtos.'],
    ['Planos', '/backoffice/planos', 'Tentar novamente', '#plan-list tr', 3, 'Planos cadastrados', 'Não foi possível carregar os planos.'],
]) {
    test(`${label}: falha de carregamento oferece "Tentar novamente" pelo teclado`, async ({ page }) => {
        const state = await setup(page, { failures: 1 });
        await page.goto(path);
        const errorState = page.locator('.backoffice-list-page [data-fs-datatable-error]');
        await expect(errorState).toBeVisible();
        await expect(errorState).toHaveAttribute('role', 'alert');
        await expect(errorState).toContainText(errorText);
        await expect(errorState).toContainText('Serviço indisponível.');
        await expect(page.locator('.backoffice-list-page [data-fs-datatable-loading]')).toBeHidden();
        await expect(page.locator('.backoffice-list-page [data-fs-datatable-empty]')).toBeHidden();
        await expect(page.locator(rowsSelector)).toHaveCount(0);
        const retry = page.getByRole('button', { name: retryName });
        await retry.focus();
        await expectAmberRing(retry);
        await page.keyboard.press('Enter');
        await expect(page.locator(rowsSelector)).toHaveCount(count);
        await expect(errorState).toBeHidden();
        await expect(page.getByRole('heading', { name: titleName, level: 2 })).toBeFocused();
        expect(state.listRequests).toBeGreaterThanOrEqual(2);
    });
}

test('Interessados: falha de carregamento mostra o estado de erro com um único "Tentar novamente"', async ({ page }) => {
    const state = await setup(page, { failures: 1 });
    await page.goto('/backoffice/interesses');
    const errorState = page.locator('#interest-list-error');
    await expect(errorState).toBeVisible();
    await expect(errorState).toHaveAttribute('role', 'alert');
    await expect(errorState).toContainText('Serviço indisponível.');
    await expect(page.getByRole('button', { name: 'Tentar novamente' })).toHaveCount(1);
    const retry = page.locator('#interest-list-retry');
    await retry.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#interest-list tr')).toHaveCount(2);
    await expect(errorState).toBeHidden();
    expect(state.listRequests).toBe(2);
});

test('Planos: atualização da lista com o foco numa linha mantém o foco nela', async ({ page }) => {
    const state = await setup(page);
    await page.goto('/backoffice/planos');
    await expect(page.locator('#plan-list tr')).toHaveCount(3);
    const details = page.getByRole('button', { name: 'Ver detalhes do plano Antigo', exact: true });
    // As seis áreas e as cinco páginas do Catálogo, no menu e nas abas, vêm antes do conteúdo.
    await tabUntil(page, details, { limit: 34 });
    // Um redesenho vindo de fora (filtro reenviado) recria todas as linhas da lista.
    state.plans.unshift(plan('PLN_NOVO', 'Novo', 'law-novo', 'ativo', 'publicado'));
    await page.locator('#plan-filter-form').evaluate((form) => form.requestSubmit());
    await expect(details).toBeFocused();
    // Com o foco fora da lista, o redesenho não o move.
    await page.locator('#plan-search').focus();
    await page.locator('#plan-filter-form').evaluate((form) => form.requestSubmit());
    await expect(page.locator('#plan-search')).toBeFocused();
});

test('Produtos: excluir pede confirmação; Esc não exclui e confirmar exclui uma única vez', async ({ page }) => {
    const state = await setup(page);
    await page.goto('/backoffice/produtos');
    const remove = page.getByRole('button', { name: 'Excluir produto Fokus Academy', exact: true, includeHidden: true });
    await page.locator('#product-filters-toggle').focus();
    await tabUntil(page, rowMenuTrigger(remove), { limit: 20 });
    await expectAmberRing(rowMenuTrigger(remove));
    await chooseRowAction(page, remove);
    const dialog = page.getByRole('alertdialog', { name: 'Excluir produto?' });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('Esta ação não pode ser desfeita.');
    // Ação destrutiva: o foco começa em "Voltar".
    await expect(dialog.getByRole('button', { name: 'Voltar' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.locator('dialog.backoffice-dialog')).toHaveCount(0);
    await expect(rowMenuTrigger(remove)).toBeFocused();
    expect(state.mutations).toHaveLength(0);

    // "Voltar" também não exclui.
    await chooseRowAction(page, remove);
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(page.locator('dialog.backoffice-dialog')).toHaveCount(0);
    expect(state.mutations).toHaveLength(0);

    // Confirmar exclui uma única vez e a linha sai da lista.
    await rowMenuTrigger(remove).focus();
    await chooseRowAction(page, remove);
    await expect(dialog).toBeVisible();
    await tabUntil(page, dialog.getByRole('button', { name: 'Excluir produto', exact: true }), { limit: 4 });
    await page.keyboard.press('Enter');
    await expect.poll(() => state.mutations.length).toBe(1);
    expect(state.mutations[0]).toEqual({ method: 'DELETE', path: '/api/backoffice/catalog/products/PRD_ACAD' });
    await expect(page.getByRole('button', { name: 'Excluir produto Fokus Academy', exact: true, includeHidden: true })).toHaveCount(0);
    expect(state.mutations).toHaveLength(1);
});
