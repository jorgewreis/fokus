import { test, expect } from '@playwright/test';

test('sidebar recolhida após saída do ponteiro mantém ordem inicial de teclado', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.clock.install();
    await page.mouse.move(900, 800);
    await page.route('**/api/backoffice/auth/me', (route) => route.fulfill({ json: { admin: {
        id: 'PAD_TEST', name: 'Admin Teste', role: 'superadministrador',
        permissions: ['platform.security.manage', 'platform.catalog.manage', 'platform.catalog.publish', 'platform.users.view', 'platform.subscriptions.manage', 'platform.payments.view'],
    } } }));
    await page.goto('/backoffice/empresas');
    await expect(page.locator('[data-backoffice-page="companies"]').first()).toBeVisible();
    // Chromium on Linux can reset the pointer during navigation and send a
    // trusted mouseover to the sidebar; move it away after navigation too.
    await page.mouse.move(901, 800);
    await expect(page.locator('#sidebar')).not.toHaveCSS('display', 'none');
    // A lateral recolhe 400 ms depois que o ponteiro sai (REI-793); avança o
    // atraso e a transição pelo handler real de mouseleave.
    await page.clock.fastForward(500);
    await page.clock.fastForward(600);
    await expect(page.locator('#sidebar')).toHaveClass(/single/);
    await expect(page.locator('#sidebar')).not.toHaveClass(/expanded/);
    expect(await page.locator('#sidebar').evaluate((element) => element.matches(':hover'))).toBe(false);
    // O primeiro Tab mostra "Pular para o conteúdo" (REI-792); a lateral vem logo depois.
    await page.keyboard.press('Tab');
    await expect(page.locator('.admin-skip-link')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.locator('#sidebar [data-sidebar-item="platform-dashboard-final"]')).toBeFocused();
    await expect(page.locator('#sidebar [data-sidebar-item="platform-dashboard-final"]')).toHaveCSS('outline-width', '3px');
    await page.keyboard.press('Tab');
    await expect(page.locator('#sidebar [data-sidebar-item="companies"]')).toBeFocused();
});

test('sidebar expande no hover e recolhe após saída do ponteiro', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.clock.install();
    await page.mouse.move(900, 800);
    await page.goto('/backoffice/empresas');
    await expect(page.locator('[data-backoffice-page="companies"]').first()).toBeVisible();
    await page.mouse.move(900, 800);
    await page.locator('#sidebar [data-sidebar-item="companies"]').hover();
    await expect(page.locator('#sidebar')).toHaveClass(/expanded/);
    await page.mouse.move(900, 800);
    await page.clock.fastForward(500);
    await page.clock.fastForward(600);
    await expect(page.locator('#sidebar')).toHaveClass(/single/);
    await expect(page.locator('#sidebar')).not.toHaveClass(/expanded/);
});

test('sidebar mantém nomes e foco visível ao navegar por teclado', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    // The sidebar expands on hover; keep the initial pointer outside it so the
    // collapsed state is exercised consistently in Chromium and Edge.
    await page.mouse.move(900, 800);
    await page.route('**/api/backoffice/auth/me', (route) => route.fulfill({ json: { admin: {
        id: 'PAD_TEST', name: 'Admin Teste', role: 'superadministrador',
        // O menu só mostra o que o perfil pode abrir (REI-793); Vouchers exige a própria permissão.
        permissions: ['platform.security.manage', 'platform.catalog.manage', 'platform.catalog.publish', 'platform.users.view', 'platform.subscriptions.manage', 'platform.payments.view', 'platform.vouchers.manage'],
    } } }));
    await page.goto('/backoffice/empresas');
    await expect(page.locator('[data-backoffice-page="companies"]').first()).toBeVisible();
    // An outside click uses the actual document handler to close a sidebar
    // that may have expanded during navigation or pointer initialization.
    await page.mouse.click(900, 850);
    await expect(page.locator('#sidebar')).toHaveClass(/single/);
    const buttons = [
        ['platform-dashboard-final', 'Dashboard'], ['companies', 'Empresas'],
        ['users', 'Usuários'], ['subscriptions', 'Assinaturas'],
        ['pagamentos', 'Pagamentos'], ['vouchers', 'Vouchers'],
        ['audit-overview', 'Auditoria'],
    ];
    for (const [id, name] of buttons) {
        await expect(page.locator(`#sidebar [data-sidebar-item="${id}"]`).first()).toHaveAccessibleName(name);
    }
    await expect(page.locator('#sidebar [data-sidebar-group="catalog"] > button')).toHaveAccessibleName('Catálogo');

    // A pointer click can set the sequential focus starting point inside the
    // page; navigate normally until the Dashboard is reached instead of
    // assuming it will be the first Tab stop.
    for (let attempt = 0; attempt < 40; attempt++) {
        await page.keyboard.press('Tab');
        if (await page.locator('#sidebar [data-sidebar-item="platform-dashboard-final"]').evaluate((element) => element === document.activeElement)) break;
    }
    const focused = page.locator('#sidebar .sidebar-button:focus-visible');
    await expect(focused).toHaveCount(1);
    await expect(focused).toHaveAccessibleName('Dashboard');
    await expect(focused).toHaveCSS('outline-style', 'solid');
    await expect(focused).toHaveCSS('outline-width', '3px');
    await expect(page.locator('#sidebar')).toHaveClass(/sidebar-labels-visible/);
    for (const [id, name] of buttons) {
        await expect(page.locator(`#sidebar [data-sidebar-item="${id}"]`).first()).toHaveAccessibleName(name);
    }
    await page.keyboard.press('Tab');
    await expect(page.locator('#sidebar [data-sidebar-item="companies"]')).toBeFocused();
    await expect(page.locator('#sidebar [data-sidebar-item="companies"]')).toHaveCSS('outline-style', 'solid');
});

test('após navegar, o menu recolhe sozinho quando ponteiro e foco saem', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.clock.install();
    await page.goto('/backoffice/assinaturas');
    await expect(page.locator('[data-backoffice-page="subscriptions"]').first()).toBeVisible();
    const sidebar = page.locator('#sidebar');
    await sidebar.locator('[data-sidebar-item="companies"]').hover();
    await expect(sidebar).toHaveClass(/expanded/);
    await page.mouse.move(1100, 700);
    expect(await sidebar.evaluate(element => ({ hovered: element.matches(':hover'), focus: element.contains(document.activeElement) }))).toEqual({ hovered: false, focus: false });
    // 400 ms depois da saída começa a transição de recolher (REI-793); a classe
    // expanded só sai quando a transição termina, no avanço seguinte do relógio.
    await page.clock.fastForward(500);
    await expect(sidebar).toHaveClass(/is-collapsing/);
    await page.clock.fastForward(1_600);
    await expect(sidebar).toHaveClass(/single/);
    await expect(sidebar).not.toHaveClass(/expanded/);
});
