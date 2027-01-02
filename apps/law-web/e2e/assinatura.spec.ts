import { expect, test } from '@playwright/test';
import { mockApi, signedIn, type Replies } from './support';

// REI-721: tela Assinatura (consulta do administrador).
const administrator = { role: 'administrator' as const, moduleEnabled: true, substitute: false, permissions: ['work.read', 'profiles.read', 'subscription.read'], policies: {} };
const portalUrl = 'https://portal.synthetic.test/portal/fokus-law';

function replies(summary: object): Replies {
  return { ...signedIn, 'GET /auth/authorization': { status: 200, body: administrator }, 'GET /unit/summary': { status: 200, body: summary } };
}

test.beforeEach(async ({ page }) => { await page.clock.setFixedTime(new Date('2026-12-11T12:00:00-03:00')); });

test('shows the plan, the validity warning and the modules with the portal shortcut', async ({ page }) => {
  await mockApi(page, replies({
    synced: true, syncedAt: '2026-12-11T12:00:00.000Z', portalUrl,
    subscription: {
      planCode: 'basico', planName: 'Plano sintético', status: 'active', startedOn: '2026-01-01', validUntil: '2026-12-31', graceUntil: null,
      modules: [{ code: 'processos', name: 'Processos', status: 'active', validUntil: '2026-12-31' }, { code: 'reus', name: 'Réus', status: 'suspended', validUntil: null }],
    },
  }));
  await page.goto('/sistema/assinatura');

  await expect(page.getByRole('heading', { name: 'Assinatura', exact: true })).toBeVisible();
  await expect(page.getByText('Plano sintético')).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'vence em 20 dias (31/12/2026)' })).toBeVisible();
  await expect(page.getByRole('listitem').filter({ hasText: 'Processos' })).toContainText('Ativo');
  await expect(page.getByRole('listitem').filter({ hasText: 'Réus' })).toContainText('Suspenso');
  await expect(page.getByRole('link', { name: 'Gerenciar no portal' })).toHaveAttribute('href', `${portalUrl}/assinatura`);
});

test('explains the situation when the portal has not sent anything yet', async ({ page }) => {
  await mockApi(page, replies({ synced: false, syncedAt: null, portalUrl }));
  await page.goto('/sistema/assinatura');

  await expect(page.getByText('O portal ainda não enviou os dados da assinatura desta unidade.')).toBeVisible();
});

test('shows the WhatsApp credits only to a unit that already received some', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const summary = { synced: false, syncedAt: null, portalUrl };
  const credits = { sending: false, balance: 88, granted: 100, nextExpiry: null, usedLast30Days: 12, entries: [
    ...Array.from({ length: 9 }, (_, index) => ({ day: `2026-12-${String(10 - index).padStart(2, '0')}`, kind: 'use', amount: index === 0 ? 4 : 1 })),
    { day: '2026-12-01', kind: 'courtesy', amount: 100 }] };
  await mockApi(page, { ...replies(summary), 'GET /unit/message-credits': { status: 200, body: credits } });
  await page.goto('/sistema/assinatura');
  const card = page.getByRole('region', { name: 'Créditos do WhatsApp' });
  await expect(card).toContainText('88 créditos');
  await expect(card).toContainText('O envio pelo WhatsApp ainda não está ligado: o saldo fica guardado.');
  await expect(card.getByRole('listitem').first()).toContainText('4 mensagens enviadas');
  await expect(card.getByRole('listitem')).toHaveCount(8);
  await card.getByRole('button', { name: 'Mostrar todo o extrato' }).click();
  await expect(card.getByRole('listitem').last()).toContainText('Cortesia do Fokus');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  await mockApi(page, { ...replies(summary), 'GET /unit/message-credits': { status: 200, body: { ...credits, balance: 0, granted: 0, usedLast30Days: 0, entries: [] } } });
  await page.reload();
  await expect(page.getByText('O portal ainda não enviou')).toBeVisible();
  await expect(card).toHaveCount(0);
});

test('shows what was bought, returned and expired in the statement', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const summary = { synced: false, syncedAt: null, portalUrl };
  const credits = { sending: true, balance: 0, granted: 0, nextExpiry: null, usedLast30Days: 0, entries: [] };
  const mock = (body: object) => mockApi(page, { ...replies(summary), 'GET /unit/message-credits': { status: 200, body } });
  await mock({ ...credits, balance: 620, granted: 1200, nextExpiry: { day: '2027-04-02', amount: 200 }, entries: [
    { day: '2027-01-05', kind: 'refund', amount: 380 }, { day: '2027-01-04', kind: 'expired', amount: 80 }, { day: '2027-01-03', kind: 'monthly', amount: 200 }, { day: '2027-01-02', kind: 'top_up', amount: 500 }] });
  await page.goto('/sistema/assinatura');
  const card = page.getByRole('region', { name: 'Créditos do WhatsApp' });
  await expect(card).toContainText('200 créditos em 02/04/2027');
  await expect(card.getByRole('listitem')).toHaveText([/Compra devolvida.*−380/, /Créditos vencidos.*−80/, /Pacote mensal.*\+200/, /Recarga avulsa.*\+500/]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  // Com o envio ligado, a unidade sem crédito também vê o saldo.
  await mock(credits);
  await page.reload();
  await expect(card).toContainText('Sem saldo, os avisos continuam no sino e no e-mail.');
});

