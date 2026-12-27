import { test, expect } from '@playwright/test';
import { rowMenuTrigger } from './support/row-actions.mjs';

// Ações com nome escrito e menu "Mais ações" nas listas (REI-941).
const company = (index, status) => ({ id: `CMP_${index}`, name: `Fictícia ${index}`, legal_name: `Empresa Fictícia ${index} Ltda`, document_type: 'cnpj', document_number: '11222333000181', status, active_subscriptions: 0, admin_name: 'Pessoa Fictícia', admin_email: 'pessoa@example.test' });
const open = async (page, total = 3) => {
    await page.route('**/api/backoffice/companies?**', (route) => route.fulfill({ json: {
        data: Array.from({ length: total }, (_, index) => company(index + 1, index ? 'ativa' : 'suspensa')),
        meta: { total, current_page: 1, per_page: 15, last_page: 1 }, summary: {},
    } }));
    await page.goto('/backoffice/empresas');
    await expect(page.locator('#company-list tr')).toHaveCount(total);
};
const action = (page, name) => page.getByRole('button', { name, exact: true, includeHidden: true });

for (const [name, viewport] of [['desktop', { width: 1440, height: 900 }], ['mobile', { width: 375, height: 700 }]]) {
    test(`o menu da linha mostra os nomes, cabe na tela e fecha com Esc ou clique fora (${name})`, async ({ page }) => {
        await page.setViewportSize(viewport);
        await open(page, 15);
        await expect(action(page, 'Ver dados da empresa Empresa Fictícia 1 Ltda')).toHaveText('Ver dados');
        const edit = action(page, 'Editar empresa Empresa Fictícia 1 Ltda');
        const trigger = rowMenuTrigger(edit);
        const menu = page.getByRole('group', { name: 'Mais ações de Empresa Fictícia 1 Ltda' });
        await expect(edit).toBeHidden();
        await trigger.click();
        await expect(menu.getByRole('button')).toHaveText(['Editar empresa', 'Reativar empresa', 'Excluir empresa']);
        await page.keyboard.press('Escape');
        await expect(menu).toBeHidden();
        await expect(trigger).toBeFocused();
        await trigger.click();
        await expect(menu).toBeVisible();
        await page.mouse.click(viewport.width / 2, 5);
        await expect(menu).toBeHidden();

        // Última linha: sem espaço embaixo, o menu abre para cima.
        const last = page.getByRole('group', { name: 'Mais ações de Empresa Fictícia 15 Ltda' });
        await rowMenuTrigger(action(page, 'Editar empresa Empresa Fictícia 15 Ltda')).click();
        await expect(last).toBeVisible();
        await expect.poll(async () => { const box = await last.boundingBox(); return box.y >= 0 && box.y + box.height <= viewport.height && box.x >= 0 && box.x + box.width <= viewport.width; }).toBe(true);
    });
}

test('ao fechar o que a ação abriu, o foco volta a "Mais ações" da mesma linha', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(page);
    const edit = action(page, 'Editar empresa Empresa Fictícia 2 Ltda');
    await page.route('**/api/backoffice/companies/CMP_2', (route) => route.fulfill({ json: { ...company(2, 'ativa'), version: 1 } }));
    await rowMenuTrigger(edit).click();
    await edit.click();
    await expect(edit).toBeHidden();
    await expect(page.locator('#company-drawer')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#company-drawer')).toBeHidden();
    await expect(rowMenuTrigger(edit)).toBeFocused();
});

test('a barra superior diz a área e a página, inclusive na ficha e na rota negada', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(page);
    const trail = page.locator('[data-backoffice-location] > span');
    await expect(trail).toHaveText(['Clientes', 'Empresas']);
    await page.goto('/backoffice/painel');
    await expect(trail).toHaveText(['Hoje']);
    await page.goto('/backoffice/vouchers');
    await expect(page.locator('[data-backoffice-route-state="denied"]')).toBeVisible();
    await expect(trail).toHaveText(['Cobrança', 'Vouchers']);
    await expect(page.locator('[data-backoffice-date]')).toHaveText(/^(Dom|Seg|Ter|Qua|Qui|Sex|Sáb), \d{2} [a-zç]{3} \d{4}$/);
});
