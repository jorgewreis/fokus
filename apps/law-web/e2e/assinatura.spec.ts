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

test('shows what was bought, returned and expired, and sends the purchase to the portal', async ({ page }) => {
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
  await expect(card.getByRole('link', { name: 'Comprar no portal' })).toHaveAttribute('href', `${portalUrl}/assinatura#creditos`);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  // Com o envio ligado, a unidade sem crédito também vê onde comprar.
  await mock(credits);
  await page.reload();
  await expect(card.getByRole('link', { name: 'Comprar no portal' })).toBeVisible();
  await expect(card).toContainText('Sem saldo, os avisos continuam no sino e no e-mail.');
});
