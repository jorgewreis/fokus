import { expect, test } from '@playwright/test';
import { authorization, mockApi, signedIn, type Replies } from './support';

const rule = {
  id: 'rule-1', taskType: { id: 'type-task', name: 'Tarefa' }, criterion: 'user' as const,
  assignee: { subject: 'server-synthetic', displayName: 'Servidora Sintética' }, role: null, active: true, updatedAt: '2026-12-01T12:00:00.000Z',
};
const lead: Replies = {
  ...signedIn,
  'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: [...authorization.permissions, 'work.catalog.manage'] } },
  'GET /workspaces/space/allocation-rules': { status: 200, body: { taskTypes: [rule.taskType], rules: [rule] } },
};

test('hides the rules from profiles that do not manage the catalog', async ({ page }) => {
  const calls = await mockApi(page, signedIn);
  await page.goto('/rules');

  await expect(page.getByRole('heading', { name: 'Sem permissão para ver as regras' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Regras de alocação' })).toHaveCount(0);
  expect(calls.some((call) => call.key.includes('allocation-rules'))).toBe(false);
});

test('creates a rule by role, deactivates one and shows its history', async ({ page }) => {
  const calls = await mockApi(page, {
    ...lead,
    'POST /workspaces/space/allocation-rules': { status: 409, body: { error: 'allocation_rule_already_active' } },
    'PUT /workspaces/space/allocation-rules/rule-1/status': { status: 200, body: { ...rule, active: false } },
    'GET /workspaces/space/allocation-rules/rule-1/history': { status: 200, body: [{
      action: 'created', actor: { subject: 'lead-synthetic', displayName: 'Chefia Sintética' }, occurredAt: '2026-12-01T12:00:00.000Z',
      rule: { criterion: 'user', assigneeSubject: 'server-synthetic', role: null, active: true },
    }] },
  });
  await page.goto('/rules');
  await expect(page.getByRole('link', { name: 'Regras de alocação' })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('cell', { name: 'Pessoa: Servidora Sintética', exact: true })).toBeVisible();

  const form = page.getByRole('form', { name: 'Nova regra' });
  await form.getByLabel('Tipo de tarefa').selectOption('type-task');
  await form.getByLabel('Critério').selectOption('role');
  await form.getByRole('combobox', { name: 'Função', exact: true }).selectOption('server');
  await form.getByRole('button', { name: 'Criar regra' }).click();
  await expect(page.getByText('Já existe uma regra ativa para este tipo de tarefa.')).toBeVisible();
  expect(calls.find((call) => call.key === 'POST /workspaces/space/allocation-rules')?.body)
    .toEqual({ taskTypeId: 'type-task', criterion: 'role', role: 'server' });

  await page.getByRole('button', { name: /^Histórico da regra/ }).click();
  await expect(page.getByText(/Criada por Chefia Sintética/)).toBeVisible();

  await page.getByRole('button', { name: /^Desativar regra/ }).click();
  await expect.poll(() => calls.find((call) => call.key === 'PUT /workspaces/space/allocation-rules/rule-1/status')?.body).toEqual({ active: false });
});
