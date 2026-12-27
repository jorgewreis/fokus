import { test, expect } from '@playwright/test';
import { openFilters } from './support/list-filters.mjs';

/*
 * Telas de lista reorganizadas (REI-941): a busca fica à vista, os demais filtros abrem no botão
 * "Filtros", as abas da área ocupam uma linha no celular e os formulários cabem no drawer.
 */
const permissions = ['platform.access', 'platform.companies.view', 'platform.companies.manage', 'platform.subscriptions.view', 'platform.subscriptions.manage', 'platform.payments.view', 'platform.reconciliation.view', 'platform.refunds.request', 'platform.vouchers.manage', 'platform.catalog.manage', 'platform.catalog.publish', 'platform.audit.view_all', 'platform.audit.view_commercial'];
const empty = { data: [], meta: { total: 0, current_page: 1, last_page: 1, per_page: 15 } };

test.beforeEach(async ({ page }) => {
    await page.route('**/api/backoffice/auth/me', (route) => route.fulfill({ json: { admin: { id: 'PAD_TEST', name: 'Admin Teste', role: 'superadministrador', permissions } } }));
    await page.route(/\/api\/backoffice\/(payments|vouchers|audit)(\?.*)?$/, (route) => route.fulfill({ json: empty }));
});

test('os filtros começam recolhidos, abrem no botão e a contagem acompanha o que foi aplicado', async ({ page }) => {
    await page.goto('/backoffice/pagamentos');
    const form = page.locator('#billing-payments-filter-form');
    const toggle = form.locator('.backoffice-filters-toggle');
    await expect(form.locator('#billing-payments-query')).toBeVisible();
    await expect(form.locator('#billing-payments-status')).toBeHidden();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(toggle).toHaveAccessibleName('Filtros');

    await toggle.press('Enter');
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await form.locator('#billing-payments-status').selectOption('aprovado');
    await form.locator('#billing-payments-from').fill('2026-12-01');
    await form.getByRole('button', { name: 'Aplicar', exact: true }).click();
    await expect(toggle).toHaveAccessibleName('Filtros, 2 aplicados');
    await expect(page).toHaveURL(/status=aprovado&date_from=2026-12-01/);

    // Pelo link, a lista volta filtrada, com os campos recolhidos e a contagem à vista.
    await page.reload();
    await expect(toggle).toHaveAccessibleName('Filtros, 2 aplicados');
    await expect(form.locator('#billing-payments-status')).toBeHidden();
    await form.getByRole('button', { name: 'Limpar filtros' }).click();
    await expect(toggle).toHaveAccessibleName('Filtros');
});

test('a busca é enviada com Enter com os filtros recolhidos', async ({ page }) => {
    await page.goto('/backoffice/pagamentos');
    await page.locator('#billing-payments-query').fill('exemplo');
    const sent = page.waitForRequest((request) => new URL(request.url()).searchParams.get('q') === 'exemplo');
    await page.locator('#billing-payments-query').press('Enter');
    await sent;
    await expect(page.locator('#billing-payments-filter-form .backoffice-filters-toggle')).toHaveAttribute('aria-expanded', 'false');
});

test('a trilha de auditoria usa a mesma barra e mantém os filtros abertos ao aplicar', async ({ page }) => {
    await page.goto('/backoffice/auditoria');
    const form = page.getByRole('search', { name: 'Filtrar a trilha' });
    const toggle = form.locator('.backoffice-filters-toggle');
    await expect(form.getByLabel('Até')).toBeHidden();
    await openFilters(form);
    await form.getByLabel('Até').fill('2026-12-24');
    await form.getByRole('button', { name: 'Aplicar', exact: true }).click();
    await expect(toggle).toHaveAccessibleName('Filtros, 1 aplicado');
    await expect(form.getByLabel('Até')).toBeVisible();
});

// Vouchers recebe as abas do roteador; a trilha, em React, do cabeçalho compartilhado.
for (const route of ['vouchers', 'auditoria']) {
    test(`no celular, as abas da área ficam em uma linha com a página aberta à vista: ${route}`, async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await page.goto(`/backoffice/${route}`);
        const nav = page.locator('.backoffice-area-nav');
        await expect(nav).toBeVisible();
        const box = await nav.evaluate((element) => {
            const edge = element.getBoundingClientRect();
            const current = element.querySelector('.is-active').getBoundingClientRect();
            return { rows: new Set([...element.children].map((link) => Math.round(link.getBoundingClientRect().top))).size, visible: current.left >= edge.left && current.right <= edge.right + 1, page: document.documentElement.scrollWidth <= innerWidth };
        });
        expect(box).toEqual({ rows: 1, visible: true, page: true });
    });
}

test('os campos dos formulários laterais cabem no cartão no celular', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 780 });
    for (const [route, button, drawer] of [['empresas', '#company-create', '#company-drawer'], ['assinaturas', '#subscription-create-open', '#subscription-create-drawer'], ['modulos', '#module-new', '#module-drawer'], ['planos', '#plan-new', '#plan-drawer']]) {
        await page.goto(`/backoffice/${route}`);
        await page.locator(button).click();
        await expect(page.locator(drawer)).toBeVisible();
        const outside = await page.locator(drawer).evaluate((element) => [...element.querySelectorAll('.fs-card-panel :is(input, select, textarea)')].filter((field) => {
            const { width, right } = field.getBoundingClientRect();
            return width > 1 && right > field.closest('.fs-card-panel').getBoundingClientRect().right;
        }).map((field) => field.id));
        expect(outside, route).toEqual([]);
    }
});
