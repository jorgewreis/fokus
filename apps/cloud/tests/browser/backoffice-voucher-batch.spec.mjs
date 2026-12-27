import { readFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import { clickRowAction } from './support/row-actions.mjs';

// Tela do lote de códigos individuais (REI-798) com a API simulada: gerar, baixar uma vez,
// confirmar e ativar; relatório; consulta por código exato; pausa, arquivamento e revogações.

const PAYMENTS = 'Pagamentos já iniciados com este voucher podem ser concluídos em até 30 minutos.';
const LEAVE = 'Os códigos ainda não foram confirmados como salvos. Sair mesmo assim? O lote ficará inativo até ser descartado.';
const CSV = '﻿nº;código\n1;FKS-0123-4567-89AB-CDEF-GHJK\n2;FKS-MNPQ-RSTV-WXYZ-0123-4567\n';
const SHA = 'abcdef1234567890abcdef1234567890abcdef1234567890abcdef1234567890';

const admin = { id: 'PAD_TEST', name: 'Admin sintético', role: 'superadministrador', permissions: ['platform.vouchers.manage', 'platform.catalog.publish', 'platform.dashboard.view'] };
const batchVoucher = (over = {}) => ({ id: 'VCH_LOTE', name: 'Campanha lote', code: null, code_mode: 'batch', status: 'ativa', computed_status: 'ativa', discount_type: 'percentage', discount_value: 10, product_name: 'Fokus Law', redemptions_count: 3, batch_code_count: 50, pending_batch_count: 0, ...over });
const batch = (over = {}) => ({ id: 'VCB_1', voucher_id: 'VCH_LOTE', quantity: 50, prefix: 'FKS', status: 'ativo', reason: 'Lote gerado no cadastro do voucher.', file_sha256: SHA, generated_by_name: 'Administração Fokus', created_at: '2026-12-15T12:00:00.000Z', activated_at: '2026-12-15T12:05:00.000Z', revoked_at: null, counts: { disponivel: 40, reservado: 2, resgatado: 3, revogado: 5 }, ...over });

const setup = async (page, { vouchers = [batchVoucher()], batches = () => [batch()] } = {}) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.addInitScript(() => {
        window.__objectUrls = { created: [], revoked: [] };
        const create = URL.createObjectURL.bind(URL);
        const revoke = URL.revokeObjectURL.bind(URL);
        URL.createObjectURL = (blob) => { const url = create(blob); window.__objectUrls.created.push(url); return url; };
        URL.revokeObjectURL = (url) => { window.__objectUrls.revoked.push(url); return revoke(url); };
    });
    await page.route('**/api/backoffice/auth/me', (route) => route.fulfill({ json: { admin } }));
    await page.route('**/api/backoffice/vouchers?**', (route) => route.fulfill({ json: { data: vouchers, meta: { total: vouchers.length, last_page: 1 } } }));
    for (const voucher of vouchers) {
        await page.route(`**/api/backoffice/vouchers/${voucher.id}`, (route) => route.request().method() === 'GET'
            ? route.fulfill({ json: { voucher, redemptions: [], reservations: [] } })
            : route.fallback());
        await page.route(`**/api/backoffice/vouchers/${voucher.id}/code-batches`, (route) => route.request().method() === 'GET'
            ? route.fulfill({ json: { data: batches() } })
            : route.fallback());
    }
    return errors;
};

const csvResponse = (route, batchId = 'VCB_NEW') => route.fulfill({
    status: 201,
    headers: {
        'content-type': 'text/csv; charset=utf-8',
        'content-disposition': `attachment; filename="voucher-VCH_LOTE-lote-${batchId}.csv"`,
        'cache-control': 'no-store, private',
        'x-fokus-file-sha256': SHA,
        'x-fokus-batch-id': batchId,
    },
    body: CSV,
});

const openDetail = async (page, id = 'VCH_LOTE') => {
    await page.goto('/backoffice/vouchers');
    await page.locator(`[data-voucher-action="view"][data-voucher-id="${id}"]`).click();
    await expect(page.locator('#voucher-batch-section')).toBeVisible();
};

