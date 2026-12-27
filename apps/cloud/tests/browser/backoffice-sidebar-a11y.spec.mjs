import { test, expect } from '@playwright/test';
import { areas } from './support/backoffice-navigation.mjs';

// O menu lateral tem seis áreas por tarefa; a área aberta mostra as páginas dela.
// Tudo sai do registro de páginas (backoffice-router.js).
const superAdmin = {
    id: 'PAD_TEST', name: 'Admin Teste', role: 'superadministrador',
    permissions: ['platform.security.manage', 'platform.catalog.manage', 'platform.catalog.publish', 'platform.users.view', 'platform.subscriptions.manage', 'platform.payments.view', 'platform.refunds.request', 'platform.reconciliation.view', 'platform.vouchers.manage', 'platform.product_interests.manage', 'platform.audit.view_all', 'platform.audit.view_commercial'],
};
const routeAdmin = (page, admin = superAdmin) => page.route('**/api/backoffice/auth/me', (route) => route.fulfill({ json: { admin } }));

test('ordem de teclado: pular para o conteúdo, depois as áreas', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await routeAdmin(page);
    await page.goto('/backoffice/empresas');
    await expect(page.locator('[data-backoffice-page="companies"]').first()).toBeVisible();
    // O primeiro Tab mostra "Pular para o conteúdo" (REI-792); a conta da pessoa e as áreas vêm depois.
    await page.keyboard.press('Tab');
    await expect(page.locator('.admin-skip-link')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.locator('#sidebar .admin-user-details')).toBeFocused();
    await page.keyboard.press('Tab');
    const home = areas(page).getByRole('link', { name: 'Hoje' });
    await expect(home).toBeFocused();
    await expect(home).toHaveCSS('outline-style', 'solid');
    await expect(home).toHaveCSS('outline-width', '3px');
    await page.keyboard.press('Tab');
    await expect(areas(page).getByRole('link', { name: 'Clientes' })).toBeFocused();
});

test('menu tem marco nomeado, nomes acessíveis e aria-current', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await routeAdmin(page);
    await page.goto('/backoffice/empresas');
    await expect(page.locator('[data-backoffice-page="companies"]').first()).toBeVisible();
    await expect(page.getByRole('complementary', { name: 'Área de navegação' })).toBeVisible();
    const menu = areas(page);
    const groups = [
        ['Hoje', []],
        ['Clientes', ['Empresas', 'Usuários', 'Interessados']],
        ['Cobrança', ['Fila de trabalho', 'Assinaturas', 'Pagamentos', 'Reembolsos', 'Conciliação', 'Vouchers']],
        ['Catálogo', ['Módulos por plano', 'Publicações', 'Produtos', 'Módulos', 'Planos']],
        ['Equipe e acessos', ['Administradores', 'Papéis', 'Sessões']],
        ['Auditoria e saúde', ['Saúde', 'Trilha de auditoria', 'Eventos do sistema']],
    ];
    await expect(menu.locator('[data-area]')).toHaveText(groups.map(([name]) => name));
    for (const [name, pages] of groups) {
        const area = menu.locator('[data-area]').filter({ hasText: name });
        await area.click();
        // Área com páginas: aria-current="true" nela e "page" na primeira página. Página única: "page" na área.
        await expect(area).toHaveAttribute('aria-current', pages.length ? 'true' : 'page');
        await expect(menu.locator('[data-sidebar-item]')).toHaveText(pages);
        await expect(menu.locator('[aria-current="page"]')).toHaveText(pages[0] ?? name);
        await expect(menu.locator('[aria-current]')).toHaveCount(pages.length ? 2 : 1);
    }
    // Ícones do menu são decorativos: todos com alt vazio.
    const iconAlts = await page.locator('#sidebar img').evaluateAll((images) => images.map((image) => image.getAttribute('alt')));
    expect(iconAlts.length).toBeGreaterThan(0);
    expect(iconAlts.every((alt) => alt === '')).toBe(true);
});

