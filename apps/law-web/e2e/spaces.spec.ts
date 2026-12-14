import { expect, test } from '@playwright/test';
import { authorization, mockApi, signedIn, type Replies } from './support';

const configuration = {
  version: 3,
  workflows: [{ id: 'wf', code: 'default', name: 'Fluxo padrão', transitions: [], stages: [
    { id: 's1', code: 'open', name: 'Aberta', category: 'open', position: 1, terminal: false, itemCount: 6 },
    { id: 's2', code: 'doing', name: 'Em andamento', category: 'active', position: 2, terminal: false, itemCount: 3 },
    { id: 's3', code: 'done', name: 'Concluída', category: 'completed', position: 3, terminal: true, itemCount: 1 },
  ] }],
  itemTypes: [
    { id: 't1', code: 'task', name: 'Tarefa', workflowId: 'wf', requiresAssignee: false, requiresDueDate: false, status: 'active', itemCount: 8 },
    { id: 't2', code: 'custom', name: 'Diligência', workflowId: 'wf', requiresAssignee: false, requiresDueDate: true, status: 'active', itemCount: 0 },
  ],
  customFields: [{ id: 'f1', code: 'origin', name: 'Vara de origem', fieldType: 'single_select', isRequired: false, status: 'active', options: [{ code: 'a', label: 'Primeira' }], itemTypeIds: ['t1'] }],
  versions: [
    { number: 3, action: 'renomeou', resourceType: 'etapa', resourceId: 's2', summary: {}, actorSubject: 'Chefia Sintética', createdAt: '2026-12-05T17:02:00.000Z' },
    { number: 2, action: 'incluiu', resourceType: 'etapa', resourceId: 's3', summary: {}, actorSubject: 'Chefia Sintética', createdAt: '2026-12-03T12:40:00.000Z' },
  ],
};
const replies: Replies = {
  ...signedIn,
  'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: [...authorization.permissions, 'work.catalog.manage'] } },
  'GET /workspaces': { status: 200, body: [{ id: 'space', code: 'one', name: 'Primeiro' }] },
  'GET /workspaces/space/configuration': { status: 200, body: configuration },
  'GET /workspaces/space/task-types/movements': { status: 200, body: { types: [] } },
};

test('summarises the selected stage and lists the configuration versions', async ({ page }) => {
  await mockApi(page, replies);
  await page.goto('/spaces');
  await expect(page.getByText('A etapa “Aberta” concentra 60% dos 10 itens do espaço')).toBeVisible();
  const summary = page.getByRole('region', { name: 'Resumo da seleção' });
  await expect(summary).toContainText('Itens na etapa6itens');
  await expect(summary).toContainText('60% dos 10 itens do espaço');
  await page.getByRole('button', { name: /^Em andamento/ }).click();
  await expect(summary).toContainText('Posição no fluxo2de 3');
  await expect(page.getByRole('region', { name: 'Versões da configuração' })).toContainText('Versão 3 · renomeou em etapa');
});

test('renames a stage in place', async ({ page }) => {
  const calls = await mockApi(page, replies);
  await page.goto('/spaces');
  const input = page.getByRole('textbox', { name: 'Novo nome de Aberta' });
  await input.fill('Recebida');
  await input.press('Enter');
  await expect.poll(() => calls.find((call) => call.key === 'PATCH /workspaces/space/stages/s1')?.body).toEqual({ name: 'Recebida' });
});

