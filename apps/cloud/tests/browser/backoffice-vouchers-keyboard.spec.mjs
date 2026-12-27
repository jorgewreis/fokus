import { test, expect } from '@playwright/test';
import { chooseRowAction, rowMenuTrigger } from './support/row-actions.mjs';
import { closeFilters, openFilters } from './support/list-filters.mjs';

// Vouchers no padrão "Página de lista" (REI-792 etapa 4b, terceira página): a jornada
// inteira funciona só com teclado. Filtros na ordem do Tab, Aplicar e Limpar filtros,
// ações da linha com nome que diz a ação e o voucher, detalhe no drawer, a pausa de um
// voucher de lote pela confirmação sem campo (alertdialog) e, ao fechar cada camada, o
// foco volta a quem a abriu.

const admin = { id: 'PAD_KEY', name: 'Admin sintético', role: 'superadministrador', permissions: ['platform.vouchers.manage', 'platform.catalog.publish'] };
const products = [{ id: 'PRD_LAW', name: 'Fokus Law', code: 'law', plans: [{ id: 'PLN_1', name: 'Essencial', full_name: 'Fokus Law — Essencial', monthly_amount: 50, annual_amount: 500 }] }];
const batchVoucher = {
    id: 'VCH_KEY_LOTE', name: 'Campanha Alpha de lote', code: null, code_mode: 'batch', status: 'ativa', computed_status: 'ativa',
    discount_type: 'percentage', discount_value: 10, product_id: 'PRD_LAW', product_name: 'Fokus Law', plan_name: null, benefit_duration: 'm3',
    redemptions_count: 3, batch_code_count: 50, pending_batch_count: 0, starts_at: '2026-12-01', ends_at: '2027-06-30',
};
const singleVouchers = Array.from({ length: 16 }, (_, index) => ({
    id: `VCH_KEY_${String(index + 1).padStart(2, '0')}`, name: `Campanha comercial ${String(index + 1).padStart(2, '0')}`,
    code: `CAMPANHA${index + 1}`, code_mode: 'single', status: 'ativa', computed_status: 'ativa',
    discount_type: 'percentage', discount_value: 15, product_id: 'PRD_LAW', product_name: 'Fokus Law', plan_id: 'PLN_1', plan_name: 'Essencial',
    benefit_duration: 'm1', base_amount: 50, redemptions_count: 0, redemption_limit: 25, redemption_limit_per_company: 1,
    starts_at: '2026-09-01', ends_at: '2027-09-01',
}));
const batch = { id: 'VCB_KEY', voucher_id: batchVoucher.id, quantity: 50, prefix: 'FKS', status: 'ativo', file_sha256: 'abcdef1234567890', generated_by_name: 'Administração Fokus', created_at: '2026-12-15T12:00:00.000Z', activated_at: '2026-12-15T12:05:00.000Z', counts: { disponivel: 40, reservado: 2, resgatado: 3, revogado: 5 } };

