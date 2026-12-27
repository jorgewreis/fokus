import { test, expect } from '@playwright/test';
import { showAreaTabs } from './support/backoffice-navigation.mjs';
import { closeFilters, openFilters } from './support/list-filters.mjs';

// Pagamentos no padrão "Página de lista" (REI-792 etapa 4b): a jornada inteira
// funciona só com teclado. Filtros na ordem do Tab, Aplicar e Limpar filtros,
// tabela, detalhe no drawer, troca de página pelas abas da área, decisão da conciliação no
// fs-modal com motivo (diálogo com campo) e, ao fechar cada camada, o foco volta a
// quem a abriu.

const permissions = ['platform.payments.view', 'platform.reconciliation.view', 'platform.reconciliation.manage', 'platform.refunds.request', 'platform.refunds.manage'];
const payments = Array.from({ length: 17 }, (_, index) => ({
    id: `PAG_KEY_${String(index + 1).padStart(2, '0')}`,
    company_name: index === 0 ? 'Empresa Alpha Financeira' : `Empresa Financeira ${String(index + 1).padStart(2, '0')}`,
    subscription_id: `ASS_KEY_${index + 1}`, provider_subscription_id: `preapproval-${index + 1}`,
    provider: 'mercado_pago', provider_payment_id: `mp-payment-${index + 1}`,
    status: 'aprovado', amount: 64.7, currency: 'BRL', paid_at: '2026-09-20T10:00:00.000Z',
    billing_period_starts_at: '2026-09-20T00:00:00.000Z', billing_period_ends_at: '2026-10-20T00:00:00.000Z',
    created_at: '2026-09-20T10:00:00.000Z',
}));
const alert = {
    id: 'RCA_KEY_01', company_id: 'COM_KEY_01', company_name: 'Empresa Alpha Financeira',
    payment_id: payments[0].id, subscription_id: payments[0].subscription_id, type: 'payment_status',
    internal_status: 'recusado', mercado_pago_status: 'approved', impact: 'alto', status: 'aberta',
    opened_at: '2026-09-20T10:00:00.000Z', reviewed_at: null, correction_reason: null,
};
const page15 = (items, url) => {
    const pageNumber = Number(url.searchParams.get('page') || 1);
    const perPage = Number(url.searchParams.get('per_page') || 15);
    const start = (pageNumber - 1) * perPage;
    return { data: items.slice(start, start + perPage), meta: { total: items.length, current_page: pageNumber, per_page: perPage, last_page: Math.max(1, Math.ceil(items.length / perPage)) } };
};

const grantBillingPermissions = (page) => page.route('**/api/backoffice/auth/me', async (route) => {
    const response = await route.fetch();
    const payload = await response.json();
    await route.fulfill({ response, json: { ...payload, admin: { ...payload.admin, permissions: [...new Set([...(payload.admin?.permissions || []), ...permissions])] } } });
});
const routePayments = (page, { failures = 0 } = {}) => {
    let remaining = failures;
    return page.route('**/api/backoffice/payments?**', (route) => {
        if (remaining > 0) {
            remaining -= 1;
            return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ message: 'Serviço indisponível.' }) });
        }
        const url = new URL(route.request().url());
        const q = (url.searchParams.get('q') || '').toLocaleLowerCase('pt-BR');
        const filtered = payments.filter((item) => !q || `${item.company_name} ${item.id}`.toLocaleLowerCase('pt-BR').includes(q));
        return route.fulfill({ contentType: 'application/json', json: page15(filtered, url) });
    });
};