// Jorge, 02/01/2027: a compra é dentro do Law, e só o pagamento sai para o Mercado Pago.
const at = '2027-01-02T12:00:00.000Z';
const order = { id: 'LCO-01ARZ3NDEKTSV4RRFFQ69G5FAV', kind: 'top_up', credits: 500, amount: 50, status: 'pago', createdAt: at, paidAt: at, expiresAt: '2028-01-02T12:00:00.000Z', checkoutUrl: null, refundable: true, refundAmount: null };
const closedSales = { open: false, refundDays: 7, topUpMonths: 12, monthlyMonths: 3, sizes: [{ credits: 200, amount: 20 }, { credits: 500, amount: 50 }, { credits: 1000, amount: 100 }], monthlyRefusal: null, pack: null as null | { credits: number; amount: number }, orders: [] as object[] };

test('buys credits, changes the monthly pack and returns a purchase without leaving the Law', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  let sales = { ...closedSales, open: true, orders: [{ ...order, id: 'LCO-01ARZ3NDEKTSV4RRFFQ69G5FAW', credits: 1000, amount: 100, status: 'aguardando_pagamento', paidAt: null, expiresAt: null, refundable: false, checkoutUrl: 'https://pagamento.test/aberto' }, order] as object[] };
  let failing = true;
  const calls = await mockApi(page, { ...replies({ synced: false, syncedAt: null, portalUrl }),
    'GET /unit/message-credits': { status: 200, body: { sending: false, balance: 380, granted: 500, nextExpiry: null, usedLast30Days: 120, entries: [] } },
    'GET /unit/message-credits/sales': () => ({ status: 200, body: sales }),
    'POST /unit/message-credits/orders': () => {
      if (failing) { failing = false; return { status: 409, body: { error: 'cloud_refused', reason: 'A venda de créditos ainda não está aberta.' } }; }
      return { status: 200, body: { checkoutUrl: 'https://pagamento.test/novo' } };
    },
    'PUT /unit/message-credits/pack': (_url, body) => { const { credits } = body as { credits: number | null }; sales = { ...sales, pack: credits ? { credits, amount: credits / 10 } : null }; return { status: 200, body: { confirmed: true, sales } }; },
    [`POST /unit/message-credits/orders/${order.id}/refund`]: () => { sales = { ...sales, orders: [{ ...order, status: 'devolvido', refundable: false, refundAmount: 38 }] }; return { status: 200, body: { result: 'refunded', amount: 38, credits: 380, sales } }; } });
  await page.route('https://pagamento.test/**', (route) => route.fulfill({ contentType: 'text/html', body: '<h1>Mercado Pago</h1>' }));
  await page.goto('/sistema/assinatura?creditos=pago');
  const card = page.getByRole('region', { name: 'Compra de créditos' });
  await expect(card.getByRole('status')).toContainText('Pagamento recebido.');
  await expect(card.getByRole('status')).toBeFocused();
  expect(new URL(page.url()).search).toBe('');
  await expect(card.getByRole('link', { name: 'Continuar pagamento' })).toHaveAttribute('href', 'https://pagamento.test/aberto');
  await expect(card.getByRole('listitem').last()).toContainText('vale até 02/01/2028');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  if (process.env.SALES_SHOTS) await card.screenshot({ path: `${process.env.SALES_SHOTS}/compra.png` });

  await card.getByLabel('Pacote mensal').selectOption('200');
  await card.getByRole('button', { name: 'Salvar pacote' }).click();
  await page.getByRole('button', { name: 'Contratar', exact: true }).click();
  await expect(card.getByRole('status')).toContainText('Pacote mensal contratado.');
  expect(calls.find((call) => call.key === 'PUT /unit/message-credits/pack')?.body).toEqual({ credits: 200 });
  await expect(card.getByRole('button', { name: 'Salvar pacote' })).toBeDisabled();
  await card.getByLabel('Pacote mensal').selectOption('');
  await card.getByRole('button', { name: 'Salvar pacote' }).click();
  await page.getByRole('button', { name: 'Encerrar', exact: true }).click();
  await expect(card.getByRole('status')).toContainText('A próxima fatura já vem sem ele.');

  await card.getByRole('button', { name: /^Devolver a compra de 500 créditos/ }).click();
  await page.getByRole('button', { name: 'Devolver créditos' }).click();
  await expect(card.getByRole('status')).toContainText('o valor de 380 créditos sem uso.');

  await card.getByLabel('Recarga avulsa').selectOption('500');
  await card.getByRole('button', { name: 'Comprar créditos' }).click();
  await expect(card.getByRole('alert')).toHaveText('A venda de créditos ainda não está aberta.');
  await card.getByRole('button', { name: 'Comprar créditos' }).click();
  await expect(page.getByRole('heading', { name: 'Mercado Pago' })).toBeVisible();
  const asked = calls.filter((call) => call.key === 'POST /unit/message-credits/orders').map((call) => call.body as { credits: number; requestId: string });
  expect(asked.map((body) => body.credits)).toEqual([500, 500]);
  // Repetir depois da falha é o mesmo pedido: nunca dois pagamentos.
  expect(asked[0]!.requestId).toBe(asked[1]!.requestId);
});

test('hides the purchase while it is closed, and keeps the plan when it cannot load', async ({ page }) => {
  for (const reply of [{ status: 200, body: closedSales }, { status: 502, body: { error: 'cloud_unavailable' } }]) {
    await mockApi(page, { ...replies({ synced: false, syncedAt: null, portalUrl }), 'GET /unit/message-credits/sales': reply });
    await page.goto('/sistema/assinatura');
    await expect(page.getByText('O portal ainda não enviou')).toBeVisible();
    await expect(page.getByRole('region', { name: 'Compra de créditos' })).toHaveCount(0);
  }
});
