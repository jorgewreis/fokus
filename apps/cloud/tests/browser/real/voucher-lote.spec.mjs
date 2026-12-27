import { createHmac, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { CONTEXT_OPTIONS, STUB_URL, api, credentials, gotoBackofficePage, openAs } from './support/harness.mjs';
import { clickRowAction } from '../support/row-actions.mjs';
import { applyFilters } from '../support/list-filters.mjs';

// Lote de códigos individuais (REI-798) de ponta a ponta: o superadministrador cria o
// voucher de lote pela tela, gera dois códigos, baixa o arquivo na própria página, confirma
// e ativa. Uma empresa resgata um código pelo checkout real e pelo webhook assinado; outra
// empresa é recusada com o mesmo código; a pausa bloqueia o código que sobrou. O estado é
// conferido na API real do backoffice.
const REFUSED = 'Voucher inválido ou indisponível.';
const PAYMENTS = 'Pagamentos já iniciados com este voucher podem ser concluídos em até 30 minutos.';

const isPath = (method, path) => (response) => response.request().method() === method && new URL(response.url()).pathname === path;

function webhookSecret() {
    const secret = process.env.MERCADO_PAGO_WEBHOOK_SECRET;
    if (!secret) throw new Error('Defina MERCADO_PAGO_WEBHOOK_SECRET (valor de teste) para o webhook assinado do checkout.');
    return secret;
}

function isoDateInDays(days) {
    const date = new Date(Date.now() + days * 86_400_000);
    return date.toISOString().slice(0, 10);
}

/** Entra como cliente pela API real de login e devolve a página com a sessão da empresa. */
async function customerSession(browser, customer) {
    const context = await browser.newContext(CONTEXT_OPTIONS);
    const page = await context.newPage();
    await page.goto('/up');
    const login = await api(page, 'POST', '/auth/login', { cpf: customer.cpf, password: customer.password });
    expect(login.status, JSON.stringify(login.body)).toBe(200);
    expect(login.body.active_company_id).toBe(customer.company_id);
    return { context, page };
}

function checkout(page, code) {
    return api(page, 'POST', '/subscriptions/checkout', {
        product_code: 'law',
        items: ['processos-advocacia', 'contatos-advocacia', 'tarefas-advocacia'].map((module_code) => ({ module_code, quantity: 1 })),
        cycle: 'monthly',
        selection_mode: 'plan',
        plan_code: 'law-advocacia',
        voucher_code: code,
    });
}

/** Pré-aprovações que o stub criou até agora. */
async function createdPreapprovals() {
    const calls = await (await fetch(`${STUB_URL}/__requests`)).json();
    return calls.filter((call) => call.method === 'POST' && call.path === '/preapproval' && call.preapproval_id).map((call) => call.preapproval_id);
}

/** Webhook do Mercado Pago assinado como o provedor assina; o processador consulta o stub. */
async function confirmPreapproval(page, preapprovalId) {
    const requestId = randomUUID();
    const ts = String(Math.floor(Date.now() / 1000));
    const v1 = createHmac('sha256', webhookSecret()).update(`id:${preapprovalId};request-id:${requestId};ts:${ts};`).digest('hex');
    return page.evaluate(async ({ preapprovalId, signature, requestId }) => {
        const response = await fetch(`/api/webhooks/mercado-pago?data.id=${encodeURIComponent(preapprovalId)}`, {
            method: 'POST',
            headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'x-signature': signature, 'x-request-id': requestId },
            body: JSON.stringify({ type: 'preapproval', data: { id: preapprovalId } }),
        });
        return response.status;
    }, { preapprovalId, signature: `ts=${ts},v1=${v1}`, requestId });
}

async function batchesOf(page, voucherId) {
    const listed = await api(page, 'GET', `/backoffice/vouchers/${encodeURIComponent(voucherId)}/code-batches`);
    expect(listed.status, JSON.stringify(listed.body)).toBe(200);
    return listed.body.data;
}

