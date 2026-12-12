import { expect, test } from '@playwright/test';
import { mockApi, signedIn, type Replies } from './support';

// REI-724: o módulo Sistema por perfil. Cada perfil só vê o que pode abrir e o motivo do afastamento nunca chega a quem não é da chefia.
const base = { moduleEnabled: true, substitute: false, policies: {} };
const server = { ...base, role: 'server' as const, permissions: ['work.read'] };
const lead = { ...base, role: 'lead' as const, permissions: ['work.read', 'profiles.read', 'audit.read', 'agenda.manage', 'absences.manage'] };
const administrator = { ...base, role: 'administrator' as const, permissions: ['work.read', 'profiles.read', 'audit.read', 'agenda.manage', 'subscription.read', 'unit.policies.manage'] };

const summary = { synced: true, syncedAt: '2026-12-11T12:00:00.000Z', portalUrl: 'https://portal.synthetic.test/portal/fokus-law', unit: { name: 'Vara sintética', publicName: null, organizationName: 'Órgão', document: null, address: null, city: 'Ilhéus', contact: null }, availability: null };
const anonymous = { id: 'a1', subject: 'maria', displayName: 'Maria Sintética', startsOn: '2026-12-10', endsOn: '2026-12-14' };

function replies(authorization: object): Replies {
  return {
    ...signedIn,
    'GET /auth/authorization': { status: 200, body: authorization },
    'GET /unit/summary': { status: 200, body: summary },
    'GET /unit/policies': { status: 200, body: { policies: [], canManage: false } },
    'GET /agenda/events': { status: 200, body: [] },
    'GET /agenda/absences': { status: 200, body: [anonymous] },
    'GET /agenda/absent': { status: 200, body: [anonymous] },
    'GET /authorization/members': { status: 200, body: [] },
  };
}

const cases = [
  { name: 'servidor', authorization: server, links: ['Agenda', 'Unidade'], hidden: ['Usuários', 'Perfis', 'Assinatura', 'Auditoria'] },
  { name: 'chefia', authorization: lead, links: ['Usuários', 'Perfis', 'Agenda', 'Unidade', 'Auditoria'], hidden: ['Assinatura'] },
  { name: 'administrador', authorization: administrator, links: ['Usuários', 'Perfis', 'Agenda', 'Unidade', 'Assinatura', 'Auditoria'], hidden: [] },
];

for (const item of cases) {
  test(`shows to the ${item.name} only the Sistema links that the profile can open`, async ({ page }) => {
    await mockApi(page, replies(item.authorization));
    await page.goto('/sistema/agenda');
    const menu = page.getByRole('navigation', { name: 'Navegação principal' });
    for (const label of item.links) await expect(menu.getByRole('link', { name: label, exact: true })).toBeVisible();
    for (const label of item.hidden) await expect(menu.getByRole('link', { name: label, exact: true })).toHaveCount(0);
  });
}

test('never sends the absence reason to a reader and offers no edit control', async ({ page }) => {
  await mockApi(page, replies(server));
  await page.goto('/sistema/agenda');
  await expect(page.getByRole('region', { name: 'Aviso de afastamentos' })).toContainText('Maria Sintética');
  await expect(page.locator('body')).not.toContainText(/Motivo|Licença|Observação/);
  for (const name of ['Novo evento', 'Novo afastamento']) await expect(page.getByRole('button', { name })).toHaveCount(0);
});

test('lets the lead edit the agenda and the administrator only consult it', async ({ page }) => {
  await mockApi(page, replies(lead));
  await page.goto('/sistema/agenda');
  await expect(page.getByRole('button', { name: 'Novo afastamento' })).toBeVisible();

  const other = await page.context().newPage();
  await mockApi(other, replies(administrator));
  await other.goto('/sistema/agenda');
  await expect(other.getByRole('button', { name: 'Novo evento' })).toBeVisible();
  await expect(other.getByRole('button', { name: 'Novo afastamento' })).toHaveCount(0);
});

test('is operable by keyboard with labelled controls on a narrow screen', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await mockApi(page, replies(lead));
  await page.goto('/sistema/agenda');
  await expect(page.getByRole('heading', { name: 'Agenda', exact: true })).toBeVisible();
  await page.keyboard.press('Tab');
  const focused = await page.evaluate(() => document.activeElement?.tagName ?? '');
  expect(['A', 'BUTTON']).toContain(focused);
  const unlabeled = await page.locator('button:visible').evaluateAll((nodes) => nodes.filter((node) => !(node.textContent?.trim() || node.getAttribute('aria-label'))).length);
  expect(unlabeled).toBe(0);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  expect(overflow).toBe(false);
});
