import { expect, test } from '@playwright/test';
import {
    api, credentials, decideRefund, gotoPayments, openAs, openRefundDetail, openRefundsTab, requestRefund, stubCalls,
} from './support/harness.mjs';

// T2: segregação de funções. Quem solicitou não decide; o perfil comercial
// (platform.refunds.request sem platform.refunds.manage) só acompanha.
const SELF_DECISION = 'Quem solicitou o reembolso não pode decidir sobre a própria solicitação.';
const DECISION_BUTTONS = ['Aprovar reembolso', 'Recusar reembolso', 'Executar reembolso no Mercado Pago', 'Consultar reembolso no Mercado Pago'];

test('quem solicita não aprova a própria solicitação e o perfil comercial não decide', async ({ browser }) => {
    const data = credentials();
    const payment = data.payments.selfcheck;

    const requester = await openAs(browser, 'requester');
    const page = requester.page;
    await gotoPayments(page);
    const refund = await requestRefund(page, payment, 10, 'Teste de segregação de funções.');
    await openRefundsTab(page);
    await openRefundDetail(page, payment.provider_payment_id);
    const detail = page.locator('#billing-detail-sections');
    await expect(detail.locator('.fs-badge')).toHaveText('Solicitado');
    await expect(detail).toContainText('Outra pessoa administradora deve revisar e decidir esta solicitação.');
    for (const name of DECISION_BUTTONS) await expect(page.getByRole('button', { name })).toHaveCount(0);

    // A interface não oferece a decisão; o servidor também a recusa para a mesma sessão.
    for (const action of ['aprovar', 'recusar']) {
        const attempt = await decideRefund(page, refund.id, action, 'Tentativa de decidir a própria solicitação.');
        expect(attempt.status).toBe(403);
        expect(attempt.body.message).toBe(SELF_DECISION);
    }
    await requester.context.close();

    const commercial = await openAs(browser, 'commercial');
    const view = commercial.page;
    await gotoPayments(view);
    await expect(view.locator('#billing-refunds-tab')).toBeVisible();
    await openRefundsTab(view);
    await openRefundDetail(view, payment.provider_payment_id);
    const commercialDetail = view.locator('#billing-detail-sections');
    await expect(commercialDetail.locator('.fs-badge')).toHaveText('Solicitado');
    await expect(commercialDetail).toContainText('Teste de segregação de funções.');
    for (const name of DECISION_BUTTONS) await expect(view.getByRole('button', { name })).toHaveCount(0);
    await expect(commercialDetail).not.toContainText('Outra pessoa administradora');
    for (const action of ['aprovar', 'executar']) {
        const attempt = await decideRefund(view, refund.id, action, 'Perfil comercial tentando decidir.');
        expect(attempt.status).toBe(403);
        expect(attempt.body.message).toBe('Permissão interna insuficiente.');
    }
    await commercial.context.close();

    // Nada mudou: a solicitação continua pendente e o gateway não foi chamado.
    const approver = await openAs(browser, 'approver');
    await approver.page.goto('/backoffice');
    const persisted = await api(approver.page, 'GET', `/backoffice/refunds/${refund.id}`);
    expect(persisted.body).toMatchObject({ status: 'solicitado', approved_by_platform_admin_id: null, requested_by_platform_admin_id: data.admins.requester.id });
    expect(await stubCalls(payment.provider_payment_id)).toHaveLength(0);
    await approver.context.close();
});
