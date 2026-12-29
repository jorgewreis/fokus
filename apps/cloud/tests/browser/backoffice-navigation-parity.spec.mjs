import { test, expect } from '@playwright/test';
import { areas, navigateByMenu } from './support/backoffice-navigation.mjs';

// REI-792 etapa 4a: paridade entre o que o perfil pode abrir e o que o menu
// mostra. Tudo o que o perfil pode abrir é alcançável pelas áreas do
// menu; o resto não é desenhado e o router mostra "sem acesso".
const commercialPermissions = [
    'platform.access', 'platform.dashboard.view', 'platform.catalog.manage', 'platform.companies.view',
    'platform.subscriptions.manage', 'platform.vouchers.manage', 'platform.audit.view_commercial',
    'platform.payments.view', 'platform.reconciliation.view', 'platform.refunds.request',
    'platform.product_interests.manage', 'platform.users.view',
];
const allPages = ['platform-dashboard-final', 'companies', 'users', 'product-interests', 'law-suggestions', 'law-beta', 'billing-queue', 'subscriptions', 'pagamentos', 'refunds', 'reconciliation', 'vouchers', 'catalog-matrix', 'catalog-publications', 'products', 'modules', 'subscription-plans', 'team-support', 'team-admins', 'team-roles', 'team-sessions', 'health', 'health-trail', 'health-events', 'health-notices'];
const profiles = [
    {
        name: 'superadministrador',
        admin: { id: 'PAD_SUPER', name: 'Super Teste', role: 'superadministrador', permissions: [...commercialPermissions, 'platform.audit.view_all', 'platform.security.manage', 'platform.catalog.publish', 'platform.commercial.override', 'platform.reconciliation.manage', 'platform.refunds.manage', 'platform.companies.manage', 'platform.law_support', 'platform.notices.manage', 'platform.suggestions.manage'] },
        modules: ['Hoje', 'Clientes', 'Cobrança', 'Catálogo', 'Equipe e acessos', 'Auditoria e saúde'],
        visible: allPages,
    },
    {
        name: 'administrador_comercial',
        admin: { id: 'PAD_COMERCIAL', name: 'Comercial Teste', role: 'administrador_comercial', permissions: commercialPermissions },
        modules: ['Hoje', 'Clientes', 'Cobrança', 'Catálogo', 'Auditoria e saúde'],
        visible: ['platform-dashboard-final', 'companies', 'users', 'product-interests', 'billing-queue', 'subscriptions', 'pagamentos', 'refunds', 'reconciliation', 'vouchers', 'catalog-matrix', 'catalog-publications', 'modules', 'subscription-plans', 'health-trail'],
    },
    {
        name: 'somente platform.access',
        admin: { id: 'PAD_MINIMO', name: 'Mínimo Teste', role: 'administrador_comercial', permissions: ['platform.access'] },
        modules: ['Hoje', 'Clientes'],
        visible: ['platform-dashboard-final', 'companies'],
    },
];

for (const profile of profiles) {
    test(`menu e router concordam para ${profile.name}`, async ({ page }) => {
        test.setTimeout(90_000);
        await page.setViewportSize({ width: 1440, height: 900 });
        await page.route('**/api/backoffice/auth/me', (route) => route.fulfill({ json: { admin: profile.admin } }));
        await page.goto('/backoffice/');
        await expect(page.locator('#page-content')).toHaveAttribute('data-backoffice-page', 'platform-dashboard-final');

        const menu = areas(page);
        await expect(menu.locator('[data-area]')).toHaveText(profile.modules);

        // Tudo o que o menu mostra, área a área; área de página única é o próprio link.
        const reachable = [];
        for (const module of profile.modules) {
            const area = menu.locator('[data-area]').filter({ hasText: module });
            await area.click();
            await expect(area).toHaveAttribute('aria-current', /^(true|page)$/);
            const home = await area.getAttribute('data-page-link');
            await expect(page.locator('#page-content')).toHaveAttribute('data-backoffice-page', home);
            const ids = await menu.locator('[data-sidebar-item]').evaluateAll((links) => links.map((link) => link.dataset.sidebarItem));
            reachable.push(...(ids.length ? ids : [home]));
        }
        expect(reachable).toEqual(profile.visible);

        // Cada página visível abre pelo menu e fica marcada como atual.
        for (const pageId of profile.visible) {
            await navigateByMenu(page, pageId);
            await expect(menu.locator('[aria-current="page"]')).toHaveAttribute('data-page-link', pageId);
            await expect(page.locator('[data-backoffice-route-state]')).toHaveCount(0);
        }

        // Cada página negada: sem item no menu e com estado "sem acesso" pelo endereço direto.
        const routes = await page.evaluate(() => Object.fromEntries(Object.values(window.BackofficePageRegistry).map((entry) => [entry.id, entry.route])));
        for (const pageId of allPages.filter((id) => !profile.visible.includes(id))) {
            await page.goto(`/backoffice/${routes[pageId]}`);
            await expect(page.locator('[data-backoffice-route-state="denied"]')).toBeVisible();
            await expect(page.locator('#page-content')).not.toHaveAttribute('data-backoffice-page', pageId);
            await expect(page.locator(`[data-page-link="${pageId}"], [href="/backoffice/${routes[pageId]}"]`)).toHaveCount(0);
            await expect(page.locator('#sidebar [aria-current]')).toHaveCount(0);
            // Pela API do router (atalho, link antigo), o resultado é o mesmo.
            await page.evaluate((id) => window.__backofficeRouter.navigate(id), pageId);
            await expect(page.locator('[data-backoffice-route-state="denied"]')).toBeVisible();
        }

        // No celular, o menu do cabeçalho lista exatamente as mesmas páginas.
        await page.setViewportSize({ width: 375, height: 812 });
        await page.goto('/backoffice/empresas');
        await expect(page.locator('#page-content')).toHaveAttribute('data-backoffice-page', 'companies');
        await page.getByRole('button', { name: 'Abrir menu de navegação' }).click();
        const dialog = page.getByRole('dialog', { name: 'Navegação' });
        await expect(dialog).toBeVisible();
        await expect(dialog.locator('[data-mobile-area]')).toHaveCount(profile.modules.length);
        const mobileIds = await dialog.locator('[data-page-link]').evaluateAll((links) => links.map((link) => link.dataset.pageLink));
        expect(mobileIds).toEqual(profile.visible);
    });
}