const setup = async (page, { failures = 0 } = {}) => {
    const state = { status: 'ativa', patches: [], failures };
    const current = () => ({ ...batchVoucher, status: state.status, computed_status: state.status });
    await page.route('**/api/backoffice/auth/me', (route) => route.fulfill({ json: { admin } }));
    await page.route('**/api/backoffice/catalog', (route) => route.fulfill({ json: { products } }));
    await page.route('**/api/backoffice/vouchers?**', (route) => {
        if (state.failures > 0) {
            state.failures -= 1;
            return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ message: 'Serviço indisponível.' }) });
        }
        const url = new URL(route.request().url());
        const search = (url.searchParams.get('search') || '').toLocaleLowerCase('pt-BR');
        const all = [current(), ...singleVouchers];
        const filtered = all.filter((voucher) => !search || `${voucher.name} ${voucher.code || ''}`.toLocaleLowerCase('pt-BR').includes(search));
        const pageNumber = Number(url.searchParams.get('page') || 1);
        const perPage = Number(url.searchParams.get('per_page') || 15);
        return route.fulfill({ json: { data: filtered.slice((pageNumber - 1) * perPage, pageNumber * perPage), meta: { total: filtered.length, last_page: Math.max(1, Math.ceil(filtered.length / perPage)) } } });
    });
    await page.route(`**/api/backoffice/vouchers/${batchVoucher.id}`, (route) => {
        if (route.request().method() === 'PATCH') {
            state.patches.push(route.request().postDataJSON());
            state.status = route.request().postDataJSON().status;
            return route.fulfill({ json: { voucher: current() } });
        }
        return route.fulfill({ json: { voucher: current(), redemptions: [], reservations: [] } });
    });
    await page.route(`**/api/backoffice/vouchers/${batchVoucher.id}/code-batches`, (route) => route.fulfill({ json: { data: [batch] } }));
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
    test(`Vouchers: jornada completa só com teclado (${name})`, async ({ page }) => {
        const errors = [];
        page.on('pageerror', (error) => errors.push(error.message));
        await page.setViewportSize(viewport);
        const state = await setup(page);

        await page.goto('/backoffice/vouchers');
        await expect(page.locator('#page-content')).toHaveAttribute('data-backoffice-page', 'vouchers');
        const rows = page.locator('#voucher-list tr');
        await expect(rows).toHaveCount(15);
        await expect(rows.first().locator('th[scope="row"]')).toContainText('Campanha Alpha de lote');
        await expect(rows.first().locator('th[scope="row"]')).toContainText('Lote · 50 códigos');
        await expect(page.locator('#voucher-filter-form')).toHaveAttribute('role', 'search');
        await expect(page.locator('#voucher-filter-clear')).toBeHidden();
        await expect(page.locator('#voucher-table-summary')).toHaveText('17 vouchers encontrados');
        // Status por tom: o texto diz o status; o tom vem de data-tone.
        await expect(rows.first().locator('.backoffice-status[data-tone="success"]')).toHaveText('Ativa');

        // Cabeçalho com uma única ação primária; depois dela, busca, os três filtros e Aplicar.
        const create = page.locator('#voucher-create');
        await expect(page.locator('.backoffice-list-header .fs-btn-primary')).toHaveCount(1);
        await create.focus();
        await expectAmberRing(create);
        await openFilters(page);
        await create.focus();
        const order = [];
        for (let step = 0; step < 10 && order.at(-1) !== 'voucher-filter-submit'; step += 1) {
            await page.keyboard.press('Tab');
            order.push(await focusedId(page));
        }
        expect(order).toEqual(['voucher-search', 'voucher-filters-toggle', 'voucher-product-filter', 'voucher-type-filter', 'voucher-status-filter', 'voucher-filter-submit']);
        await expectAmberRing(page.locator('#voucher-filter-submit'));
        await closeFilters(page);

        await tabUntil(page, page.locator('#voucher-search'), { key: 'Shift+Tab', limit: 6 });
        await page.keyboard.type('Alpha');
        await page.keyboard.press('Enter');
        await expect(rows).toHaveCount(1);
        await expect(page.locator('#voucher-table-summary')).toHaveText('1 voucher encontrado');

        // Limpar filtros aparece com filtro ativo e devolve a lista completa, com o foco na busca.
        const clear = page.locator('#voucher-filter-clear');
        await expect(clear).toBeVisible();
        await tabUntil(page, clear, { limit: 8 });
        await expectAmberRing(clear);
        await page.keyboard.press('Enter');
        await expect(page.locator('#voucher-search')).toBeFocused();
        await expect(page.locator('#voucher-search')).toHaveValue('');
        await expect(rows).toHaveCount(15);
        await expect(clear).toBeHidden();

        // Tabela: a primeira ação da primeira linha vem logo depois da barra de filtros,
        // com nome acessível que diz a ação e o voucher.
        const view = page.getByRole('button', { name: 'Ver detalhes do voucher Campanha Alpha de lote', exact: true });
        const steps = await tabUntil(page, view, { limit: 10 });
        expect(steps).toBeLessThanOrEqual(6);
        await expectAmberRing(view);
        await expect(view).toHaveText('Ver detalhes');
        await expect(view).toHaveCSS('height', '32px');

        // Detalhe: Enter abre o drawer e o foco entra nele; Esc fecha e devolve o foco à linha.
        await page.keyboard.press('Enter');
        await expect(page.locator('#voucher-drawer')).toBeVisible();
        await expect(page.locator('#voucher-batch-section')).toBeVisible();
        await expect(page.locator('#voucher-drawer-kicker')).toHaveText('Consulta comercial');
        await expect.poll(() => focusIsInside(page, '#voucher-drawer')).toBe(true);
        await page.keyboard.press('Escape');
        await expect(page.locator('#voucher-drawer')).toBeHidden();
        await expect(view).toBeFocused();

        // Pausa de voucher de lote: confirmação sem campo (alertdialog) com as contagens reais.
        const pause = page.getByRole('button', { name: 'Pausar voucher Campanha Alpha de lote', exact: true, includeHidden: true });
        await tabUntil(page, rowMenuTrigger(pause), { limit: 6 });
        await expectAmberRing(rowMenuTrigger(pause));
        await chooseRowAction(page, pause);
        const dialog = page.getByRole('alertdialog', { name: 'Pausar voucher?' });
        await expect(dialog).toBeVisible();
        await expect(dialog).toContainText('Os 40 códigos ainda não usados');
        // O foco começa em Voltar: Enter por engano não pausa.
        await expect(dialog.getByRole('button', { name: 'Voltar' })).toBeFocused();
        await page.keyboard.press('Escape');
        await expect(page.locator('dialog.backoffice-dialog')).toHaveCount(0);
        await expect(rowMenuTrigger(pause)).toBeFocused();
        expect(state.patches).toEqual([]);

        // De novo: Tab até Pausar voucher e Enter confirma uma única vez.
        await chooseRowAction(page, pause);
        await expect(dialog).toBeVisible();
        await tabUntil(page, dialog.getByRole('button', { name: 'Pausar voucher', exact: true }), { limit: 4 });
        await page.keyboard.press('Enter');
        await expect.poll(() => state.patches.length).toBe(1);
        expect(state.patches).toEqual([{ status: 'suspensa' }]);
        await expect(page.locator('dialog.backoffice-dialog')).toHaveCount(0);
        await expect(page.locator('#voucher-message')).toHaveText('Voucher pausado.');
        // O shell transforma a mensagem em toast; o texto também precisa chegar ao toast visível.
        await expect(page.locator('#backoffice-toast-container .fs-toast-body')).toContainText('Voucher pausado.');
        await expect(rows.first().locator('.backoffice-status[data-tone="warning"]')).toHaveText('Suspensa');
        // A linha foi redesenhada: o foco vai para a ação oposta, Reativar, da mesma linha.
        await expect(rowMenuTrigger(page.getByRole('button', { name: 'Reativar voucher Campanha Alpha de lote', exact: true, includeHidden: true }))).toBeFocused();
        expect(state.patches).toHaveLength(1);
        expect(errors).toEqual([]);
    });
}

