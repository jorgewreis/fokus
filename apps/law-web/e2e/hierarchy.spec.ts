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

  // Fora do menu, a tela segue no endereço dela.
  await expect(page.getByRole('link', { name: 'Hierarquia de tipos' })).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Mapa da hierarquia' }).getByText('Expedição', { exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Mapa da hierarquia' }).getByText('0 a ∞')).toBeVisible();
  await expect(page.getByText('Nenhuma regra impõe mínimo ou máximo')).toBeVisible();

  await page.getByRole('button', { name: 'Editar limites: Expedição contém Tarefa' }).click();
  const form = page.getByRole('form', { name: 'Editar limites de Expedição para Tarefa' });
  await form.getByLabel('Mínimo de tarefa', { exact: true }).fill('1');
  await form.getByLabel('Máximo de tarefa', { exact: true }).fill('5');
  await form.getByRole('button', { name: 'Salvar limites' }).click();

  await expect.poll(() => calls.find((call) => call.key === 'PATCH /workspaces/space/hierarchy-rules/rule-1')).toMatchObject({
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
  await form.getByLabel('Máximo de tarefa', { exact: true }).fill('2');
  await form.getByRole('button', { name: 'Salvar limites' }).click();

  await expect(page.locator('p.tasks-alert')).toContainText('Há itens existentes que ficariam fora dos novos limites');
  await expect(form).toBeVisible();
});

test('rejects a minimum above the maximum before calling the API', async ({ page }) => {
  const calls = await mockApi(page, manager);
  await page.goto('/hierarchy');

  await page.getByRole('button', { name: 'Editar limites: Expedição contém Tarefa' }).click();
  const form = page.getByRole('form', { name: 'Editar limites de Expedição para Tarefa' });
  await form.getByLabel('Mínimo de tarefa', { exact: true }).fill('4');
  await form.getByLabel('Máximo de tarefa', { exact: true }).fill('2');
  await form.getByRole('button', { name: 'Salvar limites' }).click();

  await expect(page.locator('p.tasks-alert')).toContainText('O mínimo não pode ser maior que o máximo.');
  expect(calls.some((call) => call.key.startsWith('PATCH /workspaces/space/hierarchy-rules'))).toBe(false);
});

test('lists the hierarchy of the workspace chosen and saves in that workspace', async ({ page }) => {
  const second = { id: 'space-2', code: 'gestao-expedicoes-2', name: 'Gestão de Expedições Anexa' };
  const otherRule = { ...rule, id: 'rule-2', parentTypeName: 'Diligência', childTypeName: 'Tarefa', minChildren: 2, maxChildren: 3 };
  const calls = await mockApi(page, {
    ...manager,
    'GET /workspaces': { status: 200, body: [{ id: 'space', code: 'gestao-expedicoes', name: 'Gestão de Expedições' }, second] },
    'GET /workspaces/space-2/hierarchy-rules': { status: 200, body: [otherRule] },
    'PATCH /workspaces/space-2/hierarchy-rules/rule-2': { status: 204 },
  });
  await page.goto('/hierarchy');

  const map = page.getByRole('region', { name: 'Mapa da hierarquia' });
  await expect(map.getByText('Expedição', { exact: true })).toBeVisible();
  await page.getByLabel('Espaço de trabalho').selectOption('space-2');
  await expect(map.getByText('Diligência', { exact: true })).toBeVisible();
  await expect(map.getByText('Expedição', { exact: true })).toHaveCount(0);

  await page.getByRole('button', { name: 'Editar limites: Diligência contém Tarefa' }).click();
  const form = page.getByRole('form', { name: 'Editar limites de Diligência para Tarefa' });
  await form.getByLabel('Máximo de tarefa', { exact: true }).fill('4');
  await form.getByRole('button', { name: 'Salvar limites' }).click();

  await expect.poll(() => calls.find((call) => call.key === 'PATCH /workspaces/space-2/hierarchy-rules/rule-2')).toMatchObject({
    body: { minChildren: 2, maxChildren: 4 },
  });
});

test('summarises the rules, steps the limits and shows the accepted range', async ({ page }) => {
  const second = { ...rule, id: 'rule-2', parentTypeCode: 'determination', parentTypeName: 'Determinação', minChildren: 1, maxChildren: 10 };
  const calls = await mockApi(page, { ...manager, 'GET /workspaces/space/hierarchy-rules': { status: 200, body: [rule, second] },
    'PATCH /workspaces/space/hierarchy-rules/rule-2': { status: 204 } });
  await page.goto('/hierarchy');

  await expect(page.getByText(/Determinação exige no mínimo 1 item do tipo Tarefa; Determinação aceita no máximo 10 itens do tipo Tarefa\./)).toBeVisible();
  await page.getByRole('button', { name: 'Editar limites: Determinação contém Tarefa' }).click();
  await page.getByRole('button', { name: 'Aumentar máximo de tarefa' }).click();
  await expect(page.getByText('Faixa aceita: 1 a 11 itens do tipo Tarefa')).toBeVisible();
  await page.getByRole('button', { name: 'Sem limite', exact: true }).click();
  await expect(page.getByText('Faixa aceita: 1 a sem limite itens do tipo Tarefa')).toBeVisible();
  await page.getByRole('button', { name: 'Salvar limites' }).click();
  await expect.poll(() => calls.find((call) => call.key === 'PATCH /workspaces/space/hierarchy-rules/rule-2')?.body).toEqual({ minChildren: 1, maxChildren: null });
});