test('menu é operável por teclado com foco visível âmbar', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await routeAdmin(page);
    await page.goto('/backoffice/empresas');
    await expect(page.locator('[data-backoffice-page="companies"]').first()).toBeVisible();
    const finance = areas(page).getByRole('link', { name: 'Cobrança' });
    await finance.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#page-content')).toHaveAttribute('data-backoffice-page', 'billing-queue');
    await expect(page).toHaveURL(/\/backoffice\/cobranca$/);

    const payments = areas(page).getByRole('link', { name: 'Pagamentos' });
    await payments.focus();
    await expect(payments).toHaveCSS('outline-style', 'solid');
    await expect(payments).toHaveCSS('outline-width', '3px');
    // Âmbar do admin (--admin-signal, #ED9B33).
    await expect(payments).toHaveCSS('outline-color', 'rgb(237, 155, 51)');
    await page.keyboard.press('Enter');
    await expect(page.locator('#page-content')).toHaveAttribute('data-backoffice-page', 'pagamentos');
    await expect(areas(page).getByRole('link', { name: 'Pagamentos' })).toHaveAttribute('aria-current', 'page');

    // Depois de Pagamentos vem Reembolsos, na ordem do registro.
    await areas(page).getByRole('link', { name: 'Pagamentos' }).focus();
    await page.keyboard.press('Tab');
    await expect(areas(page).getByRole('link', { name: 'Reembolsos' })).toBeFocused();
});

test('menu recolhe para os ícones e expande, sem perder a página', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await routeAdmin(page);
    await page.goto('/backoffice/empresas');
    await expect(page.locator('[data-backoffice-page="companies"]').first()).toBeVisible();
    const toggle = page.locator('[data-backoffice-panel-toggle]');
    const content = page.locator('.container-content');
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(toggle).toHaveAttribute('aria-controls', 'backoffice-areas');
    await expect(toggle).toHaveAccessibleName('Recolher menu');
    const expandedLeft = await content.evaluate((element) => element.getBoundingClientRect().left);
    expect(expandedLeft).toBe(292);

    await toggle.focus();
    await page.keyboard.press('Enter');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(toggle).toHaveAccessibleName('Expandir menu');
    // Recolhido, sobram os ícones: o nome segue acessível e aparece ao passar o ponteiro.
    await expect(areas(page).locator('[data-sidebar-item]')).toHaveCount(3);
    await expect(areas(page).locator('[data-sidebar-item]').first()).toBeHidden();
    await expect(areas(page).getByRole('link', { name: 'Clientes' })).toBeVisible();
    await expect(areas(page).getByRole('link', { name: 'Clientes' })).toHaveAttribute('title', 'Clientes');
    await expect.poll(() => content.evaluate((element) => element.getBoundingClientRect().left)).toBe(88);

    // A escolha vale para as próximas páginas.
    await areas(page).getByRole('link', { name: 'Cobrança' }).click();
    await expect(page.locator('#page-content')).toHaveAttribute('data-backoffice-page', 'billing-queue');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');

    await toggle.focus();
    await page.keyboard.press('Space');
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(areas(page).getByRole('link', { name: 'Fila de trabalho' })).toHaveAttribute('aria-current', 'page');
});

test('em notebook o menu começa recolhido e o conteúdo ocupa a largura', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 768 });
    await routeAdmin(page);
    await page.goto('/backoffice/assinaturas');
    await expect(page.locator('[data-backoffice-page="subscriptions"]').first()).toBeVisible();
    await expect(page.locator('[data-backoffice-panel-toggle]')).toHaveAttribute('aria-expanded', 'false');
    await expect(areas(page).locator('[data-sidebar-item]').first()).toBeHidden();
    await expect(areas(page).getByRole('link', { name: 'Cobrança' })).toHaveAttribute('aria-current', 'true');
    const box = await page.locator('.container-content').boundingBox();
    expect(box.x).toBe(88);
    expect(Math.round(box.x + box.width)).toBe(1024);
    // Aberto, o menu já mostra as páginas da área: as abas do alto da página não as repetem (REI-941).
    const areaTabs = page.locator('.backoffice-area-nav');
    const menuToggle = page.locator('[data-backoffice-panel-toggle]');
    if (await menuToggle.getAttribute('aria-expanded') === 'true') await menuToggle.click();
    await expect(areaTabs).toBeVisible();
    await menuToggle.click();
    await expect(areaTabs).toBeHidden();
});

test('com movimento reduzido o menu não anima', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 1440, height: 900 });
    await routeAdmin(page);
    await page.goto('/backoffice/empresas');
    await expect(page.locator('[data-backoffice-page="companies"]').first()).toBeVisible();
    for (const selector of ['.admin-area__link', '.admin-area__page', '.container-content']) {
        const durations = await page.locator(selector).first().evaluate((element) => getComputedStyle(element).transitionDuration);
        // O reset global de movimento reduzido usa 0.01ms; nada perceptível pode sobrar.
        expect(durations.split(',').every((duration) => Number.parseFloat(duration) * (duration.trim().endsWith('ms') ? 1 : 1000) <= 0.01), `${selector}: ${durations}`).toBe(true);
    }
});
