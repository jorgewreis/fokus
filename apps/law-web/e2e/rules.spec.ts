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

const second = { id: 'type-order', name: 'Expedir alvará' };
const withTypes: Replies = {
  ...lead,
  'GET /workspaces/space/allocation-rules': { status: 200, body: { taskTypes: [rule.taskType, second], rules: [rule] } },
  'GET /workspaces/space/members': { status: 200, body: [
    { subject: 'server-synthetic', displayName: 'Servidora Sintética', role: 'server' },
    { subject: 'server-two', displayName: 'Servidor Dois', role: 'server' },
  ] },
  'GET /workspaces/space/assignment-candidates': { status: 200, body: [
    { subject: 'server-synthetic', displayName: 'Servidora Sintética', role: 'server', openTasks: 4 },
    { subject: 'server-two', displayName: 'Servidor Dois', role: 'server', openTasks: 1 },
  ] },
  'GET /workspaces/space/allocation-rules/rule-1/history': { status: 200, body: [{
    action: 'created', actor: { subject: 'lead-synthetic', displayName: 'Chefia Sintética' }, occurredAt: '2026-12-01T12:00:00.000Z',
    rule: { criterion: 'user', assigneeSubject: 'server-synthetic', role: null, active: true },
  }] },
};

test('summarises the coverage and shows who would be considered for a role', async ({ page }) => {
  await mockApi(page, withTypes);
  await page.goto('/rules');
  await expect(page.getByRole('link', { name: 'Regras de alocação' })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByText('1 tipo de tarefa não tem regra ativa de 2')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Resumo das regras' })).toContainText('Regras ativas1de 2');
  await expect(page.getByRole('region', { name: 'Histórico da regra' })).toContainText('Criada por Chefia Sintética');
  await page.getByRole('button', { name: /^Expedir alvará/ }).click();
  await page.getByLabel('Critério').selectOption('role');
  await page.getByRole('combobox', { name: 'Função', exact: true }).selectOption('server');
  const who = page.getByRole('region', { name: 'Quem seria considerado' });
  await expect(who).toContainText('Servidora Sintética');
  await expect(who).toContainText('Servidor Dois');
  const people = who.getByRole('listitem');
  await expect(people.first()).toContainText('Servidor Dois');
  await expect(people.first()).toContainText('1 · indicada');
  await expect(people.nth(1)).toContainText('Servidora Sintética');
  await expect(people.nth(1)).toContainText('4');
});

test('creates a rule by role, refused when one is already active', async ({ page }) => {
  const calls = await mockApi(page, {
    ...withTypes,
    'POST /workspaces/space/allocation-rules': { status: 409, body: { error: 'allocation_rule_already_active' } },
  });
  await page.goto('/rules');
  await page.getByRole('button', { name: /^Expedir alvará/ }).click();
  const form = page.getByRole('form', { name: 'Nova regra' });
  await form.getByLabel('Critério').selectOption('role');
  await form.getByRole('combobox', { name: 'Função', exact: true }).selectOption('server');
  await form.getByRole('button', { name: 'Criar regra' }).click();
  await expect(page.getByText('Já existe uma regra ativa para este tipo de tarefa.')).toBeVisible();
  expect(calls.find((call) => call.key === 'POST /workspaces/space/allocation-rules')?.body)
    .toEqual({ taskTypeId: 'type-order', criterion: 'role', role: 'server' });
});

test('edits and deactivates an existing rule from its menu', async ({ page }) => {
  const calls = await mockApi(page, {
    ...withTypes,
    'PUT /workspaces/space/allocation-rules/rule-1': { status: 200, body: rule },
    'PUT /workspaces/space/allocation-rules/rule-1/status': { status: 200, body: { ...rule, active: false } },
  });
  await page.goto('/rules');
  const form = page.getByRole('form', { name: 'Editar regra' });
  await expect(form.getByRole('button', { name: 'Salvar alteração' })).toBeDisabled();
  await form.getByLabel('Critério').selectOption('role');
  await form.getByRole('combobox', { name: 'Função', exact: true }).selectOption('lead');
  await form.getByRole('button', { name: 'Salvar alteração' }).click();
  await expect.poll(() => calls.find((call) => call.key === 'PUT /workspaces/space/allocation-rules/rule-1')?.body)
    .toEqual({ taskTypeId: 'type-task', criterion: 'role', role: 'lead' });
  await page.getByRole('button', { name: 'Ações da regra de Tarefa' }).click();
  await page.getByRole('menuitem', { name: 'Desativar regra' }).click();
  await expect.poll(() => calls.find((call) => call.key === 'PUT /workspaces/space/allocation-rules/rule-1/status')?.body).toEqual({ active: false });
});
