import { test, expect } from '@playwright/test';

const focusWithin = (page, selector) => page.evaluate((value) => document.querySelector(value)?.contains(document.activeElement) ?? false, selector);

async function expectModalSemantics(page, { dialog, name, description }) {
    await expect(dialog).toHaveClass(/is-open/);
    await expect(dialog).toHaveAttribute('role', 'dialog');
    await expect(dialog).toHaveAttribute('aria-modal', 'true');
    await expect(dialog).toHaveAttribute('aria-describedby', description);
    await expect(page.getByRole('dialog', { name })).toBeVisible();
    const selector = `#${await dialog.getAttribute('id')}`;
    await expect.poll(() => focusWithin(page, selector)).toBe(true);
}

async function expectModalCycle(page, { trigger, dialog, name, description, open }) {
    await open();
    await expectModalSemantics(page, { dialog, name, description });
    await page.keyboard.press('Escape');
    await expect(dialog).not.toHaveClass(/is-open/);
    await expect(trigger).toBeFocused();
}

const alert = {
    id: 'RCA_A11Y_01', company_id: 'COM_A11Y_01', company_name: 'Empresa Acessível',
    payment_id: 'PAG_A11Y_01', subscription_id: 'ASS_A11Y_01', type: 'payment_status',
    internal_status: 'recusado', mercado_pago_status: 'approved', impact: 'alto', status: 'aberta',
    opened_at: '2026-09-20T10:00:00.000Z', reviewed_at: null, correction_reason: null,
};

test('modais de Pagamentos e Componentes expõem contexto acessível', async ({ page }) => {
    await page.route('**/api/backoffice/auth/me', (route) => route.fulfill({ json: { admin: {
        id: 'PAD_TEST', name: 'Admin Teste', role: 'superadministrador',
        permissions: ['platform.security.manage', 'platform.payments.view', 'platform.reconciliation.view', 'platform.reconciliation.manage'],
    } } }));
    await page.route('**/api/backoffice/reconciliation?**', (route) => route.fulfill({ json: { data: [alert], meta: { total: 1, current_page: 1, per_page: 15, last_page: 1 } } }));
    await page.route('**/api/backoffice/reconciliation/RCA_A11Y_01', (route) => route.fulfill({ json: alert }));
    await page.goto('/backoffice/pagamentos');

    // Fluxo de produção (REI-792 etapa 5a): botão da linha, drawer, modal,
    // Escape volta ao drawer, Escape volta ao botão da linha.
    await page.locator('#billing-reconciliation-tab').click();
    const row = page.locator('#billing-reconciliation-list [data-billing-detail="reconciliation:RCA_A11Y_01"]');
    await row.click();
    await expect(page.locator('#billing-detail-sections')).toContainText('Empresa Acessível');
    await page.getByRole('button', { name: 'Marcar em revisão' }).click();
    const dialog = page.locator('#billing-action-modal');
    await expectModalSemantics(page, { dialog, name: 'Marcar divergência em revisão', description: 'billing-action-description' });
    await page.keyboard.press('Escape');
    await expect(dialog).not.toHaveClass(/is-open/);
    await expect(page.locator('#billing-drawer')).toBeVisible();
    await expect(page.locator('#billing-detail-sections')).toContainText('Empresa Acessível');
    await expect.poll(() => focusWithin(page, '#billing-drawer')).toBe(true);
    await page.keyboard.press('Escape');
    await expect(page.locator('#billing-drawer')).toBeHidden();
    await expect(row).toBeFocused();

    await page.goto('/backoffice/componentes');
    await expectModalCycle(page, {
        trigger: page.locator('[data-fs-target="#component-modal"]'),
        dialog: page.locator('#component-modal'),
        name: 'Confirmar ação',
        description: 'component-modal-description',
        open: () => page.locator('[data-fs-target="#component-modal"]').click(),
    });
});

