import { expect, test } from '@playwright/test';
import { mockApi, signedIn, type Replies } from './support';

// REI-720: tela Unidade (dados do Cloud para consulta e políticas da unidade).
const reader = { role: 'server' as const, moduleEnabled: true, substitute: false, permissions: ['work.read'], policies: {} };
const manager = { role: 'administrator' as const, moduleEnabled: true, substitute: false, permissions: ['work.read', 'profiles.read', 'unit.policies.manage'], policies: {} };

const summary = {
  synced: true, syncedAt: '2026-12-11T12:00:00.000Z', portalUrl: 'https://portal.synthetic.test/portal/fokus-law',
  unit: { name: 'Vara sintética', publicName: null, organizationName: 'Órgão sintético', document: null, address: null, city: 'Ilhéus', contact: null },
};
const catalog = [
  { code: 'assignment_changes_enabled', name: 'Permitir trocar o responsável da tarefa', description: 'Texto sintético 1.', enabled: true },
  { code: 'assignments_require_confirmation', name: 'Exigir confirmação ao trocar o responsável', description: 'Texto sintético 2.', enabled: false },
  { code: 'substitute_assignment_enabled', name: 'Substituto pode distribuir tarefas', description: 'Texto sintético 3.', enabled: true },
];

function replies(authorization: object, canManage: boolean): Replies {
  let policies = catalog;
  return {
    ...signedIn,
    'GET /auth/authorization': { status: 200, body: authorization },
    'GET /unit/summary': { status: 200, body: summary },
    'GET /unit/policies': () => ({ status: 200, body: { policies, canManage } }),
    'PUT /unit/policies/assignments_require_confirmation': (_url, body) => {
      policies = policies.map((item) => item.code === 'assignments_require_confirmation' ? { ...item, enabled: (body as { enabled: boolean }).enabled } : item);
      return { status: 200, body: { policies, canManage } };
    },
  };
}

test('shows the unit data and the policies, read only for a reader', async ({ page }) => {
  await mockApi(page, replies(reader, false));
  await page.goto('/sistema/unidade');

  await expect(page.getByRole('heading', { name: 'Unidade', exact: true })).toBeVisible();
  await expect(page.getByText('Vara sintética')).toBeVisible();
  await expect(page.getByText('Ilhéus')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Gerenciar no portal' })).toHaveAttribute('href', 'https://portal.synthetic.test/portal/fokus-law/empresa');
  await expect(page.getByText('Somente quem gerencia as políticas da unidade pode alterá-las.')).toBeVisible();
  for (const policy of catalog) await expect(page.getByRole('switch', { name: policy.name })).toBeDisabled();
});

test('lets the manager turn a policy on', async ({ page }) => {
  const calls = await mockApi(page, replies(manager, true));
  await page.goto('/sistema/unidade');

  const toggle = page.getByRole('switch', { name: 'Exigir confirmação ao trocar o responsável' });
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByRole('status').filter({ hasText: 'registrada na auditoria' })).toBeVisible();
  expect(calls.find((call) => call.key === 'PUT /unit/policies/assignments_require_confirmation')?.body).toEqual({ enabled: true });
});
