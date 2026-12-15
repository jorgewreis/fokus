import { expect, test } from '@playwright/test';
import { api, credentials, gotoBackofficePage, openAs } from './support/harness.mjs';

// T5: redução agendada com o valor cotado pelo servidor, desfeita em seguida;
// depois um cancelamento agendado, também desfeito. O estado é conferido na
// interface e na API real da assinatura.
const subscriptionResponse = (id, method) => (response) => response.request().method() === method
    && new URL(response.url()).pathname === `/api/backoffice/subscriptions/${id}${method === 'DELETE' ? '/change' : ''}`;

async function chooseAction(page, value, reason) {
    await page.locator('#subscription-action').selectOption(value);
    await page.locator('#subscription-reason').fill(reason);
}

async function reviewAndConfirm(page, subscriptionId, method) {
    const submit = page.locator('#subscription-action-submit');
    await expect(submit).toHaveText('Revisar alteração');
    await submit.click();
    await expect(page.locator('#subscription-change-preview')).toBeVisible();
    await expect(submit).toHaveText('Confirmar alteração');
    const changed = page.waitForResponse(subscriptionResponse(subscriptionId, method));
    const reloaded = page.waitForResponse(subscriptionResponse(subscriptionId, 'GET'));
    await submit.click();
    const response = await changed;
    expect(response.status(), await response.text()).toBe(200);
    await reloaded;
    await expect(submit).toHaveText('Revisar alteração');
    return response.json();
}

test('redução e cancelamento agendados são cotados, confirmados e desfeitos', async ({ browser }) => {
    const data = credentials();
    const subscriptionId = data.subscription.id;
    const { page, context } = await openAs(browser, 'approver');
    await gotoBackofficePage(page, 'subscriptions', 'subscriptions');
    const opened = page.waitForResponse(subscriptionResponse(subscriptionId, 'GET'));
    await page.getByRole('button', { name: `Ver detalhes da assinatura de ${data.company.legal_name}` }).click();
    const initial = await (await opened).json();
    expect(initial).toMatchObject({ status: 'ativa', plan_code: 'law-advocacia' });
    await expect(page.locator('#subscription-change-form')).toBeVisible();
    await expect(page.locator('#subscription-module-options [data-subscription-module]:checked')).toHaveCount(3);

    // Redução: composição personalizada sem o módulo de tarefas.
    await chooseAction(page, 'downgrade', 'Escritório deixou de usar a gestão de tarefas.');
    await page.getByLabel('Plano da nova composição').selectOption('');
    // Clica no texto do rótulo, como uma pessoa faria: ele cobre a caixa estilizada.
    const tasksRow = page.locator('[data-subscription-module-row="tarefas-advocacia"]');
    await expect(tasksRow.locator('[data-subscription-module]')).toBeChecked();
    await tasksRow.locator('.fs-check-label').click();
    await expect(tasksRow.locator('[data-subscription-module]')).not.toBeChecked();
    await expect(page.locator('#subscription-module-options [data-subscription-module]:checked')).toHaveCount(2);
    const quoted = page.waitForResponse((response) => response.request().method() === 'POST' && response.url().endsWith(`/api/backoffice/subscriptions/${subscriptionId}/quote`));
    await page.locator('#subscription-action-submit').click();
    const quoteResponse = await quoted;
    expect(quoteResponse.status()).toBe(200);
    const quote = await quoteResponse.json();
    expect(quote).toMatchObject({ action: 'downgrade', charge_now: 0, requires_new_voucher: false });
    expect(quote.target.amount).toBeCloseTo(data.subscription.amount - 19.9, 2);
    const shown = await page.evaluate((values) => values.map((value) => Number(value).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })), [quote.target.amount, quote.charge_now]);
    const preview = page.locator('#subscription-change-preview');
    await expect(preview).toBeVisible();
    await expect(preview).toContainText(`Novo valor: ${shown[0]} por mês. Cobrança agora: ${shown[1]}.`);

    const scheduled = page.waitForResponse(subscriptionResponse(subscriptionId, 'PATCH'));
    const reopened = page.waitForResponse(subscriptionResponse(subscriptionId, 'GET'));
    await expect(page.locator('#subscription-action-submit')).toHaveText('Confirmar alteração');
    await page.locator('#subscription-action-submit').click();
    const downgrade = await (await scheduled).json();
    expect(downgrade).toMatchObject({ status: 'agendada', proration_amount: 0 });
    await reopened;
    await expect(page.locator('#subscription-message')).toContainText('Alteração agendada para o fim da vigência atual.');
    let current = (await api(page, 'GET', `/backoffice/subscriptions/${subscriptionId}`)).body;
    expect(current.status).toBe('ativa');
    expect(current.history[0]).toMatchObject({ type: 'downgrade', status: 'agendada' });
    // A redução vale a partir do fim da vigência atual, sem cobrança proporcional.
    expect(current.history[0].effective_at).toBe(current.current_period_ends_at);
    expect(Number(current.history[0].after_snapshot.amount)).toBeCloseTo(quote.target.amount, 2);
    await expect(page.locator('#subscription-detail-history')).toContainText('Redução de plano ou módulos');
    await expect(page.locator('#subscription-action option[value="downgrade"]')).toHaveJSProperty('disabled', true);
    await expect(page.locator('#subscription-action option[value="cancelar_alteracao"]')).toHaveJSProperty('disabled', false);

    // Desfaz a redução.
    await chooseAction(page, 'cancelar_alteracao', 'Cliente decidiu manter a gestão de tarefas.');
    expect(await reviewAndConfirm(page, subscriptionId, 'DELETE')).toMatchObject({ message: 'Alteração pendente cancelada. A composição contratada foi mantida.' });
    current = (await api(page, 'GET', `/backoffice/subscriptions/${subscriptionId}`)).body;
    expect(current.status).toBe('ativa');
    expect(current.history[0]).toMatchObject({ type: 'downgrade', status: 'cancelada' });
    expect(current.items).toHaveLength(3);
    await expect(page.locator('#subscription-action option[value="cancelar_alteracao"]')).toHaveJSProperty('disabled', true);

    // Cancelamento agendado para o fim da vigência.
    await chooseAction(page, 'cancelamento', 'Encerramento solicitado pelo cliente.');
    expect(await reviewAndConfirm(page, subscriptionId, 'PATCH')).toMatchObject({ status: 'agendada' });
    current = (await api(page, 'GET', `/backoffice/subscriptions/${subscriptionId}`)).body;
    expect(current.status).toBe('cancelamento_agendado');
    expect(current.cancel_at).toBeTruthy();
    expect(current.cancel_at).toBe(current.current_period_ends_at);
    await expect(page.locator('#subscription-detail-summary')).toContainText('Cancelamento agendado');

    // Desfaz o cancelamento: a assinatura volta a ativa, sem data de cancelamento.
    await chooseAction(page, 'cancelar_alteracao', 'Cliente desistiu do cancelamento.');
    await reviewAndConfirm(page, subscriptionId, 'DELETE');
    current = (await api(page, 'GET', `/backoffice/subscriptions/${subscriptionId}`)).body;
    expect(current).toMatchObject({ status: 'ativa', cancel_at: null });
    expect(current.history.filter((change) => ['agendada', 'aguardando_pagamento'].includes(change.status))).toHaveLength(0);
    await expect(page.locator('#subscription-detail-summary')).toContainText('Ativa');
    await context.close();
});