test('aviso repetido não se acumula e no máximo três avisos persistentes ficam abertos', async ({ page }) => {
    await page.goto('/backoffice/assinaturas');
    await expect(page.locator('#page-content')).toHaveAttribute('data-backoffice-page', 'subscriptions');
    const container = page.locator('#backoffice-toast-container');

    await page.evaluate(() => {
        for (let i = 0; i < 4; i += 1) window.FokusToast.show('Há uma ação em andamento.', 'warning');
    });
    await expect(container.locator('.fs-toast-warning')).toHaveCount(1);

    await page.evaluate(() => {
        ['Erro 1.', 'Erro 2.', 'Erro 3.'].forEach((message) => window.FokusToast.show(message, 'danger'));
    });
    const persistent = container.locator('[data-toast-persistent="true"]');
    await expect(persistent).toHaveCount(3);
    await expect(container.getByText('Há uma ação em andamento.')).toHaveCount(0);
    await expect(persistent.locator('.fs-toast-body')).toHaveText(['Erro 1.', 'Erro 2.', 'Erro 3.']);

    // O mesmo texto em outro tom é outra mensagem.
    await page.evaluate(() => window.FokusToast.show('Erro 3.', 'warning'));
    await expect(persistent.locator('.fs-toast-body')).toHaveText(['Erro 2.', 'Erro 3.', 'Erro 3.']);
});

test('erro e aviso ficam até o usuário fechar; sucesso some sozinho', async ({ page }) => {
    await page.clock.install();
    await page.goto('/backoffice/assinaturas');
    await expect(page.locator('#page-content')).toHaveAttribute('data-backoffice-page', 'subscriptions');
    const container = page.locator('#backoffice-toast-container');
    // REI-792 etapa 5b: uma região educada e uma assertiva no shell, desde o
    // carregamento; a pilha de toasts é só visual e não anuncia de novo.
    const polite = page.locator('#backoffice-live-polite');
    const assertive = page.locator('#backoffice-live-assertive');
    await expect(container).not.toHaveAttribute('aria-live');
    await expect(polite).toHaveAttribute('aria-live', 'polite');
    await expect(assertive).toHaveAttribute('aria-live', 'assertive');
    await expect(page.locator('[aria-live="polite"][data-backoffice-live]')).toHaveCount(1);
    await expect(page.locator('[aria-live="assertive"]')).toHaveCount(1);
    await expect(container).toBeEmpty();
    await expect(polite).toBeEmpty();
    await expect(assertive).toBeEmpty();

    await page.evaluate(() => {
        window.FokusToast.show('Falha ao executar o reembolso.', 'danger');
        window.FokusToast.show('Conferir o pagamento antes de nova ação.', 'warning');
        window.FokusToast.show('Ação financeira concluída e registrada.', 'success');
    });
    const danger = container.locator('.fs-toast-danger');
    const warning = container.locator('.fs-toast-warning');
    const success = container.locator('.fs-toast-success');
    // O erro é anunciado na hora pela região assertiva; aviso e sucesso pela educada.
    await expect(assertive).toHaveText('Erro: Falha ao executar o reembolso.');
    await expect(polite.locator('p')).toHaveText(['Aviso: Conferir o pagamento antes de nova ação.', 'Sucesso: Ação financeira concluída e registrada.']);
    for (const toast of [danger, warning, success]) {
        await expect(toast).not.toHaveAttribute('role');
        await expect(toast).not.toHaveAttribute('aria-live');
    }
    await expect(danger).toHaveAttribute('data-autohide', 'false');
    await expect(warning).toHaveAttribute('data-autohide', 'false');
    await expect(success).toHaveAttribute('data-autohide', 'true');

    await page.clock.runFor(60_000);
    await expect(success).toHaveCount(0);
    await expect(danger).toBeVisible();
    await expect(warning).toBeVisible();

    await danger.getByRole('button', { name: 'Fechar mensagem' }).click();
    await page.clock.runFor(1_000);
    await expect(danger).toHaveCount(0);
    await expect(warning).toBeVisible();
});
