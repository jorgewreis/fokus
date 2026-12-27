import { expect, test } from '@playwright/test';
import { authorization, list, mockApi, row, signedIn, type Replies } from './support';

// Entrada na lista de controle ao concluir a tarefa (Jorge, 26/12/2026). Pessoas e processos fictícios.
const cnj = '0000001-59.2026.8.05.0001';
const task = row({ id: 'draft', title: 'Expedir mandado', controlList: 'Monitoramento eletrônico', nextStages: [{ code: 'completed', name: 'Concluída' }] });
const person = (personId: string, fullName: string, role: string, active = false) => ({ personId, fullName, role, active });
const control = (people: object[] | null, extra: object = {}) => ({ list: { id: 'l-monitor', name: 'Monitoramento eletrônico', reviewDays: 90, fields: [{ id: 'f1', label: 'Tipo de medida', type: 'option', options: ['Cautelar', 'Protetiva'] }] },
  entered: false, today: '2026-12-26', cnj, people, ...extra });
const board = (answer: object): Replies => ({
  ...signedIn,
  'GET /workspaces/space/tasks': { status: 200, body: { ...list, items: [task] } },
  'GET /workspaces/space/task-catalog': { status: 200, body: { workflow: { stages: [{ code: 'open', name: 'Aberta', terminal: false }, { code: 'completed', name: 'Concluída', terminal: true }] }, taskTypes: [] } },
  'GET /workspaces/space/work-items/draft/number': { status: 200, body: { numbering: null } },
  'GET /workspaces/space/work-items/draft/control-entry': { status: 200, body: { control: answer } },
  'GET /workspaces/space/work-items/draft/control-review': { status: 200, body: { review: null } },
  'PATCH /workspaces/space/work-items/draft/stage': { status: 204 },
});
const open = async (page: import('@playwright/test').Page) => {
  await page.goto('/expedicoes/tarefas?visao=quadro');
  await page.getByLabel('Ações de Expedir mandado').click();
  await page.getByRole('button', { name: 'Mover para Concluída' }).click();
  return page.getByRole('dialog', { name: 'Concluir tarefa' });
};

test('pergunta quem entra na lista e envia a escolha com a conclusão', async ({ page }) => {
  const calls = await mockApi(page, board(control([person('pe1', 'Davi Fictício', 'defendant'), person('pe2', 'Elisa Fictícia', 'victim'), person('pe3', 'Fábio Fictício', 'defendant', true)])));
  const dialog = await open(page);
  const confirm = dialog.getByRole('button', { name: 'Concluir tarefa' });
  await expect(dialog.getByRole('checkbox', { name: /Fábio Fictício/ })).toBeDisabled();
  // Com mais de uma pessoa, nenhuma vem marcada.
  await expect(dialog.getByRole('checkbox', { name: /Davi Fictício/ })).not.toBeChecked();
  await dialog.getByRole('checkbox', { name: /Davi Fictício/ }).check();
  await dialog.getByLabel('Data-base').fill('2026-12-20');
  await dialog.getByLabel('Tipo de medida').selectOption('Cautelar');
  await confirm.click();
  await expect(page.getByText('Incluído em Monitoramento eletrônico.')).toBeVisible();
  expect(calls.find((call) => call.key.startsWith('PATCH'))?.body).toEqual({ stage: 'completed', controlEntry: { personIds: ['pe3', 'pe1'], baseOn: '2026-12-20', values: { f1: 'Cautelar' } } });
});

test('marca a pessoa única do processo e só conclui sem incluir com o motivo', async ({ page }) => {
  const calls = await mockApi(page, board(control([person('pe1', 'Davi Fictício', 'defendant')])));
  const dialog = await open(page);
  const confirm = dialog.getByRole('button', { name: 'Concluir tarefa' });
  await expect(dialog.getByRole('checkbox', { name: /Davi Fictício/ })).toBeChecked();
  await expect(confirm).toBeEnabled();
  await dialog.getByRole('checkbox', { name: 'Concluir sem incluir' }).check();
  await expect(confirm).toBeDisabled();
  await dialog.getByLabel('Por que ninguém entra na lista').fill('Medida revogada');
  await confirm.click();
  await expect.poll(() => calls.find((call) => call.key.startsWith('PATCH'))?.body).toEqual({ stage: 'completed', controlEntry: { skipReason: 'Medida revogada' } });
});

