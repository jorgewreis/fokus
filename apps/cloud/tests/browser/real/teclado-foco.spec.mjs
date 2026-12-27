import { expect, test } from '@playwright/test';
import { api, credentials, gotoPayments, isRefundList, openAs, requestRefund, tabTo } from './support/harness.mjs';
import { showAreaTabs } from '../support/backoffice-navigation.mjs';

// T6: só teclado. Tab até a ação da linha, Enter abre o drawer, Escape fecha e
// o foco volta ao botão da linha; no drawer do reembolso, o modal da decisão
// fecha com Escape, o foco volta ao drawer e, ao fechá-lo, ao botão da linha.
const focusIsInside = (page, selector) => page.evaluate((target) => document.querySelector(target)?.contains(document.activeElement) ?? false, selector);

test('teclado alcança as ações financeiras e o foco volta a quem abriu cada camada', async ({ browser }) => {
    const data = credentials();
    const payment = data.payments.keyboard;
    const requester = await openAs(browser, 'requester');
    await gotoPayments(requester.page);
    const refund = await requestRefund(requester.page, payment, 5, 'Solicitação para o roteiro de teclado.');
    await requester.context.close();

    const { page, context } = await openAs(browser, 'approver');
    await gotoPayments(page);
    const drawer = page.locator('#billing-drawer');

    // Linha de pagamento: Tab até o botão, Enter abre, Escape fecha e devolve o foco.
    const paymentRow = page.locator('#billing-payments-list [data-billing-detail]').first();
    const paymentKey = await paymentRow.getAttribute('data-billing-detail');
    await tabTo(page, paymentRow);
    await page.keyboard.press('Enter');
    await expect(drawer).toBeVisible();
    await expect(page.locator('#billing-detail-sections')).toBeVisible();
    await expect.poll(() => focusIsInside(page, '#billing-drawer')).toBe(true);
    await page.keyboard.press('Escape');
    await expect(drawer).toBeHidden();
    await expect(page.locator(`#billing-payments-list [data-billing-detail="${paymentKey}"]`)).toBeFocused();

    // Abas da área: Shift+Tab até Reembolsos e Enter abre a página, com o foco na aba dela.
    await showAreaTabs(page);
    await page.locator(`#billing-payments-list [data-billing-detail="${paymentKey}"]`).focus();
    const refundsTab = page.locator('.backoffice-list-tabs').getByRole('link', { name: 'Reembolsos' });
    await tabTo(page, refundsTab, { reverse: true });
    let listed = page.waitForResponse(isRefundList);
    await page.keyboard.press('Enter');
    await listed;
    await expect(page.locator('#page-content')).toHaveAttribute('data-backoffice-page', 'refunds');
    await expect(refundsTab).toBeFocused();
    await expect(refundsTab).toHaveAttribute('aria-current', 'page');
    await expect(page.locator('#billing-refunds-panel')).toBeVisible();

    // Filtro pelo teclado: Tab até a busca, digita e Enter envia o formulário.
    await tabTo(page, page.locator('#billing-refunds-query'));
    await page.keyboard.type(payment.provider_payment_id);
    listed = page.waitForResponse((response) => isRefundList(response) && new URL(response.url()).searchParams.get('q') === payment.provider_payment_id);
    await page.keyboard.press('Enter');
    await listed;
    await expect(page.locator('#billing-refunds-list tr')).toHaveCount(1);

    const refundKey = `refunds:${refund.id}`;
    const refundRow = page.locator(`#billing-refunds-list [data-billing-detail="${refundKey}"]`);
    await tabTo(page, refundRow);
    await page.keyboard.press('Enter');
    await expect(drawer).toBeVisible();
    const approve = page.locator('#billing-detail-sections').getByRole('button', { name: 'Aprovar reembolso' });
    await expect(approve).toBeVisible();
    await expect.poll(() => focusIsInside(page, '#billing-drawer')).toBe(true);

    // Modal da decisão: Tab até Aprovar, Enter abre, Escape fecha sem decidir.
    await tabTo(page, approve);
    await page.keyboard.press('Enter');
    const modal = page.locator('#billing-action-modal');
    await expect(modal).toHaveClass(/is-open/);
    await expect(page.locator('#billing-action-reason')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(modal).not.toHaveClass(/is-open/);
    await expect(drawer).toBeVisible();
    await expect(page.locator('#billing-detail-sections').getByRole('button', { name: 'Aprovar reembolso' })).toBeVisible();
    await expect.poll(() => focusIsInside(page, '#billing-drawer')).toBe(true);

    await page.keyboard.press('Escape');
    await expect(drawer).toBeHidden();
    await expect(page.locator(`#billing-refunds-list [data-billing-detail="${refundKey}"]`)).toBeFocused();

    // Fechar o modal com Escape não registra decisão.
    expect((await api(page, 'GET', `/backoffice/refunds/${refund.id}`)).body).toMatchObject({ status: 'solicitado', approved_by_platform_admin_id: null });
    await context.close();
});
