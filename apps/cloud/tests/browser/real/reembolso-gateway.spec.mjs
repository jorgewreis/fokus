import { expect, test } from '@playwright/test';
import {
    api, confirmRefundAction, credentials, decideRefund, gotoPayments, openAs, openRefundDetail, openRefundsTab, requestRefund, stubCalls,
} from './support/harness.mjs';

// T3 e T4: respostas ambíguas do gateway e cliques repetidos nunca geram um
// segundo pedido de reembolso ao Mercado Pago (stub).
async function approvedRefund(browser, payment, reason) {
    const requester = await openAs(browser, 'requester');
    await gotoPayments(requester.page);
    const refund = await requestRefund(requester.page, payment, payment.amount, reason);
    await requester.context.close();
    const approver = await openAs(browser, 'approver');
    await gotoPayments(approver.page);
    const approval = await decideRefund(approver.page, refund.id, 'aprovar', 'Aprovação registrada para o teste do gateway.');
    expect(approval.status, JSON.stringify(approval.body)).toBe(200);
    expect(approval.body.status).toBe('aprovado');
    return { refund, ...approver };
}

const posts = async (providerPaymentId) => (await stubCalls(providerPaymentId)).filter((call) => call.method === 'POST');

test('tempo esgotado no gateway deixa o reembolso pendente e bloqueia nova execução', async ({ browser }) => {
    const payment = credentials().payments.timeout;
    const { refund, page, context } = await approvedRefund(browser, payment, 'Cobrança duplicada com gateway lento.');
    await openRefundsTab(page);
    await openRefundDetail(page, payment.provider_payment_id);
    await expect(page.locator('#billing-detail-sections .fs-badge')).toHaveText('Aprovado');

    const executed = await confirmRefundAction(page, { opener: 'Executar reembolso no Mercado Pago', reason: 'Execução com gateway sem resposta.', submit: 'Executar reembolso' });
    expect(executed.status()).toBe(202);
    expect(await executed.json()).toMatchObject({ status: 'executando', provider_refund_id: null });
    await expect(page.locator('#billing-message')).toHaveText('Resultado do reembolso não confirmado. Consulte o Mercado Pago antes de qualquer nova ação.');
    const detail = page.locator('#billing-detail-sections');
    await expect(detail).toContainText('Confirmação pendente');
    await expect(detail).toContainText('Resultado ainda não confirmado');
    await expect(page.getByRole('button', { name: 'Executar reembolso no Mercado Pago' })).toHaveCount(0);
    // Sem identificador do provedor não há o que consultar.
    await expect(page.getByRole('button', { name: 'Consultar reembolso no Mercado Pago' })).toHaveCount(0);
    expect(await posts(payment.provider_payment_id)).toHaveLength(1);

    // Abrir a página de novo não devolve a opção de executar, e a API recusa uma segunda execução.
    await gotoPayments(page);
    await openRefundsTab(page);
    await openRefundDetail(page, payment.provider_payment_id);
    await expect(page.locator('#billing-detail-sections')).toContainText('Confirmação pendente');
    await expect(page.getByRole('button', { name: 'Executar reembolso no Mercado Pago' })).toHaveCount(0);
    const retry = await decideRefund(page, refund.id, 'executar', 'Segunda tentativa de execução.');
    expect(retry.status).toBe(409);
    expect((await api(page, 'GET', `/backoffice/refunds/${refund.id}`)).body.status).toBe('executando');
    expect(await posts(payment.provider_payment_id)).toHaveLength(1);
    await context.close();
});

test('execução em processamento é confirmada pela consulta, sem novo pedido', async ({ browser }) => {
    const payment = credentials().payments.pending;
    const { refund, page, context } = await approvedRefund(browser, payment, 'Erro técnico com confirmação assíncrona.');
    await openRefundsTab(page);
    await openRefundDetail(page, payment.provider_payment_id);

    const executed = await confirmRefundAction(page, { opener: 'Executar reembolso no Mercado Pago', reason: 'Execução com confirmação posterior.', submit: 'Executar reembolso' });
    expect(executed.status()).toBe(202);
    const pending = await executed.json();
    expect(pending.status).toBe('executando');
    expect(pending.provider_refund_id).toBeTruthy();
    await expect(page.locator('#billing-detail-sections')).toContainText('Confirmação pendente');
    await expect(page.getByRole('button', { name: 'Executar reembolso no Mercado Pago' })).toHaveCount(0);

    const consulted = await confirmRefundAction(page, { opener: 'Consultar reembolso no Mercado Pago', reason: 'Consulta do reembolso em processamento.' });
    expect(consulted.status()).toBe(200);
    expect(await consulted.json()).toMatchObject({ status: 'executado', provider_refund_id: pending.provider_refund_id });
    await expect(page.locator('#billing-detail-sections .fs-badge')).toHaveText('Executado');
    await expect(page.getByRole('button', { name: 'Consultar reembolso no Mercado Pago' })).toHaveCount(0);

    const calls = await stubCalls(payment.provider_payment_id);
    expect(calls.map((call) => call.method)).toEqual(['POST', 'GET']);
    expect(calls[1].refund_id).toBe(String(pending.provider_refund_id));
    // Valor integral executado: o pagamento passa a estornado.
    expect((await api(page, 'GET', `/backoffice/payments/${payment.id}`)).body.status).toBe('estornado');
    expect((await api(page, 'GET', `/backoffice/refunds/${refund.id}`)).body.status).toBe('executado');
    await context.close();
});

test('clique duplo em Executar reembolso gera um único pedido ao gateway', async ({ browser }) => {
    const payment = credentials().payments.double;
    const { refund, page, context } = await approvedRefund(browser, payment, 'Cobrança duplicada confirmada.');
    await openRefundsTab(page);
    await openRefundDetail(page, payment.provider_payment_id);
    const patches = [];
    page.on('request', (request) => {
        if (request.method() === 'PATCH' && request.url().endsWith(`/api/backoffice/refunds/${refund.id}`)) patches.push(request);
    });

    await page.locator('#billing-detail-sections').getByRole('button', { name: 'Executar reembolso no Mercado Pago' }).click();
    await expect(page.locator('#billing-action-modal')).toHaveClass(/is-open/);
    await page.locator('#billing-action-reason').fill('Execução com clique duplo.');
    const executed = page.waitForResponse((response) => response.request().method() === 'PATCH' && response.url().endsWith(`/api/backoffice/refunds/${refund.id}`));
    await page.locator('#billing-action-modal').getByRole('button', { name: 'Executar reembolso', exact: true }).dblclick();
    expect((await executed).status()).toBe(200);
    await expect(page.locator('#billing-detail-sections .fs-badge')).toHaveText('Executado');

    expect(await posts(payment.provider_payment_id)).toHaveLength(1);
    expect(patches).toHaveLength(1);
    expect((await api(page, 'GET', `/backoffice/refunds/${refund.id}`)).body.status).toBe('executado');
    await context.close();
});
