import { expect, test } from '@playwright/test';
import { authorization, mockApi, signedIn, type Replies } from './support';

const rule = {
  id: 'rule-1', parentTypeCode: 'expedition', parentTypeName: 'Expedição', childTypeCode: 'task', childTypeName: 'Tarefa',
  relationshipCode: 'contains_task', minChildren: 0, maxChildren: null,
};
const manager: Replies = {
  ...signedIn,
  'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: [...authorization.permissions, 'work.catalog.manage'] } },
  'GET /workspaces/space/hierarchy-rules': { status: 200, body: [rule] },
};

test('hides the hierarchy from profiles that do not manage the catalog', async ({ page }) => {
  const calls = await mockApi(page, signedIn);
  await page.goto('/hierarchy');

  await expect(page.getByRole('heading', { name: 'Sem permissão para ver a hierarquia' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Hierarquia de tipos' })).toHaveCount(0);
  expect(calls.some((call) => call.key.includes('hierarchy-rules'))).toBe(false);
});

test('shows the predefined rules and saves new limits', async ({ page }) => {
  const calls = await mockApi(page, {
    ...manager,
    'PATCH /workspaces/space/hierarchy-rules/rule-1': { status: 204 },
  });
  await page.goto('/hierarchy');

  await expect(page.getByRole('link', { name: 'Hierarquia de tipos' })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('cell', { name: 'Expedição', exact: true })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Sem limite', exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Editar limites: Expedição contém Tarefa' }).click();
  const form = page.getByRole('form', { name: 'Editar limites de Expedição para Tarefa' });
  await form.getByLabel('Mínimo de tarefa').fill('1');
  await form.getByLabel('Máximo de tarefa').fill('5');
  await form.getByRole('button', { name: 'Salvar limites' }).click();

  await expect(page.getByRole('form', { name: 'Editar limites de Expedição para Tarefa' })).toHaveCount(0);
  expect(calls.find((call) => call.key === 'PATCH /workspaces/space/hierarchy-rules/rule-1')).toMatchObject({
    body: { minChildren: 1, maxChildren: 5 }, csrf: 'csrf-synthetic',
  });
});

test('refuses a limit that would leave existing items outside the rule', async ({ page }) => {
  await mockApi(page, {
    ...manager,
    'PATCH /workspaces/space/hierarchy-rules/rule-1': { status: 409, body: { error: 'hierarchy_rule_breaks_existing_items' } },
  });
  await page.goto('/hierarchy');

  await page.getByRole('button', { name: 'Editar limites: Expedição contém Tarefa' }).click();
  const form = page.getByRole('form', { name: 'Editar limites de Expedição para Tarefa' });
  await form.getByLabel('Máximo de tarefa').fill('2');
  await form.getByRole('button', { name: 'Salvar limites' }).click();

  await expect(page.locator('p.tasks-alert')).toContainText('Há itens existentes que ficariam fora dos novos limites');
  await expect(form).toBeVisible();
});

test('rejects a minimum above the maximum before calling the API', async ({ page }) => {
  const calls = await mockApi(page, manager);
  await page.goto('/hierarchy');

  await page.getByRole('button', { name: 'Editar limites: Expedição contém Tarefa' }).click();
  const form = page.getByRole('form', { name: 'Editar limites de Expedição para Tarefa' });
  await form.getByLabel('Mínimo de tarefa').fill('4');
  await form.getByLabel('Máximo de tarefa').fill('2');
  await form.getByRole('button', { name: 'Salvar limites' }).click();

  await expect(page.locator('p.tasks-alert')).toContainText('O mínimo não pode ser maior que o máximo.');
  expect(calls.some((call) => call.key.startsWith('PATCH /workspaces/space/hierarchy-rules'))).toBe(false);
});