// Confirmação do backoffice (REI-792 etapa 5b): <dialog> nativo com role="alertdialog".
const confirmDialog = (page) => page.getByRole('alertdialog');

test('cadastro em lote gera o arquivo, exige o download e a confirmação e ativa o lote', async ({ page }) => {
    let activated = false;
    const bodies = {};
    const errors = await setup(page, {
        vouchers: [batchVoucher({ redemptions_count: 0, batch_code_count: 2, pending_batch_count: 1 })],
        batches: () => [batch({ id: 'VCB_NEW', quantity: 2, status: activated ? 'ativo' : 'aguardando_confirmacao', counts: { disponivel: 2, reservado: 0, resgatado: 0, revogado: 0 } })],
    });
    await page.route('**/api/backoffice/vouchers', async (route) => {
        if (route.request().method() !== 'POST') return route.fallback();
        bodies.voucher = route.request().postDataJSON();
        await route.fulfill({ status: 201, json: { id: 'VCH_LOTE', code: null, code_mode: 'batch', message: 'Voucher criado.' } });
    });
    await page.route('**/api/backoffice/vouchers/VCH_LOTE/code-batches', async (route) => {
        if (route.request().method() !== 'POST') return route.fallback();
        bodies.batch = route.request().postDataJSON();
        await csvResponse(route);
    });
    await page.route('**/api/backoffice/vouchers/VCH_LOTE/code-batches/VCB_NEW/activate', async (route) => {
        bodies.activate = route.request().postDataJSON();
        activated = true;
        await route.fulfill({ json: { data: batch({ id: 'VCB_NEW' }), message: 'Lote ativado. Os códigos já podem ser usados.' } });
    });

    await page.goto('/backoffice/vouchers');
    await page.locator('#voucher-create').click();
    await expect(page.getByRole('radio', { name: 'Código único compartilhado' })).toBeChecked();
    await expect(page.locator('#voucher-quantity-field')).toBeHidden();
    await page.locator('label.fs-radio', { hasText: 'Lote de códigos individuais' }).click();
    await expect(page.getByRole('radio', { name: 'Lote de códigos individuais' })).toBeChecked();
    await expect(page.getByRole('spinbutton', { name: 'Quantidade de códigos' })).toBeVisible();
    await expect(page.locator('#voucher-quantity')).toHaveAccessibleDescription('Cada código pode ser usado uma única vez, por uma empresa.');
    await expect(page.locator('#voucher-code-field')).toBeHidden();
    await expect(page.locator('#voucher-total-field')).toBeHidden();

    await page.locator('#voucher-name').fill('Campanha lote');
    await page.locator('#voucher-product').selectOption('PRD_LAW');
    await page.locator('#voucher-plan').selectOption('__all__');
    await page.locator('#voucher-discount-type').selectOption('percentage');
    await page.locator('#voucher-discount-percent').fill('10');
    await page.locator('#voucher-end-date').fill('2027-12-31');
    await page.locator('#voucher-quantity').fill('2');
    await page.locator('#voucher-form-submit').click();

    const panel = page.locator('#voucher-batch-generated');
    await expect(panel).toBeVisible();
    expect(bodies.voucher).toMatchObject({ code_mode: 'batch', discount_type: 'percentage', discount_value: 10 });
    expect(bodies.voucher).not.toHaveProperty('code');
    expect(bodies.voucher).not.toHaveProperty('redemption_limit');
    expect(bodies.batch).toEqual({ quantity: 2, reason: 'Lote gerado no cadastro do voucher.' });
    await expect(page.locator('#voucher-batch-generated-message')).toHaveText('2 códigos gerados. Este arquivo só pode ser baixado agora; o Fokus não guarda os códigos.');
    await expect(page.locator('#voucher-batch-fingerprint')).toHaveText('Impressão do arquivo abcdef12');
    const saved = page.getByRole('checkbox', { name: 'Salvei o arquivo em local seguro' });
    const activate = page.getByRole('button', { name: 'Ativar lote' });
    await expect(saved).toBeDisabled();
    await expect(activate).toBeDisabled();
    // O lote pendente do painel não oferece um segundo descarte na lista do lote.
    await expect(page.locator('#voucher-batch-list [data-batch-action="discard"]')).toHaveCount(0);
    await expect(page.locator('#voucher-view-edit')).toBeHidden();

    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Baixar códigos (CSV)' }).click()]);
    expect(download.suggestedFilename()).toBe('voucher-VCH_LOTE-lote-VCB_NEW.csv');
    expect(await readFile(await download.path(), 'utf8')).toBe(CSV);
    await expect(page.getByRole('button', { name: 'Baixar novamente' })).toBeVisible();
    const [again] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Baixar novamente' }).click()]);
    expect(await readFile(await again.path(), 'utf8')).toBe(CSV);
    await expect(saved).toBeEnabled();
    await expect(activate).toBeDisabled();
    await page.locator('label.fs-check', { hasText: 'Salvei o arquivo em local seguro' }).click();
    await expect(saved).toBeChecked();
    await expect(activate).toBeEnabled();

    // Esc e a troca de página pedem confirmação; "Continuar no lote" mantém o painel e os códigos.
    await page.keyboard.press('Escape');
    await expect(confirmDialog(page)).toContainText(LEAVE);
    await confirmDialog(page).getByRole('button', { name: 'Continuar no lote' }).click();
    await expect(confirmDialog(page)).toHaveCount(0);
    await expect(panel).toBeVisible();
    await page.evaluate(() => { window.__navigation = window.__backofficeRouter.navigate('companies'); });
    await expect(confirmDialog(page)).toContainText(LEAVE);
    await confirmDialog(page).getByRole('button', { name: 'Continuar no lote' }).click();
    await page.evaluate(() => window.__navigation);
    await expect(page.locator('#page-content')).toHaveAttribute('data-backoffice-page', 'vouchers');
    await expect(panel).toBeVisible();
    expect(await page.evaluate(() => { const event = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(event); return event.defaultPrevented; })).toBe(true);

    await activate.click();
    await expect(panel).toBeHidden();
    expect(bodies.activate).toEqual({ confirm_saved: true });
    await expect(page.locator('#voucher-message')).toHaveText('Lote ativado. Os códigos já podem ser usados.');
    const urls = await page.evaluate(() => window.__objectUrls);
    expect(urls.created).toHaveLength(1);
    expect(urls.revoked).toContain(urls.created[0]);
    expect(await page.evaluate(() => { const event = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(event); return event.defaultPrevented; })).toBe(false);
    await expect(page.locator('#voucher-batch-summary')).toHaveText('Lote · 2 códigos · 0 resgatados · 2 disponíveis');
    await expect(page.locator('[data-batch-origin]')).toContainText('Gerado por Administração Fokus em');
    await expect(page.locator('[data-batch-origin]')).toContainText('· arquivo emitido uma única vez · impressão do arquivo abcdef12');
    await expect(page.locator('body')).not.toContainText('FKS-0123');
    expect(errors).toEqual([]);
});

