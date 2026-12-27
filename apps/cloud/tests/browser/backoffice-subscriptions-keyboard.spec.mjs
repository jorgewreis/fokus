import { test, expect } from '@playwright/test';
import { openFilters } from './support/list-filters.mjs';

// Assinaturas no padrão "Página de lista" (REI-792 etapa 4b): a jornada inteira
// funciona só com teclado. Filtros na ordem do Tab, Aplicar e Limpar filtros,
// tabela, detalhe no drawer, encerramento imediato confirmado pelo diálogo único
// do backoffice (foco começa em "Voltar") e, ao fechar o drawer, o foco volta ao
// botão da linha que o abriu.

const catalog = {
    products: [
        { id: 'PRD_LAW', name: 'Fokus Law', code: 'law', plans: [{ id: 'PLN_1', name: 'Advocacia', full_name: 'Fokus Law - Advocacia' }] },
        { id: 'PRD_LEAD', name: 'Fokus Lead', code: 'lead', plans: [{ id: 'PLN_LEAD', name: 'Essencial', full_name: 'Fokus Lead - Essencial' }] },
    ],
    options: { segments: {}, module_codes: [], personalization_types: [] },
};

const focusedId = (page) => page.evaluate(() => document.activeElement?.id || document.activeElement?.dataset?.subscriptionId || document.activeElement?.tagName);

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
    test(`Assinaturas: jornada completa só com teclado (${name})`, async ({ page }) => {
        const errors = [];
        page.on('pageerror', (error) => errors.push(error.message));
        let patches = 0;
        await page.setViewportSize(viewport);
        await page.route('**/api/backoffice/catalog', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(catalog) }));
        // O PATCH é respondido aqui para não alterar o estado compartilhado do servidor simulado.
        await page.route('**/api/backoffice/subscriptions/SUB_VISUAL_01', (route) => {
            if (route.request().method() !== 'PATCH') return route.fallback();
            patches += 1;
            expect(route.request().postDataJSON()).toMatchObject({ action: 'cancelamento_imediato', reason: 'Encerramento pedido por teclado.' });
            return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ message: 'Alteração comercial registrada.' }) });
        });

        await page.goto('/backoffice/assinaturas');
        await expect(page.locator('#page-content')).toHaveAttribute('data-backoffice-page', 'subscriptions');
        await expect(page.locator('#subscription-list tr')).toHaveCount(15);
        await expect(page.locator('#subscription-filter-clear')).toBeHidden();

        // Filtros: a ação principal vem antes, depois busca, produto, status e Aplicar.
        await openFilters(page);
        await page.locator('#subscription-create-open').focus();
        const order = [];
        for (let step = 0; step < 5; step += 1) {
            await page.keyboard.press('Tab');
            order.push(await focusedId(page));
        }
        expect(order).toEqual(['subscription-query', 'subscription-filters-toggle', 'subscription-product', 'subscription-status', 'subscription-filter-submit']);
        await expectAmberRing(page.locator('#subscription-filter-submit'));

        await page.keyboard.press('Shift+Tab');
        await page.keyboard.press('Shift+Tab');
        await page.keyboard.press('Shift+Tab');
        await page.keyboard.press('Shift+Tab');
        await expect(page.locator('#subscription-query')).toBeFocused();
        await page.keyboard.type('Empresa de Demonstração');
        await page.keyboard.press('Enter');
        await expect(page.locator('#subscription-list tr')).toHaveCount(1);
        expect(await page.evaluate(() => new URL(location.href).searchParams.get('q'))).toBe('Empresa de Demonstração');

        // Limpar filtros aparece depois de Aplicar e devolve a lista completa, com o foco na busca.
        await tabUntil(page, page.locator('#subscription-filter-clear'), { limit: 6 });
        await page.keyboard.press('Enter');
        await expect(page.locator('#subscription-query')).toBeFocused();
        await expect(page.locator('#subscription-query')).toHaveValue('');
        await expect(page.locator('#subscription-list tr')).toHaveCount(15);
        await expect(page.locator('#subscription-filter-clear')).toBeHidden();
        expect(await page.evaluate(() => new URL(location.href).searchParams.get('q'))).toBeNull();

        // Tabela: o botão da primeira linha é alcançado pelo Tab logo depois da barra de filtros.
        const rowButton = page.getByRole('button', { name: 'Ver detalhes da assinatura de Empresa de Demonstração' });
        const steps = await tabUntil(page, rowButton, { limit: 8 });
        expect(steps).toBeLessThanOrEqual(6);
        await expectAmberRing(rowButton);

        // Detalhe: Enter abre o drawer e o foco entra nele.
        await page.keyboard.press('Enter');
        await expect(page.locator('#subscription-drawer')).toBeVisible();
        await expect(page.locator('#subscription-detail-sections')).toBeVisible();
        await expect.poll(() => page.evaluate(() => document.querySelector('#subscription-drawer').contains(document.activeElement))).toBe(true);

        // Ação: campo Ação, Motivo e "Revisar alteração", todos pelo Tab.
        await tabUntil(page, page.locator('#subscription-action'), { limit: 60 });
        await page.locator('#subscription-action').selectOption('cancelamento_imediato');
        await page.keyboard.press('Tab');
        await expect(page.locator('#subscription-reason')).toBeFocused();
        await page.keyboard.type('Encerramento pedido por teclado.');
        const submit = page.locator('#subscription-action-submit');
        await tabUntil(page, submit, { limit: 20 });
        await page.keyboard.press('Enter');

        // Confirmação destrutiva: foco em "Voltar"; Esc cancela e devolve o foco ao envio.
        // O diálogo só sai do DOM no evento "close", depois de o navegador já ter devolvido
        // o foco: a contagem zero marca o fim do ciclo antes do próximo Enter.
        const confirmation = page.getByRole('alertdialog', { name: 'Encerrar assinatura imediatamente?' });
        await expect(confirmation).toBeVisible();
        await expect(confirmation.getByRole('button', { name: 'Voltar' })).toBeFocused();
        await page.keyboard.press('Escape');
        await expect(page.locator('dialog.backoffice-dialog')).toHaveCount(0);
        await expect(page.locator('#subscription-drawer')).toBeVisible();
        await expect(submit).toBeFocused();
        await expect(submit).toHaveText('Confirmar alteração');
        expect(patches).toBe(0);

        // Novo envio pede a confirmação de novo; "Voltar" com Enter também cancela.
        await page.keyboard.press('Enter');
        await expect(confirmation).toBeVisible();
        await expect(confirmation.getByRole('button', { name: 'Voltar' })).toBeFocused();
        await page.keyboard.press('Enter');
        await expect(page.locator('dialog.backoffice-dialog')).toHaveCount(0);
        await expect(submit).toBeFocused();
        expect(patches).toBe(0);

        // Confirmar: Tab dentro do diálogo até "Confirmar encerramento" e Enter.
        await page.keyboard.press('Enter');
        await expect(confirmation).toBeVisible();
        await tabUntil(page, confirmation.getByRole('button', { name: 'Confirmar encerramento' }), { limit: 4 });
        await page.keyboard.press('Enter');
        await expect(page.locator('dialog.backoffice-dialog')).toHaveCount(0);
        await expect(page.locator('#backoffice-toast-container .fs-toast-body')).toContainText('Alteração comercial registrada.');
        await expect.poll(() => patches).toBe(1);

        // Esc fecha o drawer e o foco volta ao botão da linha que o abriu.
        await expect(page.locator('#subscription-drawer')).toBeVisible();
        await page.locator('#subscription-action-submit').focus();
        await page.keyboard.press('Escape');
        await expect(page.locator('#subscription-drawer')).toBeHidden();
        await expect(rowButton).toBeFocused();
        expect(errors).toEqual([]);
    });
}

test('Assinaturas: falha de carregamento oferece "Tentar novamente" pelo teclado', async ({ page }) => {
    let failures = 1;
    await page.route('**/api/backoffice/catalog', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(catalog) }));
    await page.route('**/api/backoffice/subscriptions?**', (route) => {
        if (failures > 0) {
            failures -= 1;
            return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ message: 'Serviço indisponível.' }) });
        }
        return route.continue();
    });
    await page.goto('/backoffice/assinaturas');
    const errorState = page.locator('[data-fs-datatable-error]');
    await expect(errorState).toBeVisible();
    await expect(errorState).toHaveAttribute('role', 'alert');
    await expect(errorState).toContainText('Serviço indisponível.');
    await expect(page.locator('[data-fs-datatable-loading]')).toBeHidden();
    const retry = page.getByRole('button', { name: 'Tentar novamente' });
    await retry.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#subscription-list tr')).toHaveCount(15);
    await expect(errorState).toBeHidden();
    await expect(page.getByRole('heading', { name: 'Assinaturas cadastradas' })).toBeFocused();
});
