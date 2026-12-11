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
