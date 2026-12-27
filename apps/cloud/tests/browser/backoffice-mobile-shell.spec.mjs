import { test, expect } from '@playwright/test';

// REI-792 etapa 4a: no celular o menu lateral sai e o botão do cabeçalho abre o menu
// completo num diálogo nativo (como no Law), gerado do registro de páginas.
for (const width of [320, 375, 700, 760]) {
    test(`o menu móvel não cobre o cabeçalho ou o conteúdo em ${width}px`, async ({ page }) => {
        await page.setViewportSize({ width, height: 812 });
        await page.mouse.move(width - 10, 800);
        // Empresas passou para a Página de lista (REI-792 4c): com a lista vazia do servidor simulado
        // a página cabe em 812px e não haveria o que rolar. Algumas empresas sintéticas garantem a
        // rolagem que a verificação do cabeçalho fixo, no fim deste teste, precisa.
        await page.route('**/api/backoffice/companies?**', (route) => route.fulfill({ json: {
            data: Array.from({ length: 6 }, (_, index) => ({ id: `CMP_SHELL_${index}`, legal_name: `Empresa sintética ${index + 1}`, document_type: 'cnpj', document_number: '11222333000181', status: 'ativa', active_subscriptions: 1, admin_name: 'Admin sintético', admin_email: 'admin@example.test' })),
            meta: { total: 6, current_page: 1, per_page: 15, last_page: 1 }, summary: {},
        } }));
        await page.goto('/backoffice/empresas');
        const toggle = page.getByRole('button', { name: 'Abrir menu de navegação' });
        const dialog = page.locator('#backoffice-mobile-navigation');
        const title = page.locator('#companies-page-title');
        const user = page.locator('.admin-header-user');
        await expect(page.locator('#sidebar')).toBeHidden();
        await expect(title).toBeVisible();
        await expect(toggle).toBeVisible();
        const boxes = await Promise.all([toggle.boundingBox(), title.boundingBox(), user.boundingBox()]);
        const [menuBox, titleBox, userBox] = boxes;
        expect(menuBox).not.toBeNull();
        expect(titleBox).not.toBeNull();
        expect(userBox).not.toBeNull();
        expect(menuBox.y + menuBox.height).toBeLessThanOrEqual(titleBox.y);
        expect(menuBox.x + menuBox.width).toBeLessThanOrEqual(userBox.x);
        expect(menuBox.x).toBeGreaterThanOrEqual(0);
        expect(userBox.x + userBox.width).toBeLessThanOrEqual(width);
        // O conteúdo começa na borda: nada reservado para o menu lateral escondido.
        expect((await page.locator('.container-content').boundingBox()).x).toBe(0);

        await toggle.focus();
        await expect(toggle).toBeFocused();
        await expect(toggle).toHaveAttribute('aria-expanded', 'false');
        await expect(toggle).toHaveAttribute('aria-haspopup', 'dialog');
        await expect(toggle).toHaveCSS('outline-width', '3px');
        await page.keyboard.press('Enter');
        await expect(dialog).toBeVisible();
        await expect(toggle).toHaveAttribute('aria-expanded', 'true');
        // A conta da pessoa fica no alto do menu do celular (REI-941).
        const avatarBox = await dialog.locator('.admin-user-avatar').boundingBox();
        expect(avatarBox.width).toBe(40);
        expect(avatarBox.height).toBe(40);
        await expect(dialog.getByRole('link', { name: 'Empresas' })).toHaveAttribute('aria-current', 'page');
        await expect(dialog.getByRole('link', { name: 'Empresas' })).toBeFocused();
        await expect(dialog.getByRole('link', { name: 'Empresas' })).toHaveCSS('outline-color', 'rgb(237, 155, 51)');
        // Só um item atual visível: o menu lateral escondido não duplica o menu do diálogo.
        await expect(page.locator('[data-page-link][aria-current="page"]:visible')).toHaveCount(1);
        await page.keyboard.press('Escape');
        await expect(dialog).toBeHidden();
        await expect(toggle).toHaveAttribute('aria-expanded', 'false');
        await expect(toggle).toBeFocused();
        await expect(dialog.getByRole('link')).toHaveCount(0);
        await page.keyboard.press('Enter');
        await expect(toggle).toHaveAttribute('aria-expanded', 'true');
        await dialog.getByRole('button', { name: 'Fechar' }).click();
        await expect(toggle).toHaveAttribute('aria-expanded', 'false');
        await expect(toggle).toBeFocused();

        const content = page.locator('.container-content');
        await content.evaluate((element) => { element.scrollTop = 250; });
        await expect.poll(() => content.evaluate((element) => Math.round(element.scrollTop))).toBeGreaterThan(0);
        const afterScroll = await toggle.boundingBox();
        const header = await page.locator('.admin-final-header').boundingBox();
        expect(Math.abs(afterScroll.y - menuBox.y)).toBeLessThan(1);
        expect(header.y).toBeLessThanOrEqual(afterScroll.y);
        expect(header.y + header.height).toBeGreaterThanOrEqual(afterScroll.y + afterScroll.height);
    });
}