test('lote de dois códigos: arquivo baixado na página, ativação, resgate único por código e pausa', async ({ browser }) => {
    test.setTimeout(120_000);
    webhookSecret();
    const data = credentials();
    const { b: companyB, c: companyC } = data.customers;
    const { page, context } = await openAs(browser, 'requester');
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const campaign = `Lote real ${Date.now()}`;

    // 1. Cadastro do voucher de lote, com dois códigos.
    await gotoBackofficePage(page, 'vouchers', 'vouchers');
    await page.locator('#voucher-create').click();
    await expect(page.locator('#voucher-drawer')).toBeVisible();
    await page.locator('label.fs-radio', { hasText: 'Lote de códigos individuais' }).click();
    await expect(page.getByRole('radio', { name: 'Lote de códigos individuais' })).toBeChecked();
    await expect(page.locator('#voucher-code-field')).toBeHidden();
    await page.locator('#voucher-name').fill(campaign);
    const product = await page.locator('#voucher-product option').filter({ hasText: /Law/ }).first().getAttribute('value');
    await page.locator('#voucher-product').selectOption(product);
    await expect(page.locator('#voucher-plan')).toBeEnabled();
    await page.locator('#voucher-plan').selectOption('__all__');
    await page.locator('#voucher-discount-type').selectOption('percentage');
    await page.locator('#voucher-discount-percent').fill('10');
    await page.locator('#voucher-end-date').fill(isoDateInDays(60));
    await page.locator('#voucher-quantity').fill('2');
    const created = page.waitForResponse(isPath('POST', '/api/backoffice/vouchers'));
    const generated = page.waitForResponse((response) => response.request().method() === 'POST' && /\/api\/backoffice\/vouchers\/[^/]+\/code-batches$/.test(new URL(response.url()).pathname));
    await page.locator('#voucher-form-submit').click();
    const createdResponse = await created;
    expect(createdResponse.status(), await createdResponse.text()).toBe(201);
    const voucherId = (await createdResponse.json()).id;
    const generatedResponse = await generated;
    expect(generatedResponse.status()).toBe(201);
    const sha = generatedResponse.headers()['x-fokus-file-sha256'];
    const batchId = generatedResponse.headers()['x-fokus-batch-id'];
    expect(sha).toMatch(/^[0-9a-f]{64}$/);

    // 2. O arquivo só existe na página: baixar, confirmar que foi salvo e ativar.
    const panel = page.locator('#voucher-batch-generated');
    await expect(panel).toBeVisible();
    await expect(page.locator('#voucher-batch-generated-message')).toHaveText('2 códigos gerados. Este arquivo só pode ser baixado agora; o Fokus não guarda os códigos.');
    await expect(page.locator('#voucher-batch-fingerprint')).toHaveText(`Impressão do arquivo ${sha.slice(0, 8)}`);
    const activate = page.getByRole('button', { name: 'Ativar lote' });
    await expect(activate).toBeDisabled();
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Baixar códigos (CSV)' }).click()]);
    expect(download.suggestedFilename()).toBe(`voucher-${voucherId}-lote-${batchId}.csv`);
    const csv = await readFile(await download.path(), 'utf8');
    const rows = csv.replace(/^﻿/, '').trim().split(/\r?\n/);
    expect(rows[0]).toBe('nº;código');
    const codes = rows.slice(1).map((row) => row.split(';')[1]);
    expect(codes).toHaveLength(2);
    for (const code of codes) expect(code).toMatch(/^FKS(-[0-9A-HJKMNP-TV-Z]{4}){5}$/);
    await page.locator('label.fs-check', { hasText: 'Salvei o arquivo em local seguro' }).click();
    const activated = page.waitForResponse(isPath('POST', `/api/backoffice/vouchers/${voucherId}/code-batches/${batchId}/activate`));
    await activate.click();
    expect((await activated).status()).toBe(200);
    await expect(panel).toBeHidden();
    await expect(page.locator('#voucher-batch-summary')).toHaveText('Lote · 2 códigos · 0 resgatados · 2 disponíveis');
    let [batch] = await batchesOf(page, voucherId);
    expect(batch).toMatchObject({ id: batchId, quantity: 2, status: 'ativo', file_sha256: sha, generated_by_name: data.admins.requester.name });
    expect(batch.counts).toMatchObject({ disponivel: 2, reservado: 0, resgatado: 0, revogado: 0 });

    // 3. A empresa B resgata o primeiro código: checkout real e webhook assinado.
    const buyer = await customerSession(browser, companyB);
    const before = await createdPreapprovals();
    const started = await checkout(buyer.page, codes[0]);
    expect(started.status, JSON.stringify(started.body)).toBe(201);
    [batch] = await batchesOf(page, voucherId);
    expect(batch.counts).toMatchObject({ disponivel: 1, reservado: 1, resgatado: 0 });
    const preapprovals = (await createdPreapprovals()).filter((id) => !before.includes(id));
    expect(preapprovals, 'o checkout cria exatamente uma pré-aprovação no stub').toHaveLength(1);
    const [preapprovalId] = preapprovals;
    expect(await confirmPreapproval(buyer.page, preapprovalId)).toBe(200);
    [batch] = await batchesOf(page, voucherId);
    expect(batch.counts).toMatchObject({ disponivel: 1, reservado: 0, resgatado: 1 });
    const looked = await api(page, 'POST', '/backoffice/vouchers/code-lookup', { code: codes[0], voucher_id: voucherId });
    expect(looked.status, JSON.stringify(looked.body)).toBe(200);
    expect(looked.body.data).toMatchObject({ voucher_id: voucherId, batch_id: batchId, serial: 1, situacao: 'resgatado', company_name: companyB.legal_name });
    expect(looked.body.data.redeemed_at).toBeTruthy();
    await buyer.context.close();

    // 4. A empresa C tenta o mesmo código e é recusada com a mensagem genérica.
    const other = await customerSession(browser, companyC);
    const reused = await checkout(other.page, codes[0]);
    expect(reused.status).toBe(422);
    expect(reused.body.message).toBe(REFUSED);

    // 5. A pausa mostra as contagens reais e bloqueia o código que sobrou.
    await page.locator('#voucher-drawer-close').click();
    await expect(page.locator('#voucher-drawer')).toBeHidden();
    await page.locator('#voucher-search').fill(campaign);
    await applyFilters(page);
    const row = page.locator(`[data-voucher-action="pause"][data-voucher-id="${voucherId}"]`);
    await clickRowAction(row);
    const confirm = page.getByRole('alertdialog', { name: 'Pausar voucher?' });
    await expect(confirm).toHaveAccessibleDescription(`Novos resgates ficarão bloqueados. Os 1 códigos ainda não usados deixarão de ser aceitos em novos checkouts. ${PAYMENTS} Os 1 resgates confirmados não são afetados.`);
    const paused = page.waitForResponse(isPath('PATCH', `/api/backoffice/vouchers/${voucherId}`));
    await confirm.getByRole('button', { name: 'Pausar voucher' }).click();
    expect((await paused).status()).toBe(200);
    await expect(page.locator('#voucher-message')).toHaveText('Voucher pausado.');
    const blocked = await checkout(other.page, codes[1]);
    expect(blocked.status).toBe(422);
    expect(blocked.body.message).toBe(REFUSED);
    await other.context.close();

    const detail = await api(page, 'GET', `/backoffice/vouchers/${encodeURIComponent(voucherId)}`);
    expect(detail.body.voucher).toMatchObject({ status: 'suspensa', code_mode: 'batch' });
    [batch] = await batchesOf(page, voucherId);
    expect(batch.counts).toMatchObject({ disponivel: 1, reservado: 0, resgatado: 1, revogado: 0 });
    expect(errors).toEqual([]);
    await context.close();
});