test('Vouchers: falha de carregamento oferece "Tentar novamente" pelo teclado', async ({ page }) => {
    await setup(page, { failures: 1 });
    await page.goto('/backoffice/vouchers');
    const errorState = page.locator('.backoffice-vouchers-page [data-fs-datatable-error]');
    await expect(errorState).toBeVisible();
    await expect(errorState).toHaveAttribute('role', 'alert');
    await expect(errorState).toContainText('Não foi possível carregar os vouchers.');
    await expect(errorState).toContainText('Serviço indisponível.');
    await expect(page.locator('.backoffice-vouchers-page [data-fs-datatable-loading]')).toBeHidden();
    await expect(page.locator('.backoffice-vouchers-page [data-fs-datatable-empty]')).toBeHidden();
    await expect(page.locator('#voucher-list tr')).toHaveCount(0);
    await expect(page.locator('#voucher-table-summary')).toHaveText('Lista indisponível');
    const retry = page.getByRole('button', { name: 'Tentar novamente' });
    await retry.focus();
    await expectAmberRing(retry);
    await page.keyboard.press('Enter');
    await expect(page.locator('#voucher-list tr')).toHaveCount(15);
    await expect(errorState).toBeHidden();
    await expect(page.locator('#voucher-table-summary')).toHaveText('17 vouchers encontrados');
    await expect(page.getByRole('heading', { name: 'Vouchers cadastrados', level: 2 })).toBeFocused();
});

test('Vouchers: lista vazia sem filtro convida a cadastrar; com filtro, a limpar', async ({ page }) => {
    await page.route('**/api/backoffice/auth/me', (route) => route.fulfill({ json: { admin } }));
    await page.route('**/api/backoffice/catalog', (route) => route.fulfill({ json: { products } }));
    await page.route('**/api/backoffice/vouchers?**', (route) => route.fulfill({ json: { data: [], meta: { total: 0, last_page: 1 } } }));
    await page.goto('/backoffice/vouchers');
    const empty = page.locator('.backoffice-vouchers-page [data-fs-datatable-empty]');
    await expect(empty).toBeVisible();
    await expect(empty).toContainText('Nenhum voucher cadastrado.');
    await expect(page.locator('#voucher-table-summary')).toHaveText('0 vouchers encontrados');
    await page.locator('#voucher-search').fill('inexistente');
    await page.locator('#voucher-search').press('Enter');
    await expect(empty).toContainText('Nenhum voucher encontrado com os filtros informados.');
    await expect(page.locator('#voucher-filter-clear')).toBeVisible();
});