test('sem pessoa vinculada, aponta a ficha do processo; tarefa reaberta não pergunta de novo', async ({ page }) => {
  await mockApi(page, board(control([])));
  let dialog = await open(page);
  await expect(dialog.getByRole('link', { name: 'Vincule na ficha do processo' })).toHaveAttribute('href', `/processos/${cnj}`);
  await expect(dialog.getByLabel('Por que ninguém entra na lista')).toBeVisible();
  const calls = await mockApi(page, board(control([person('pe1', 'Davi Fictício', 'defendant', true)], { entered: true })));
  dialog = await open(page);
  await expect(dialog).toContainText('já incluiu em Monitoramento eletrônico');
  await dialog.getByRole('button', { name: 'Concluir tarefa' }).click();
  await expect.poll(() => calls.find((call) => call.key.startsWith('PATCH'))?.body).toEqual({ stage: 'completed' });
});

test('a baixa da assinatura pergunta quem entra quando a tarefa alimenta uma lista', async ({ page }) => {
  let asked = false;
  const calls = await mockApi(page, {
    ...board(control([person('pe1', 'Davi Fictício', 'defendant')])),
    'GET /workspaces/space/signatures': { status: 200, body: [{ id: 'sig', workItemId: 'draft', title: 'Assinar medida', cnj, requestedAt: '2026-12-20T12:00:00.000Z', systemName: 'PJe', confidentialityLevel: 0, mine: true }] },
    'POST /workspaces/space/signatures/sig/completion': (_url: URL, body: unknown) => { if (!body) { asked = true; return { status: 409, body: { error: 'control_entry_required' } }; } return { status: 204 }; },
  });
  await page.goto('/expedicoes/tarefas?visao=assinaturas');
  await page.getByRole('button', { name: /baixa/i }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Concluir tarefa' });
  await dialog.getByRole('button', { name: 'Concluir tarefa' }).click();
  await expect(dialog).toHaveCount(0);
  expect(asked).toBe(true);
  expect(calls.findLast((call) => call.key.startsWith('POST'))?.body).toEqual({ controlEntry: { personIds: ['pe1'], baseOn: '2026-12-26', values: { f1: null } } });
});

test('o modelo de tarefa escolhe a lista, sem oferecer a de réus presos', async ({ page }) => {
  const entry = (id: string, name: string, source: string) => ({ id, name, source, description: null, reviewDays: 90, alertDays: 15, reviewSector: null, report: null, fields: [], closeReasons: [], archived: false, counts: { active: 0, overdue: 0, upcoming: 0 } });
  const version = { number: 1, publishedAt: '2026-12-01T12:00:00.000Z', points: 1, minimumPriority: 'low', maximumDays: 5, deadlineRule: 'CPP_798', overdueDaysPerLevel: 5, numberTypeId: null, sectorId: 's-cartorio', isSignature: false, controlListId: null, rules: [], stages: [] };
  const model = { id: 'm1', name: 'Expedir mandado', status: 'active', currentVersion: 1, versions: [version] };
  const calls = await mockApi(page, { ...signedIn, 'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: [...authorization.permissions, 'work.catalog.manage', 'process.read', 'person.read'] } },
    'GET /control-lists': { status: 200, body: { lists: [entry('l-presos', 'Réus presos', 'custody'), entry('l-monitor', 'Monitoramento eletrônico', 'manual')] } },
    'GET /workspaces/space/task-models': { status: 200, body: [model] }, 'GET /workspaces/space/expedition-templates': { status: 200, body: [] },
    'PUT /workspaces/space/task-models/m1': { status: 200, body: model } });
  await page.goto('/expedicoes/configuracao/modelos');
  await page.getByRole('tab', { name: /Tarefas/ }).or(page.getByRole('button', { name: /^Tarefas/ })).first().click();
  const form = page.getByRole('form', { name: 'Modelo Expedir mandado' });
  await form.getByRole('checkbox', { name: 'Inclui em lista de controle ao concluir' }).check();
  await expect(form.getByRole('combobox', { name: /^Lista/ }).getByRole('option')).toHaveText(['Monitoramento eletrônico']);
  await form.locator('button[type=submit]').click();
  await expect.poll(() => calls.find((call) => call.key.startsWith('PUT'))?.body).toMatchObject({ controlListId: 'l-monitor' });
});