test('toggles a creation rule of an item type and archives only what is unused', async ({ page }) => {
  const calls = await mockApi(page, { ...replies, 'POST /workspaces/space/item-types/t2/archive': { status: 204 } });
  await page.goto('/spaces');
  await page.getByRole('button', { name: /^Diligência/ }).click();
  await page.getByRole('switch', { name: 'Exige responsável: Diligência' }).click();
  await expect.poll(() => calls.find((call) => call.key === 'PATCH /workspaces/space/item-types/t2')?.body).toEqual({ requiresAssignee: true });
  await page.getByRole('button', { name: 'Ações do tipo Diligência' }).click();
  await page.getByRole('menuitem', { name: 'Arquivar tipo' }).click();
  await expect.poll(() => calls.some((call) => call.key === 'POST /workspaces/space/item-types/t2/archive')).toBe(true);
  await page.getByRole('button', { name: /^Tarefa/ }).click();
  await page.getByRole('button', { name: 'Ações do tipo Tarefa' }).click();
  await expect(page.getByRole('menuitem', { name: /Arquivar \(tipo em uso/ })).toBeDisabled();
});

test('adds a stage from the Adicionar menu and stays read-only without the catalog permission', async ({ page }) => {
  const calls = await mockApi(page, { ...replies, 'POST /workspaces/space/workflows/wf/stages': { status: 201, body: {} } });
  await page.goto('/spaces');
  await page.getByRole('button', { name: 'Adicionar', exact: false }).click();
  await page.getByRole('menuitem', { name: 'Nova etapa' }).click();
  const form = page.getByRole('region', { name: 'Nova etapa' });
  await form.getByLabel('Código').fill('waiting');
  await form.getByLabel('Nome').fill('Aguardando');
  await form.getByRole('button', { name: 'Adicionar etapa' }).click();
  await expect.poll(() => calls.find((call) => call.key === 'POST /workspaces/space/workflows/wf/stages')?.body)
    .toEqual({ code: 'waiting', name: 'Aguardando', category: 'active' });
});

test('is read-only for profiles without the catalog permission', async ({ page }) => {
  await mockApi(page, { ...replies, 'GET /auth/authorization': { status: 200, body: authorization } });
  await page.goto('/spaces');
  await expect(page.getByText(/Somente leitura/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Adicionar', exact: false })).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: 'Novo nome de Aberta' })).toBeDisabled();
});

test('builds a completion field with an and/or condition and shows it live in the preview', async ({ page }) => {
  const calls = await mockApi(page, { ...replies, 'POST /workspaces/space/custom-fields': { status: 201, body: {} } });
  await page.goto('/spaces');
  await page.getByRole('button', { name: 'Adicionar', exact: false }).click();
  await page.getByRole('menuitem', { name: 'Novo campo personalizado' }).click();
  const form = page.getByRole('region', { name: 'Novo campo personalizado' });
  await form.getByLabel('Código', { exact: true }).fill('protocolo');
  await form.getByLabel('Nome', { exact: true }).fill('Nº do protocolo');
  await form.getByLabel('Quando pedir').selectOption('complete');
  await form.getByRole('checkbox', { name: 'Tarefa', exact: true }).check();
  await form.getByRole('button', { name: 'Condição', exact: true }).click();
  await form.getByRole('button', { name: 'Condição', exact: true }).click();
  await form.getByRole('button', { name: /^Conector e/ }).click();
  await expect(form.getByText(/Vara de origem = Primeira ou Vara de origem = Primeira/)).toBeVisible();

  const preview = page.getByLabel('Prévia de Concluir tarefa');
  await expect(preview.getByText('Nº do protocolo · oculto pela condição')).toBeVisible();
  await preview.getByLabel('Vara de origem · da criação').selectOption('a');
  await expect(preview.getByText('Nº do protocolo · apareceu pela condição')).toBeVisible();

  await form.getByRole('button', { name: 'Criar campo' }).click();
  await expect.poll(() => calls.find((call) => call.key === 'POST /workspaces/space/custom-fields')?.body).toMatchObject({
    code: 'protocolo', moment: 'complete', itemTypeIds: ['t1'],
    visibleWhen: { connector: 'or', items: [{ fieldId: 'f1', test: 'equals', value: 'a' }, { fieldId: 'f1', test: 'equals', value: 'a' }] },
  });
});

test('types the movement search inside the table cell and maps the chosen movement to the type', async ({ page }) => {
  const calls = await mockApi(page, {
    ...replies,
    'GET /workspaces/space/task-types/movements': { status: 200, body: { types: [{ typeId: 't1', typeName: 'Tarefa', movements: [] }] } },
    'GET /cnj-tables/movement/search': { status: 200, body: { items: [{ code: 51, name: 'Conclusão' }] } },
    'PUT /workspaces/space/task-types/t1/movements': { status: 204 },
  });
  await page.goto('/spaces');
  await page.getByRole('button', { name: /^Tarefa/ }).click();
  const table = page.getByRole('table').filter({ hasText: 'Movimentos do CNJ' });
  await expect(table.getByRole('columnheader', { name: 'Tipo de tarefa' })).toBeVisible();
  await table.getByRole('button', { name: 'Adicionar movimento' }).click();
  const search = table.getByRole('textbox', { name: 'Buscar movimento para Tarefa' });
  // Tecla a tecla: cada letra relê a tela, e o campo tem de continuar o mesmo, com o foco.
  await search.pressSequentially('concl');
  await expect(search).toBeFocused();
  await expect(search).toHaveValue('concl');
  await table.getByRole('button', { name: '51 · Conclusão' }).click();
  await expect.poll(() => calls.find((call) => call.key === 'PUT /workspaces/space/task-types/t1/movements')?.body).toEqual({ codes: [51] });
});
