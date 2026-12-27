import { test, expect } from '@playwright/test';
import { areas } from './support/backoffice-navigation.mjs';
import { clickRowAction, rowMenuTrigger } from './support/row-actions.mjs';

// Diálogo de confirmação do backoffice (REI-792 etapa 5b): <dialog> nativo com
// showModal() atrás de window.BackofficeDialog.confirm. Só o botão de confirmar
// devolve true; Esc, o fundo e Enter no Cancelar devolvem false; o foco começa
// no Cancelar, não sai do diálogo e volta para quem o abriu.
// As regras de resposta também são conferidas sem navegador em
// tests/Frontend/backoffice-dialog.test.mjs.

const admin = {
    id: 'PAD_DIALOGO', name: 'Admin Diálogo', role: 'superadministrador',
    permissions: ['platform.security.manage', 'platform.companies.view', 'platform.companies.manage', 'platform.users.view', 'platform.vouchers.manage', 'platform.catalog.publish', 'platform.dashboard.view'],
};
const company = {
    id: 'CMP_DLG', legal_name: 'Empresa Suspensa Ltda', name: 'Empresa Suspensa', status: 'suspensa',
    document_type: 'cnpj', document_number: '11222333000181', active_subscriptions: 0,
};
const modal = (page) => page.evaluate(() => {
    const dialog = document.querySelector('dialog.backoffice-dialog');
    return dialog ? { tag: dialog.tagName, modal: dialog.matches(':modal'), focusInside: dialog.contains(document.activeElement) } : null;
});

test('confirmação destrutiva: só o botão de confirmar executa e o foco volta à linha', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const deletes = [];
    await page.route('**/api/backoffice/auth/me', (route) => route.fulfill({ json: { admin } }));
    await page.route('**/api/backoffice/companies?**', (route) => route.fulfill({ json: { data: [company], meta: { total: 1, current_page: 1, per_page: 15, last_page: 1 }, summary: { total: 1, suspended: 1 } } }));
    await page.route('**/api/backoffice/companies/CMP_DLG', async (route) => {
        if (route.request().method() !== 'DELETE') return route.fallback();
        deletes.push(route.request().url());
        await route.fulfill({ json: { message: 'Empresa removida.' } });
    });
    await page.goto('/backoffice/empresas');
    const remove = page.getByRole('button', { name: 'Excluir empresa', includeHidden: true });
    const dialog = page.getByRole('alertdialog', { name: 'Remover esta empresa?' });
    const cancel = dialog.getByRole('button', { name: 'Voltar' });
    const confirm = dialog.getByRole('button', { name: 'Remover empresa' });
    const open = async () => {
        await clickRowAction(remove);
        await expect(dialog).toBeVisible();
        await expect(cancel).toBeFocused();
    };

    // Semântica e foco inicial na saída segura.
    await open();
    await expect(dialog).toHaveAccessibleDescription('A empresa sai da listagem do backoffice.');
    expect(await modal(page)).toEqual({ tag: 'DIALOG', modal: true, focusInside: true });
    await expect(page.locator('#backoffice-toast-container')).toBeEmpty();

    // Tab e Shift+Tab circulam só entre os botões do diálogo.
    for (const [key, target] of [['Tab', confirm], ['Tab', cancel], ['Shift+Tab', confirm], ['Shift+Tab', cancel], ['Tab', confirm]]) {
        await page.keyboard.press(key);
        await expect(target).toBeFocused();
        expect((await modal(page)).focusInside).toBe(true);
    }

    // Clique na caixa do diálogo (fora dos botões) não responde nada.
    await dialog.getByRole('heading', { name: 'Remover esta empresa?' }).click();
    await expect(dialog).toBeVisible();

    // Esc: false, o diálogo sai e o foco volta ao botão da linha.
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(rowMenuTrigger(remove)).toBeFocused();
    expect(deletes).toEqual([]);

    // Clique no fundo escurecido: false.
    await open();
    await page.mouse.click(8, 8);
    await expect(dialog).toHaveCount(0);
    await expect(rowMenuTrigger(remove)).toBeFocused();
    expect(deletes).toEqual([]);

    // Enter com o foco inicial (Cancelar): false.
    await open();
    await page.keyboard.press('Enter');
    await expect(dialog).toHaveCount(0);
    await expect(rowMenuTrigger(remove)).toBeFocused();
    expect(deletes).toEqual([]);

    // Cancelar pelo clique: false.
    await open();
    await cancel.click();
    await expect(dialog).toHaveCount(0);
    await expect(rowMenuTrigger(remove)).toBeFocused();
    expect(deletes).toEqual([]);

    // Só o botão de confirmar executa a ação.
    await open();
    await confirm.click();
    await expect(dialog).toHaveCount(0);
    await expect.poll(() => deletes.length).toBe(1);
    await expect(page.locator('#backoffice-toast-container')).toContainText('Empresa removida da listagem.');
    await expect(page.locator('#backoffice-live-polite')).toContainText('Sucesso: Empresa removida da listagem.');
    expect(errors).toEqual([]);
});

