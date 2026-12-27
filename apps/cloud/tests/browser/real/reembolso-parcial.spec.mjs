import { expect, test } from '@playwright/test';
import { applyFilters } from '../support/list-filters.mjs';
import {
    api, confirmRefundAction, credentials, gotoPayments, isRefundList, openAs, openRefundDetail, openRefundsTab, stubCalls,
} from './support/harness.mjs';

// T1: reembolso parcial solicitado por uma pessoa, aprovado e executado por outra,
// com uma única chamada ao Mercado Pago (stub) no valor parcial.
const PARTIAL_AMOUNT = 20.5;

test('reembolso parcial passa por solicitação, aprovação e execução com pessoas diferentes', async ({ browser }) => {
    const data = credentials();
    const payment = data.payments.ok;

    const requester = await openAs(browser, 'requester');
    const page = requester.page;
    await gotoPayments(page);
    const paymentsPanel = page.locator('#billing-payments-panel');
    await paymentsPanel.getByLabel('Busca').fill(payment.provider_payment_id);
    await applyFilters(paymentsPanel);
    await expect(page.locator('#billing-payments-list tr')).toHaveCount(1);
    await page.locator('#billing-payments-list').getByRole('button', { name: 'Ver detalhes do pagamento' }).click();
    await expect(page.locator('#billing-drawer')).toBeVisible();
    await expect(page.locator('#billing-detail-sections')).toContainText(payment.provider_payment_id);

    await page.getByRole('button', { name: 'Solicitar reembolso' }).click();
    const form = page.locator('#billing-refund-request-form');
    await expect(form).toBeVisible();
    await form.getByLabel('Valor do reembolso').fill(String(PARTIAL_AMOUNT));
    await form.getByLabel('Motivo permitido').selectOption('erro_tecnico');
    await form.getByLabel('Justificativa').fill('Cobrança parcial indevida confirmada pela equipe financeira.');
    const created = page.waitForResponse((response) => response.request().method() === 'POST' && response.url().endsWith('/api/backoffice/refunds'));
    await form.getByRole('button', { name: 'Enviar solicitação' }).click();
    const createdResponse = await created;
    expect(createdResponse.status()).toBe(201);
    const refund = await createdResponse.json();
    expect(refund).toMatchObject({ status: 'solicitado', amount: PARTIAL_AMOUNT, payment_id: payment.id, requested_by_platform_admin_id: data.admins.requester.id });
    await expect(page.locator('#backoffice-toast-container')).toContainText('registrada para aprovação');
    await expect(page.locator('#page-content')).toHaveAttribute('data-backoffice-page', 'refunds');

    // Quem solicitou vê a solicitação, mas não pode decidir sobre ela.
    await openRefundDetail(page, payment.provider_payment_id);
    await expect(page.locator('#billing-detail-sections .fs-badge')).toHaveText('Solicitado');
    await expect(page.locator('#billing-detail-sections')).toContainText('Outra pessoa administradora deve revisar e decidir esta solicitação.');
    await expect(page.getByRole('button', { name: 'Aprovar reembolso' })).toHaveCount(0);

    // Paginação da lista de reembolsos contra o meta real devolvido pelo servidor.
    await gotoPayments(page);
    const firstPage = await openRefundsTab(page);
    const { total, last_page: lastPage, per_page: perPage } = firstPage.meta;
    expect(firstPage.meta.current_page).toBe(1);
    expect(lastPage).toBeGreaterThanOrEqual(2);
    await expect(page.locator('#billing-refunds-list tr')).toHaveCount(firstPage.data.length);
    await expect(page.locator('#billing-refunds-page-summary')).toHaveText(`Mostrando 1 a ${Math.min(perPage, total)} de ${total} registros · página 1 de ${lastPage}`);
    await expect(page.locator('#billing-refunds-summary')).toHaveText(`${total} registros`);
    const pagination = page.locator('#billing-refunds-pagination');
    const secondPageLoaded = page.waitForResponse((response) => isRefundList(response) && new URL(response.url()).searchParams.get('page') === '2');
    await pagination.getByRole('button', { name: 'Próxima página' }).click();
    const secondPage = await (await secondPageLoaded).json();
    expect(secondPage.meta).toMatchObject({ current_page: 2, total, last_page: lastPage });
    await expect(page.locator('#billing-refunds-list tr')).toHaveCount(secondPage.data.length);
    await expect(page.locator('#billing-refunds-list')).toContainText(secondPage.data[0].id);
    await expect(page.locator('#billing-refunds-page-summary')).toHaveText(`Mostrando ${perPage + 1} a ${Math.min(2 * perPage, total)} de ${total} registros · página 2 de ${lastPage}`);
    await pagination.getByRole('button', { name: 'Página anterior' }).click();
    await expect(page.locator('#billing-refunds-page-summary')).toContainText(`página 1 de ${lastPage}`);
    await expect(page.locator('#billing-refunds-list')).toContainText(firstPage.data[0].id);
    await requester.context.close();

    const approver = await openAs(browser, 'approver');
    const review = approver.page;
    await gotoPayments(review);
    await openRefundsTab(review);
    await openRefundDetail(review, payment.provider_payment_id);
    await expect(review.locator('#billing-detail-sections .fs-badge')).toHaveText('Solicitado');

    const approved = await confirmRefundAction(review, { opener: 'Aprovar reembolso', reason: 'Documentação conferida pela segunda pessoa.' });
    expect(approved.status()).toBe(200);
    expect(await approved.json()).toMatchObject({ status: 'aprovado', approved_by_platform_admin_id: data.admins.approver.id });
    await expect(review.locator('#billing-message')).toHaveText('Ação financeira concluída e registrada.');
    await expect(review.locator('#billing-drawer')).toBeVisible();
    await expect(review.locator('#billing-detail-sections .fs-badge')).toHaveText('Aprovado');
    expect(await stubCalls(payment.provider_payment_id)).toHaveLength(0);

    const executed = await confirmRefundAction(review, { opener: 'Executar reembolso no Mercado Pago', reason: 'Execução autorizada após a aprovação.', submit: 'Executar reembolso' });
    expect(executed.status()).toBe(200);
    const result = await executed.json();
    expect(result).toMatchObject({ status: 'executado', amount: PARTIAL_AMOUNT });
    expect(result.provider_refund_id).toBeTruthy();
    await expect(review.locator('#billing-detail-sections .fs-badge')).toHaveText('Executado');
    await expect(review.locator('#billing-detail-sections')).toContainText(String(result.provider_refund_id));
    await expect(review.getByRole('button', { name: 'Executar reembolso no Mercado Pago' })).toHaveCount(0);

    const calls = await stubCalls(payment.provider_payment_id);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ method: 'POST', amount: PARTIAL_AMOUNT, idempotency_key: `refund-${refund.id}`, authorized: true });

    const persisted = await api(review, 'GET', `/backoffice/refunds/${refund.id}`);
    expect(persisted.body).toMatchObject({ status: 'executado', amount: PARTIAL_AMOUNT, provider_refund_id: String(result.provider_refund_id), approved_by_platform_admin_id: data.admins.approver.id });
    // Reembolso parcial não estorna o pagamento inteiro.
    expect((await api(review, 'GET', `/backoffice/payments/${payment.id}`)).body.status).toBe('aprovado');
    await approver.context.close();
});