test('sair sem confirmar o arquivo apaga os códigos da página e deixa o lote pendente', async ({ page }) => {
    let generated = false;
    const errors = await setup(page, {
        vouchers: [batchVoucher({ redemptions_count: 0, batch_code_count: 0 })],
        batches: () => (generated ? [batch({ id: 'VCB_NEW', quantity: 2, status: 'aguardando_confirmacao', counts: { disponivel: 2, reservado: 0, resgatado: 0, revogado: 0 } })] : []),
    });
    await page.route('**/api/backoffice/vouchers/VCH_LOTE/code-batches', async (route) => {
        if (route.request().method() !== 'POST') return route.fallback();
        expect(route.request().postDataJSON()).toEqual({ quantity: 2, reason: 'Novo lote gerado no detalhe do voucher.' });
        generated = true;
        await csvResponse(route);
    });
    await openDetail(page);
    await expect(page.locator('#voucher-batch-list')).toContainText('Nenhum lote vale neste voucher.');
    await page.getByRole('spinbutton', { name: 'Quantidade de códigos' }).fill('2');
    await page.getByRole('button', { name: 'Gerar novo lote' }).click();
    await expect(page.locator('#voucher-batch-generated')).toBeVisible();
    await expect(page.locator('#voucher-batch-new-form')).toBeHidden();
    await page.getByRole('button', { name: 'Baixar códigos (CSV)' }).click();

    await page.locator('#voucher-drawer-close').click();
    await expect(confirmDialog(page)).toContainText(LEAVE);
    await confirmDialog(page).getByRole('button', { name: 'Sair mesmo assim' }).click();
    await expect(page.locator('#voucher-drawer')).not.toHaveClass(/is-open/);
    const urls = await page.evaluate(() => window.__objectUrls);
    expect(urls.revoked).toContain(urls.created[0]);

    // Ao reabrir, o lote pendente só oferece o descarte; o arquivo não volta.
    await page.locator('[data-voucher-action="view"][data-voucher-id="VCH_LOTE"]').click();
    await expect(page.locator('#voucher-batch-generated')).toBeHidden();
    await expect(page.locator('[data-batch-state]')).toHaveText('O arquivo deste lote não foi confirmado como salvo. Nenhum código dele vale: descarte o lote e gere outro.');
    await expect(page.locator('#voucher-batch-list [data-batch-action]')).toHaveCount(1);
    await expect(page.locator('#voucher-batch-list [data-batch-action="discard"]')).toHaveText('Descartar lote');
    expect(errors).toEqual([]);
});