test('confirmação aberta no drawer: Esc e o fundo fecham só o diálogo', async ({ page }) => {
    const voucher = { id: 'VCH_LOTE', name: 'Campanha lote', code: null, code_mode: 'batch', status: 'ativa', computed_status: 'ativa', discount_type: 'percentage', discount_value: 10, product_name: 'Fokus Law', redemptions_count: 3, batch_code_count: 50, pending_batch_count: 0 };
    const batch = { id: 'VCB_1', voucher_id: 'VCH_LOTE', quantity: 50, prefix: 'FKS', status: 'ativo', reason: 'Lote gerado no cadastro do voucher.', file_sha256: 'abcdef1234567890', generated_by_name: 'Administração Fokus', created_at: '2026-12-15T12:00:00.000Z', activated_at: '2026-12-15T12:05:00.000Z', revoked_at: null, counts: { disponivel: 40, reservado: 2, resgatado: 3, revogado: 5 } };
    let reports = 0;
    await page.route('**/api/backoffice/auth/me', (route) => route.fulfill({ json: { admin } }));
    await page.route('**/api/backoffice/vouchers?**', (route) => route.fulfill({ json: { data: [voucher], meta: { total: 1, last_page: 1 } } }));
    await page.route('**/api/backoffice/vouchers/VCH_LOTE', (route) => route.fulfill({ json: { voucher, redemptions: [], reservations: [] } }));
    await page.route('**/api/backoffice/vouchers/VCH_LOTE/code-batches', (route) => route.fulfill({ json: { data: [batch] } }));
    await page.route('**/api/backoffice/vouchers/VCH_LOTE/code-batches/VCB_1/report', (route) => { reports += 1; return route.fulfill({ body: '' }); });
    await page.goto('/backoffice/vouchers');
    await page.locator('[data-voucher-action="view"][data-voucher-id="VCH_LOTE"]').click();
    const drawer = page.locator('#voucher-drawer');
    await expect(drawer).toHaveClass(/is-open/);
    const report = page.getByRole('button', { name: 'Relatório de situação' });
    const dialog = page.getByRole('alertdialog', { name: 'Baixar o relatório de situação?' });

    await report.click();
    await expect(dialog.getByRole('button', { name: 'Voltar' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(drawer).toHaveClass(/is-open/);
    await expect(report).toBeFocused();

    await report.click();
    await expect(dialog).toBeVisible();
    await page.mouse.click(8, 8);
    await expect(dialog).toHaveCount(0);
    await expect(drawer).toHaveClass(/is-open/);
    await expect(report).toBeFocused();

    await report.click();
    await dialog.getByRole('button', { name: 'Voltar' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(drawer).toHaveClass(/is-open/);
    expect(reports).toBe(0);
});

test('guarda de saída do router usa o diálogo e devolve um booleano', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/backoffice/usuarios');
    await expect(page.locator('#page-content')).toHaveAttribute('data-backoffice-page', 'users');
    await areas(page).getByRole('link', { name: 'Clientes' }).click();
    await expect(page.locator('#page-content')).toHaveAttribute('data-backoffice-page', 'companies');
    await expect(page).toHaveURL(/\/backoffice\/empresas$/);

    await page.evaluate(() => {
        window.__releaseLeaveGuard = window.__backofficeRouter.setLeaveGuard(() => window.BackofficeDialog.confirm({
            title: 'Sair desta página?',
            message: 'As alterações ainda não salvas serão perdidas.',
            confirmText: 'Sair da página',
            cancelText: 'Continuar aqui',
            variant: 'danger',
        }));
    });
    const dialog = page.getByRole('alertdialog', { name: 'Sair desta página?' });
    const stay = dialog.getByRole('button', { name: 'Continuar aqui' });

    // A guarda devolve exatamente false com Esc e exatamente true com o botão de confirmar.
    await page.evaluate(() => { window.__leave = window.__backofficeRouter.confirmLeave(); });
    await expect(stay).toBeFocused();
    await page.keyboard.press('Escape');
    expect(await page.evaluate(() => window.__leave)).toBe(false);
    await page.evaluate(() => { window.__leave = window.__backofficeRouter.confirmLeave(); });
    await dialog.getByRole('button', { name: 'Sair da página' }).click();
    expect(await page.evaluate(() => window.__leave)).toBe(true);

    // Link do menu: ficar mantém a página e devolve o foco ao link.
    const team = areas(page).getByRole('link', { name: 'Equipe e acessos' });
    await team.click();
    await expect(dialog).toBeVisible();
    await expect(stay).toBeFocused();
    await stay.press('Enter');
    await expect(dialog).toHaveCount(0);
    await expect(page.locator('#page-content')).toHaveAttribute('data-backoffice-page', 'companies');
    await expect(page).toHaveURL(/\/backoffice\/empresas$/);
    await expect(team).toBeFocused();

    // Voltar do navegador: ficar devolve o endereço da página que ficou.
    await page.goBack();
    await expect(dialog).toBeVisible();
    await page.mouse.click(8, 8);
    await expect(dialog).toHaveCount(0);
    await expect(page.locator('#page-content')).toHaveAttribute('data-backoffice-page', 'companies');
    await expect(page).toHaveURL(/\/backoffice\/empresas$/);

    // Confirmar sai da página.
    await team.click();
    await dialog.getByRole('button', { name: 'Sair da página' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.locator('#page-content')).toHaveAttribute('data-backoffice-page', 'team-admins');
    await expect(page).toHaveURL(/\/backoffice\/administradores$/);
});

test('backoffice suspenso pelo bfcache fecha o diálogo com false e não abre outro', async ({ page }) => {
    await page.goto('/backoffice/empresas');
    await expect(page.locator('#page-content')).toHaveAttribute('data-backoffice-page', 'companies');
    await page.evaluate(() => {
        window.__answer = window.BackofficeDialog.confirm({ title: 'Remover esta empresa?', message: 'A empresa sai da listagem.', confirmText: 'Remover empresa', cancelText: 'Voltar' });
    });
    await expect(page.getByRole('alertdialog', { name: 'Remover esta empresa?' })).toBeVisible();
    // O que a guarda do bfcache faz no pagehide: <html> inerte e a suspensão anunciada.
    const result = await page.evaluate(async () => {
        document.documentElement.inert = true;
        window.dispatchEvent(new Event('fokus:backoffice-suspend'));
        const answer = await window.__answer;
        const whileSuspended = await window.BackofficeDialog.confirm({ title: 'Outra pergunta?' });
        const open = document.querySelectorAll('dialog').length;
        document.documentElement.inert = false;
        window.dispatchEvent(new Event('fokus:backoffice-resume'));
        return { answer, whileSuspended, open };
    });
    // O menu do celular é o único <dialog> que sobra no shell.
    expect(result).toEqual({ answer: false, whileSuspended: false, open: 1 });
    await page.evaluate(() => { window.__answer = window.BackofficeDialog.confirm({ title: 'Depois da volta?', confirmText: 'Confirmar' }); });
    await page.getByRole('alertdialog', { name: 'Depois da volta?' }).getByRole('button', { name: 'Confirmar' }).click();
    expect(await page.evaluate(() => window.__answer)).toBe(true);
});