const focusedKey = (page) => page.evaluate(() => document.activeElement?.id || document.activeElement?.dataset?.billingDetail || document.activeElement?.tagName);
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
    test(`Pagamentos: jornada completa só com teclado (${name})`, async ({ page }) => {
        const errors = [];
        page.on('pageerror', (error) => errors.push(error.message));
        let reconciliationStatus = 'aberta';
        let patches = 0;
        await page.setViewportSize(viewport);
        await grantBillingPermissions(page);
        await routePayments(page);
        await page.route('**/api/backoffice/payments/PAG_KEY_01', (route) => route.fulfill({ contentType: 'application/json', json: payments[0] }));
        await page.route('**/api/backoffice/reconciliation?**', (route) => route.fulfill({ contentType: 'application/json', json: { data: [{ ...alert, status: reconciliationStatus }], meta: { total: 1, current_page: 1, per_page: 15, last_page: 1 } } }));
        await page.route('**/api/backoffice/reconciliation/RCA_KEY_01', (route) => {
            if (route.request().method() === 'PATCH') {
                patches += 1;
                expect(route.request().postDataJSON()).toEqual({ action: 'revisar', reason: 'Revisão pedida por teclado.' });
                reconciliationStatus = 'em_revisao';
            }
            return route.fulfill({ contentType: 'application/json', json: { ...alert, status: reconciliationStatus } });
        });

        await page.goto('/backoffice/pagamentos');
        await expect(page.locator('#page-content')).toHaveAttribute('data-backoffice-page', 'pagamentos');
        await expect(page.locator('#billing-payments-list tr')).toHaveCount(15);
        await expect(page.locator('#billing-payments-list tr').first().locator('th[scope="row"]')).toHaveText(/Empresa Alpha Financeira/);
        await expect(page.locator('#billing-payments-filter-form')).toHaveAttribute('role', 'search');
        await expect(page.locator('#billing-payments-filter-clear')).toBeHidden();

        // Filtros: depois das abas da área (links), busca, status, as duas datas e Aplicar.
        const activeTab = page.locator('.backoffice-list-tabs [aria-current="page"]');
        await showAreaTabs(page);
        await openFilters(page);
        await activeTab.focus();
        await expectAmberRing(activeTab);
        const order = [];
        for (let step = 0; step < 20 && order.at(-1) !== 'billing-payments-filter-submit'; step += 1) {
            await page.keyboard.press('Tab');
            const key = await focusedKey(page);
            // Os segmentos de dia, mês e ano do campo de data são paradas do mesmo campo.
            if (order.at(-1) !== key) order.push(key);
        }
        expect(order).toEqual(['A', 'billing-payments-query', 'billing-payments-filters-toggle', 'billing-payments-status', 'billing-payments-from', 'billing-payments-to', 'billing-payments-filter-submit']);
        await expectAmberRing(page.locator('#billing-payments-filter-submit'));
        await closeFilters(page);

        await tabUntil(page, page.locator('#billing-payments-query'), { key: 'Shift+Tab', limit: 10 });
        await page.keyboard.type('Empresa Alpha');
        await page.keyboard.press('Enter');
        await expect(page.locator('#billing-payments-list tr')).toHaveCount(1);
        await expect(page.locator('#billing-payments-summary')).toHaveText('1 registros');

        // Limpar filtros aparece depois de Aplicar e devolve a lista completa, com o foco na busca.
        const clear = page.locator('#billing-payments-filter-clear');
        await expect(clear).toBeVisible();
        await tabUntil(page, clear, { limit: 12 });
        await expectAmberRing(clear);
        await page.keyboard.press('Enter');
        await expect(page.locator('#billing-payments-query')).toBeFocused();
        await expect(page.locator('#billing-payments-query')).toHaveValue('');
        await expect(page.locator('#billing-payments-list tr')).toHaveCount(15);
        await expect(clear).toBeHidden();

        // Tabela: o botão da primeira linha vem logo depois da barra de filtros.
        const paymentRow = page.getByRole('button', { name: 'Ver detalhes do pagamento de Empresa Alpha Financeira' });
        const steps = await tabUntil(page, paymentRow, { limit: 14 });
        expect(steps).toBeLessThanOrEqual(11);
        await expectAmberRing(paymentRow);

        // Detalhe: Enter abre o drawer e o foco entra nele; Esc fecha e devolve o foco à linha.
        await page.keyboard.press('Enter');
        await expect(page.locator('#billing-drawer')).toBeVisible();
        await expect(page.locator('#billing-detail-sections')).toContainText('mp-payment-1');
        await expect.poll(() => focusIsInside(page, '#billing-drawer')).toBe(true);
        await page.keyboard.press('Escape');
        await expect(page.locator('#billing-drawer')).toBeHidden();
        await expect(paymentRow).toBeFocused();

        // Abas da área: Shift+Tab até Conciliação e Enter abre a página, com o foco na aba dela.
        const reconciliationTab = page.locator('.backoffice-list-tabs').getByRole('link', { name: 'Conciliação' });
        await tabUntil(page, reconciliationTab, { key: 'Shift+Tab', limit: 30 });
        await page.keyboard.press('Enter');
        await expect(page.locator('#page-content')).toHaveAttribute('data-backoffice-page', 'reconciliation');
        await expect(reconciliationTab).toBeFocused();
        await expect(reconciliationTab).toHaveAttribute('aria-current', 'page');
        await expectAmberRing(reconciliationTab);
        await expect(page.locator('#billing-reconciliation-panel')).toBeVisible();
        await expect(page.locator('#billing-reconciliation-list tr')).toHaveCount(1);
        // Status por tom: o texto diz o status; o tom vem de data-tone.
        await expect(page.locator('#billing-reconciliation-list .backoffice-status[data-tone="danger"]')).toHaveText(['Recusado', 'Alto']);
        await expect(page.locator('#billing-reconciliation-list .backoffice-status[data-tone="success"]')).toHaveText('Aprovado');

        // Linha da divergência: Tab até o botão e Enter abre a análise.
        const alertRow = page.getByRole('button', { name: 'Analisar divergência de Empresa Alpha Financeira' });
        await tabUntil(page, alertRow, { limit: 20 });
        await page.keyboard.press('Enter');
        await expect(page.locator('#billing-detail-sections')).toContainText('Empresa Alpha Financeira');
        await expect.poll(() => focusIsInside(page, '#billing-drawer')).toBe(true);

        // Decisão com motivo: fs-modal com campo; foco no motivo, Esc volta ao drawer sem decidir.
        const review = page.locator('#billing-detail-sections').getByRole('button', { name: 'Marcar em revisão' });
        await tabUntil(page, review, { limit: 20 });
        await page.keyboard.press('Enter');
        const modal = page.locator('#billing-action-modal');
        await expect(modal).toHaveClass(/is-open/);
        await expect(page.locator('#billing-action-reason')).toBeFocused();
        await page.keyboard.press('Escape');
        await expect(modal).not.toHaveClass(/is-open/);
        await expect(page.locator('#billing-drawer')).toBeVisible();
        await expect(review).toBeVisible();
        await expect.poll(() => focusIsInside(page, '#billing-drawer')).toBe(true);
        expect(patches).toBe(0);

        // De novo: motivo pelo teclado e Tab até Confirmar.
        await tabUntil(page, review, { limit: 20 });
        await page.keyboard.press('Enter');
        await expect(page.locator('#billing-action-reason')).toBeFocused();
        await page.keyboard.type('Revisão pedida por teclado.');
        await tabUntil(page, modal.getByRole('button', { name: 'Confirmar', exact: true }), { limit: 6 });
        await page.keyboard.press('Enter');
        await expect.poll(() => patches).toBe(1);
        await expect(page.locator('#billing-message')).toContainText('Ação financeira concluída e registrada.');
        // O shell transforma a mensagem em toast; o texto também precisa chegar ao toast visível.
        await expect(page.locator('#backoffice-toast-container .fs-toast-body')).toContainText('Ação financeira concluída e registrada.');
        await expect(page.locator('#billing-detail-sections')).toContainText('Em revisão');

        // Esc fecha o drawer e o foco volta ao botão novo da mesma linha.
        await expect.poll(() => focusIsInside(page, '#billing-drawer')).toBe(true);
        await page.keyboard.press('Escape');
        await expect(page.locator('#billing-drawer')).toBeHidden();
        await expect(alertRow).toBeFocused();
        expect(errors).toEqual([]);
    });
}

test('Pagamentos: falha de carregamento oferece "Tentar novamente" pelo teclado', async ({ page }) => {
    await grantBillingPermissions(page);
    await routePayments(page, { failures: 1 });
    await page.goto('/backoffice/pagamentos');
    const errorState = page.locator('#billing-payments-table [data-fs-datatable-error]');
    await expect(errorState).toBeVisible();
    await expect(errorState).toHaveAttribute('role', 'alert');
    await expect(errorState).toContainText('Não foi possível carregar os pagamentos.');
    await expect(errorState).toContainText('Serviço indisponível.');
    await expect(page.locator('#billing-payments-table [data-fs-datatable-loading]')).toBeHidden();
    await expect(page.locator('#billing-payments-table [data-fs-datatable-empty]')).toBeHidden();
    await expect(page.locator('#billing-payments-summary')).toHaveText('Lista indisponível');
    const retry = page.getByRole('button', { name: 'Tentar novamente' });
    await retry.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#billing-payments-list tr')).toHaveCount(15);
    await expect(errorState).toBeHidden();
    await expect(page.locator('#billing-payments-summary')).toHaveText('17 registros');
    await expect(page.getByRole('heading', { name: 'Pagamentos', level: 2, exact: true })).toBeFocused();
});
