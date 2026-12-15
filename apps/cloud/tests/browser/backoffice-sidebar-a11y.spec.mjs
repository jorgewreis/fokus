import { test, expect } from '@playwright/test';

// REI-792 etapa 4a: o menu lateral virou trilho de módulos + painel, como no
// Law. Os dois são gerados do registro de páginas (backoffice-router.js).
const superAdmin = {
    id: 'PAD_TEST', name: 'Admin Teste', role: 'superadministrador',
    permissions: ['platform.security.manage', 'platform.catalog.manage', 'platform.catalog.publish', 'platform.users.view', 'platform.subscriptions.manage', 'platform.payments.view', 'platform.vouchers.manage', 'platform.product_interests.manage'],
};
const routeAdmin = (page, admin = superAdmin) => page.route('**/api/backoffice/auth/me', (route) => route.fulfill({ json: { admin } }));
const rail = (page) => page.getByRole('navigation', { name: 'Módulos', exact: true });
const panel = (page) => page.getByRole('navigation', { name: 'Navegação administrativa' });

test('ordem de teclado: pular para o conteúdo, depois o trilho de módulos', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await routeAdmin(page);
    await page.goto('/backoffice/empresas');
    await expect(page.locator('[data-backoffice-page="companies"]').first()).toBeVisible();
    // O primeiro Tab mostra "Pular para o conteúdo" (REI-792); o trilho vem logo depois.
    await page.keyboard.press('Tab');
    await expect(page.locator('.admin-skip-link')).toBeFocused();
    await page.keyboard.press('Tab');
    const home = rail(page).getByRole('link', { name: 'Início' });
    await expect(home).toBeFocused();
    await expect(home).toHaveCSS('outline-style', 'solid');
    await expect(home).toHaveCSS('outline-width', '3px');
    await page.keyboard.press('Tab');
    await expect(rail(page).getByRole('link', { name: 'Cadastros' })).toBeFocused();
});

test('trilho e painel têm marcos nomeados, nomes acessíveis e aria-current', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await routeAdmin(page);
    await page.goto('/backoffice/empresas');
    await expect(page.locator('[data-backoffice-page="companies"]').first()).toBeVisible();
    await expect(page.getByRole('complementary', { name: 'Área de navegação' })).toBeVisible();
    await expect(rail(page)).toBeVisible();
    await expect(panel(page)).toBeVisible();

    const groups = [
        ['Início', ['Dashboard']],
        ['Cadastros', ['Empresas', 'Usuários', 'Interessados']],
        ['Catálogo', ['Visão geral', 'Produtos', 'Módulos', 'Planos']],
        ['Financeiro', ['Assinaturas', 'Pagamentos', 'Vouchers']],
        ['Auditoria', ['Visão geral', 'Atividade recente', 'Controle de acessos']],
    ];
    await expect(rail(page).getByRole('link')).toHaveText(groups.map(([name]) => name));
    // Página aberta: módulo com aria-current="true" e página com aria-current="page".
    await expect(rail(page).locator('[aria-current]')).toHaveCount(1);
    await expect(rail(page).getByRole('link', { name: 'Cadastros' })).toHaveAttribute('aria-current', 'true');
    await expect(panel(page).locator('[aria-current]')).toHaveCount(1);
    await expect(panel(page).getByRole('link', { name: 'Empresas' })).toHaveAttribute('aria-current', 'page');

    for (const [group, pages] of groups) {
        await rail(page).getByRole('link', { name: group }).click();
        await expect(rail(page).getByRole('link', { name: group })).toHaveAttribute('aria-current', 'true');
        await expect(panel(page).locator('.admin-panel__title')).toHaveText(group);
        await expect(panel(page).getByRole('link')).toHaveText(pages);
        // O módulo abre a primeira página dele, marcada como atual no painel.
        await expect(panel(page).getByRole('link', { name: pages[0] })).toHaveAttribute('aria-current', 'page');
        await expect(panel(page).locator('[aria-current="page"]')).toHaveCount(1);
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
    const finance = rail(page).getByRole('link', { name: 'Financeiro' });
    await finance.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#page-content')).toHaveAttribute('data-backoffice-page', 'subscriptions');
    await expect(page).toHaveURL(/\/backoffice\/assinaturas$/);

    const payments = panel(page).getByRole('link', { name: 'Pagamentos' });
    await payments.focus();
    await expect(payments).toHaveCSS('outline-style', 'solid');
    await expect(payments).toHaveCSS('outline-width', '3px');
    // Âmbar do admin (--admin-signal, #ED9B33).
    await expect(payments).toHaveCSS('outline-color', 'rgb(237, 155, 51)');
    await page.keyboard.press('Enter');
    await expect(page.locator('#page-content')).toHaveAttribute('data-backoffice-page', 'pagamentos');
    await expect(panel(page).getByRole('link', { name: 'Pagamentos' })).toHaveAttribute('aria-current', 'page');

    // Depois de Pagamentos vem Vouchers, na ordem do registro.
    await panel(page).getByRole('link', { name: 'Pagamentos' }).focus();
    await page.keyboard.press('Tab');
    await expect(panel(page).getByRole('link', { name: 'Vouchers' })).toBeFocused();
});