test('relatório de situação só baixa depois da confirmação', async ({ page }) => {
    let requests = 0;
    const report = '﻿nº;final;situação;resgatado em\n1;GHJK;resgatado;2026-12-15 12:00:00\n2;4567;disponível;\n';
    const errors = await setup(page);
    await page.route('**/api/backoffice/vouchers/VCH_LOTE/code-batches/VCB_1/report', async (route) => {
        requests += 1;
        await route.fulfill({ headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="voucher-VCH_LOTE-lote-VCB_1-situacao.csv"' }, body: report });
    });
    await openDetail(page);
    await page.getByRole('button', { name: 'Relatório de situação' }).click();
    await expect(confirmDialog(page)).toContainText('sem os códigos completos');
    await confirmDialog(page).getByRole('button', { name: 'Voltar' }).click();
    expect(requests).toBe(0);
    await page.getByRole('button', { name: 'Relatório de situação' }).click();
    const [download] = await Promise.all([page.waitForEvent('download'), confirmDialog(page).getByRole('button', { name: 'Baixar relatório' }).click()]);
    expect(download.suggestedFilename()).toBe('voucher-VCH_LOTE-lote-VCB_1-situacao.csv');
    expect(await readFile(await download.path(), 'utf8')).toBe(report);
    expect(requests).toBe(1);
    expect(errors).toEqual([]);
});

test('consulta aceita só o código completo e mostra a empresa apenas do resgate', async ({ page }) => {
    const bodies = [];
    const errors = await setup(page);
    await page.route('**/api/backoffice/vouchers/code-lookup', async (route) => {
        const body = route.request().postDataJSON();
        bodies.push(body);
        if (body.code.startsWith('FKS-0123')) return route.fulfill({ json: { data: { voucher_id: 'VCH_LOTE', batch_id: 'VCB_1', serial: 1, final: 'GHJK', situacao: 'resgatado', redeemed_at: '2026-12-15T12:00:00.000Z', company_name: 'Escritório Resgate' } } });
        return route.fulfill({ status: 404, json: { message: 'Código não encontrado neste voucher.' } });
    });
    await openDetail(page);
    const search = page.getByRole('search', { name: 'Consultar código do lote' });
    await search.getByRole('button', { name: 'Consultar código' }).click();
    await expect(page.locator('#voucher-lookup-error')).toHaveText('Informe o código completo.');
    expect(bodies).toHaveLength(0);

    await search.getByRole('textbox', { name: 'Consultar código' }).fill('FKS-0123-4567-89AB-CDEF-GHJK');
    await search.getByRole('button', { name: 'Consultar código' }).click();
    const result = page.locator('#voucher-lookup-result');
    await expect(result).toBeVisible();
    await expect(result).toContainText('Nº do código1');
    await expect(result).toContainText('FinalGHJK');
    await expect(result).toContainText('SituaçãoResgatado');
    await expect(result).toContainText('EmpresaEscritório Resgate');
    expect(bodies[0]).toEqual({ code: 'FKS-0123-4567-89AB-CDEF-GHJK', voucher_id: 'VCH_LOTE' });

    await search.getByRole('textbox', { name: 'Consultar código' }).fill('FKS-ZZZZ-ZZZZ-ZZZZ-ZZZZ-ZZZZ');
    await search.getByRole('button', { name: 'Consultar código' }).click();
    await expect(page.locator('#voucher-lookup-error')).toHaveText('Código não encontrado neste voucher.');
    await expect(result).toBeHidden();
    // Nunca há uma lista navegável de códigos: só o resultado da consulta exata.
    await expect(page.locator('#voucher-batch-section')).not.toContainText('FKS-0123');
    expect(errors).toEqual([]);
});

test('listagem mostra o tamanho do lote, o uso e o lote aguardando confirmação', async ({ page }) => {
    const errors = await setup(page, { vouchers: [batchVoucher({ pending_batch_count: 1 }), { id: 'VCH_UNICO', name: 'Código único', code: 'UNICO2026', code_mode: 'single', status: 'ativa', computed_status: 'ativa', discount_type: 'percentage', discount_value: 5, redemptions_count: 1, redemption_limit: 10 }] });
    await page.goto('/backoffice/vouchers');
    const rows = page.locator('#voucher-list tr');
    await expect(rows.nth(0).locator('[data-label="Voucher"]')).toContainText('Lote · 50 códigos');
    await expect(rows.nth(0).locator('[data-label="Voucher"]')).toContainText('Aguardando confirmação');
    await expect(rows.nth(0).locator('[data-label="Utilização"]')).toHaveText('3 / 50');
    await expect(rows.nth(1).locator('[data-label="Voucher"]')).toContainText('UNICO2026');
    await expect(rows.nth(1).locator('[data-label="Voucher"]')).not.toContainText('Lote');
    await expect(rows.nth(1).locator('[data-label="Utilização"]')).toHaveText('1 / 10');
    expect(errors).toEqual([]);
});

test('pausar e arquivar voucher de lote mostram as contagens reais antes de valer', async ({ page }) => {
    const patches = [];
    const errors = await setup(page, { batches: () => [batch({ counts: { disponivel: 7, reservado: 1, resgatado: 3, revogado: 0 } }), batch({ id: 'VCB_0', status: 'revogado', counts: { disponivel: 0, reservado: 0, resgatado: 2, revogado: 8 } })] });
    await page.route('**/api/backoffice/vouchers/VCH_LOTE', async (route) => {
        if (route.request().method() !== 'PATCH') return route.fallback();
        patches.push(route.request().postDataJSON());
        await route.fulfill({ json: { message: 'Voucher atualizado.' } });
    });
    const pauseText = `Novos resgates ficarão bloqueados. Os 7 códigos ainda não usados deixarão de ser aceitos em novos checkouts. ${PAYMENTS} Os 5 resgates confirmados não são afetados.`;
    await page.goto('/backoffice/vouchers');
    await clickRowAction(page.locator('[data-voucher-action="pause"]'));
    await expect(page.getByRole('alertdialog', { name: 'Pausar voucher?' })).toHaveAccessibleDescription(pauseText);
    await confirmDialog(page).getByRole('button', { name: 'Voltar' }).click();
    expect(patches).toEqual([]);
    await clickRowAction(page.locator('[data-voucher-action="pause"]'));
    await confirmDialog(page).getByRole('button', { name: 'Pausar voucher' }).click();
    await expect(page.locator('#voucher-message')).toHaveText('Voucher pausado.');
    expect(patches).toEqual([{ status: 'suspensa' }]);

    await clickRowAction(page.locator('[data-voucher-action="archive"]'));
    await expect(page.locator('#voucher-action-dialog')).toHaveClass(/is-open/);
    await expect(page.locator('#voucher-action-description')).toHaveText(`${pauseText} Um voucher arquivado não pode ser reativado.`);
    await expect(page.getByRole('dialog', { name: 'Arquivar voucher?' })).toHaveAccessibleDescription(`${pauseText} Um voucher arquivado não pode ser reativado.`);
    expect(errors).toEqual([]);
});

test('revogar o lote avisa dos códigos já enviados e informa os que estão em pagamento', async ({ page }) => {
    const bodies = [];
    const errors = await setup(page);
    await page.route('**/api/backoffice/vouchers/VCH_LOTE/code-batches/VCB_1/revoke', async (route) => {
        bodies.push(route.request().postDataJSON());
        await route.fulfill({ json: { data: { revogados: 40, em_pagamento: 2, resgatados: 3 }, message: 'Lote revogado.' } });
    });
    await openDetail(page);
    await expect(page.locator('#voucher-batch-summary')).toHaveText('Lote · 50 códigos · 3 resgatados · 40 disponíveis');
    await page.getByRole('button', { name: 'Revogar códigos disponíveis' }).click();
    const dialog = page.getByRole('dialog', { name: 'Revogar os códigos disponíveis?' });
    await expect(dialog).toBeVisible();
    await expect(page.locator('#voucher-action-description')).toHaveText(`Os 40 códigos ainda não usados deste lote deixarão de valer, inclusive os que já foram enviados a clientes. Use quando o arquivo foi perdido ou exposto. 2 códigos estão em pagamento agora e ficam de fora da revogação. ${PAYMENTS} Os 3 resgates confirmados não são afetados.`);
    await dialog.getByRole('textbox', { name: 'Motivo obrigatório' }).fill('Arquivo perdido.');
    await dialog.getByRole('button', { name: 'Revogar códigos' }).click();
    await expect(page.locator('#voucher-message')).toHaveText(`Lote revogado: 40 códigos revogados. 2 códigos em pagamento ficaram de fora. ${PAYMENTS}`);
    expect(bodies).toEqual([{ reason: 'Arquivo perdido.' }]);
    expect(errors).toEqual([]);
});

test('revogar um código em pagamento mostra a recusa do servidor', async ({ page }) => {
    const errors = await setup(page);
    const message = 'Este código está em pagamento agora; tente novamente após a conclusão ou expiração (até 30 min).';
    let path = '';
    await page.route('**/api/backoffice/vouchers/VCH_LOTE/code-batches/VCB_1/codes/*/revoke', async (route) => {
        path = new URL(route.request().url()).pathname;
        await route.fulfill({ status: 409, json: { message } });
    });
    await openDetail(page);
    await page.getByRole('spinbutton', { name: 'Nº do código' }).fill('4');
    await page.getByRole('button', { name: 'Revogar código', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Revogar o código nº 4?' });
    await expect(dialog).toBeVisible();
    await dialog.getByRole('textbox', { name: 'Motivo obrigatório' }).fill('Enviado à empresa errada.');
    await dialog.getByRole('button', { name: 'Revogar código', exact: true }).click();
    await expect(page.locator('#voucher-action-error')).toHaveText(message);
    expect(path).toBe('/api/backoffice/vouchers/VCH_LOTE/code-batches/VCB_1/codes/4/revoke');
    await expect(dialog).toBeVisible();
    expect(errors).toEqual([]);
});
