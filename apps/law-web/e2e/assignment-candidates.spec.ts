import { expect, test } from '@playwright/test';
import { authorization, mockApi, signedIn } from './support';

const historical = [
  { subject: 'eligible', displayName: 'Pessoa elegível', role: 'server' },
  { subject: 'unsafe', displayName: 'Pessoa histórica', role: 'server' },
];
const candidate = { subject: 'eligible', displayName: 'Pessoa elegível', role: 'judge' };
const permissions = [...authorization.permissions, 'work.create', 'work.catalog.manage'];
const rule = { id: 'rule-1', taskType: { id: 'type-task', name: 'Tarefa' }, criterion: 'user', assignee: { subject: 'unsafe', displayName: 'Pessoa histórica' }, role: null, active: true, updatedAt: '2026-12-01T12:00:00.000Z' };

test('usa candidatos por finalidade e preserva membros nos filtros', async ({ page }) => {
  const calls = await mockApi(page, {
    ...signedIn,
    'GET /auth/authorization': { status: 200, body: { ...authorization, permissions } },
    'GET /workspaces/space/members': { status: 200, body: historical },
    'GET /workspaces/space/assignment-candidates': { status: 200, body: [candidate] },
  });
  await page.goto('/tasks');
  await page.getByRole('button', { name: 'Filtros', exact: true }).click();
  await page.getByRole('button', { name: 'Mais filtros', exact: true }).click();
  await expect(page.getByRole('combobox', { name: 'Responsável', exact: true }).locator('option')).toContainText(['Todos', 'Pessoa elegível', 'Pessoa histórica']);
  await page.getByRole('button', { name: 'Nova', exact: true }).click();
  await page.getByRole('button', { name: 'Nova tarefa' }).click();
  const panel = page.getByRole('dialog', { name: 'Nova tarefa avulsa' });
  await panel.getByLabel('Manual', { exact: true }).check();
  await expect(panel.getByLabel('Pessoa responsável').locator('option')).toHaveText(['Escolher…', 'Pessoa elegível']);
  await expect.poll(() => calls.filter((call) => call.key.endsWith('/assignment-candidates')).map((call) => call.query).sort()).toEqual(['?purpose=creation_rule', '?purpose=manual']);
});

test('falha de candidatos não usa membros e mantém ações sem escolha de pessoa', async ({ page }) => {
  await mockApi(page, {
    ...signedIn,
    'GET /auth/authorization': { status: 200, body: { ...authorization, permissions } },
    'GET /workspaces/space/members': { status: 200, body: historical },
    'GET /workspaces/space/assignment-candidates': { status: 503 },
  });
  await page.goto('/tasks');
  await expect(page.getByRole('alert').filter({ hasText: 'Não foi possível carregar as pessoas' })).toBeVisible();
  await page.getByRole('button', { name: 'Nova', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Nova tarefa' })).toBeDisabled();
  await page.getByRole('checkbox', { name: 'Selecionar Certidão avulsa' }).check({ force: true });
  const bar = page.getByRole('region', { name: 'Ações em lote' });
  await expect(bar.getByLabel('Responsável pelas selecionadas')).toHaveCount(0);
  await expect(bar.getByRole('button', { name: /^Sortear/ })).toBeVisible();
});

test('edição de regra por pessoa exige nova seleção dentre candidatas', async ({ page }) => {
  const calls = await mockApi(page, {
    ...signedIn,
    'GET /auth/authorization': { status: 200, body: { ...authorization, permissions } },
    'GET /workspaces/space/members': { status: 200, body: historical },
    'GET /workspaces/space/assignment-candidates': { status: 200, body: [candidate] },
    'GET /workspaces/space/allocation-rules': { status: 200, body: { rules: [rule], taskTypes: [rule.taskType] } },
    'PUT /workspaces/space/allocation-rules/rule-1': { status: 200, body: rule },
  });
  await page.goto('/rules');
  await page.getByRole('button', { name: /^Editar regra/ }).click();
  const form = page.getByRole('form', { name: 'Editar regra' });
  await expect(form.getByRole('combobox', { name: 'Pessoa', exact: true })).toHaveValue('');
  await expect(form.getByRole('combobox', { name: 'Pessoa', exact: true }).locator('option')).toHaveText(['Escolher…', 'Pessoa elegível']);
  await form.getByRole('button', { name: 'Salvar alteração' }).click();
  expect(calls.some((call) => call.key === 'PUT /workspaces/space/allocation-rules/rule-1')).toBe(false);
  await form.getByRole('combobox', { name: 'Pessoa', exact: true }).selectOption('eligible');
  await form.getByRole('button', { name: 'Salvar alteração' }).click();
  await expect.poll(() => calls.find((call) => call.key === 'PUT /workspaces/space/allocation-rules/rule-1')?.body).toEqual({ taskTypeId: 'type-task', criterion: 'user', assigneeSubject: 'eligible' });
});