test('painel recolhe e expande pelo botão do trilho, sem perder a página', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await routeAdmin(page);
    await page.goto('/backoffice/empresas');
    await expect(page.locator('[data-backoffice-page="companies"]').first()).toBeVisible();
    const toggle = page.locator('[data-backoffice-panel-toggle]');
    const content = page.locator('.container-content');
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(toggle).toHaveAttribute('aria-controls', 'backoffice-panel');
    await expect(toggle).toHaveAccessibleName('Recolher painel de navegação');
    const expandedLeft = await content.evaluate((element) => element.getBoundingClientRect().left);
    expect(expandedLeft).toBe(288);

    await toggle.focus();
    await page.keyboard.press('Enter');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(toggle).toHaveAccessibleName('Expandir painel de navegação');
    await expect(page.locator('#backoffice-panel')).toBeHidden();
    await expect(rail(page)).toBeVisible();
    await expect.poll(() => content.evaluate((element) => element.getBoundingClientRect().left)).toBe(72);

    // A escolha vale para as próximas páginas.
    await rail(page).getByRole('link', { name: 'Financeiro' }).click();
    await expect(page.locator('#page-content')).toHaveAttribute('data-backoffice-page', 'subscriptions');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');

    await toggle.focus();
    await page.keyboard.press('Space');
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(panel(page).getByRole('link', { name: 'Assinaturas' })).toHaveAttribute('aria-current', 'page');
});

test('em notebook o painel começa recolhido e o conteúdo ocupa a largura', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 768 });
    await routeAdmin(page);
    await page.goto('/backoffice/assinaturas');
    await expect(page.locator('[data-backoffice-page="subscriptions"]').first()).toBeVisible();
    await expect(page.locator('[data-backoffice-panel-toggle]')).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('#backoffice-panel')).toBeHidden();
    await expect(rail(page).getByRole('link', { name: 'Financeiro' })).toHaveAttribute('aria-current', 'true');
    const box = await page.locator('.container-content').boundingBox();
    expect(box.x).toBe(72);
    expect(Math.round(box.x + box.width)).toBe(1024);
});

test('com movimento reduzido o menu não anima', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 1440, height: 900 });
    await routeAdmin(page);
    await page.goto('/backoffice/empresas');
    await expect(page.locator('[data-backoffice-page="companies"]').first()).toBeVisible();
    for (const selector of ['.admin-rail__module', '.admin-panel__link', '.container-content']) {
        const durations = await page.locator(selector).first().evaluate((element) => getComputedStyle(element).transitionDuration);
        // O reset global de movimento reduzido usa 0.01ms; nada perceptível pode sobrar.
        expect(durations.split(',').every((duration) => Number.parseFloat(duration) * (duration.trim().endsWith('ms') ? 1 : 1000) <= 0.01), `${selector}: ${durations}`).toBe(true);
    }
});