test('o menu móvel lista todas as áreas do perfil e navega pelo link', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/backoffice/empresas');
    await expect(page.locator('#companies-page-title')).toBeVisible();
    await page.getByRole('button', { name: 'Abrir menu de navegação' }).click();
    const dialog = page.getByRole('dialog', { name: 'Navegação' });
    await expect(dialog).toBeVisible();
    const menu = dialog.getByRole('navigation', { name: 'Navegação móvel' });
    // Área de uma página só é um link direto, sem título repetido.
    await expect(menu.getByRole('heading')).toHaveText(['Clientes', 'Catálogo', 'Equipe e acessos', 'Auditoria e saúde']);
    for (const name of ['Hoje', 'Cobrança']) await expect(menu.getByRole('link', { name, exact: true })).toBeVisible();
    // O perfil padrão do servidor de teste não tem pagamentos, vouchers nem interessados.
    await expect(menu.getByRole('link', { name: 'Pagamentos' })).toHaveCount(0);
    await expect(menu.getByRole('link', { name: 'Vouchers' })).toHaveCount(0);
    await expect(menu.getByRole('link', { name: 'Interessados' })).toHaveCount(0);
    const menuBox = await dialog.boundingBox();
    expect(menuBox.x).toBe(0);
    expect(menuBox.width).toBeLessThanOrEqual(375);
    await menu.getByRole('link', { name: 'Módulos', exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(page.locator('#page-content')).toHaveAttribute('data-backoffice-page', 'modules');
    await expect(page).toHaveURL(/\/backoffice\/modulos$/);
    await page.getByRole('button', { name: 'Abrir menu de navegação' }).click();
    await expect(dialog.getByRole('link', { name: 'Módulos', exact: true })).toHaveAttribute('aria-current', 'page');
    await expect(dialog.getByRole('link', { name: 'Módulos', exact: true })).toBeFocused();
});

test('no celular, a conta abre no menu, troca o tema e o Esc fecha só ela', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/backoffice/empresas');
    await expect(page.locator('#companies-page-title')).toBeVisible();
    await page.getByRole('button', { name: 'Abrir menu de navegação' }).click();
    const dialog = page.getByRole('dialog', { name: 'Navegação' });
    const account = dialog.locator('.admin-user-details');
    await account.click();
    const options = dialog.getByRole('radiogroup', { name: 'Tema' });
    await expect(options).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Sair' })).toBeVisible();
    await options.getByRole('radio', { name: 'Escuro' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.keyboard.press('Escape');
    await expect(options).toBeHidden();
    await expect(dialog).toBeVisible();
    await expect(account).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    // Na tela larga a mesma conta volta para o menu lateral, sem cópia.
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(page.locator('#sidebar .admin-user-details')).toBeVisible();
    await expect(page.locator('#dashboard-user-name')).toHaveCount(1);
});

for (const width of [320, 375]) {
    for (const [route, inputId] of [['empresas', 'company-query'], ['produtos', 'product-search'], ['modulos', 'module-query']]) {
        test(`a pesquisa de ${route} cabe no filtro em ${width}px`, async ({ page }) => {
            await page.setViewportSize({ width, height: 812 });
            await page.mouse.move(width - 10, 800);
            await page.goto(`/backoffice/${route}`);
            const input = page.locator(`#${inputId}`);
            await expect(input).toBeVisible();
            const boxes = await input.evaluate((element) => {
                const rect = (item) => { const r = item.getBoundingClientRect(); return { left: r.left, right: r.right, width: r.width }; };
                // Empresas passou para a Página de lista (REI-792 4c): o filtro fica no .backoffice-list-panel, não num .fs-card-panel.
                return { input: rect(element), group: rect(element.closest('.fs-input-group')), card: rect(element.closest('.fs-card-panel, .backoffice-list-panel')) };
            });
            expect(boxes.input.width).toBeGreaterThan(100);
            expect(boxes.input.right).toBeLessThanOrEqual(boxes.group.right + 1);
            expect(boxes.group.right).toBeLessThanOrEqual(boxes.card.right + 1);
            expect(boxes.input.right).toBeLessThanOrEqual(width);
            await input.fill('Filtro sintético');
            await expect(input).toHaveValue('Filtro sintético');
        });
    }
}
