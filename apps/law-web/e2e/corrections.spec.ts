import { expect, test } from '@playwright/test';
import { authorization, list, mockApi, row, signedIn } from './support';

const open = row({ id: 'late', title: 'Enviar intimação', expeditionId: 'exp-late', dueStatus: 'overdue', daysUntilDue: -3, dueAt: '2026-12-01T15:00:00.000Z' });
const done = row({ id: 'done', title: 'Certidão pronta', expeditionId: 'exp-late', dueStatus: 'closed', stage: { code: 'done', name: 'Encerrada', category: 'completed' }, nextStages: [] });
const replies = {
  ...signedIn,
  'GET /workspaces/space/tasks': { status: 200, body: { ...list, items: [done, open] } },
  'GET /workspaces/space/work-items/late/stage-history': { status: 200, body: [] },
  'GET /workspaces/space/work-items/done/stage-history': { status: 200, body: [
    { fromStage: 'open', toStage: 'done', actorSubject: 'server-synthetic', occurredAt: '2026-11-30T12:00:00.000Z', reason: 'Cumprida em audiência' },
  ] },
  'GET /workspaces/space/expeditions/exp-late': { status: 200, body: {
    id: 'exp-late', spaceId: 'space', processId: 'process', origin: 'Audiência', priority: 'medium', stage: 'open', confidentialityLevel: 0,
    createdAt: '2026-11-20T12:00:00.000Z', determination: { id: 'determination', title: 'Ofício sintético', stage: 'open' }, tasks: [],
    modelOrigin: { templateName: 'Ofício sintético', version: 1, publishedAt: '2026-10-15T12:00:00.000Z' },
  } },
  'GET /workspaces/space/work-items/exp-late/stage-history': { status: 200, body: [] },
};

test('edits only what changed in a task', async ({ page }) => {
  const calls = await mockApi(page, { ...replies, 'PATCH /workspaces/space/work-items/late': { status: 204 } });
  await page.goto('/tasks');

  await page.getByRole('button', { name: 'Ações de Enviar intimação' }).click();

  await page.getByRole('button', { name: 'Detalhes de Enviar intimação' }).click();
  const panel = page.getByRole('dialog');
  await expect(panel.getByRole('button', { name: 'Salvar alterações' })).toBeDisabled();
  await panel.getByLabel('Prazo gerencial de cumprimento').fill('2026-12-20');
  await panel.getByRole('button', { name: 'Salvar alterações' }).click();
  await expect(panel).toBeHidden();
  expect(calls.find((call) => call.key === 'PATCH /workspaces/space/work-items/late'))
    .toMatchObject({ csrf: 'csrf-synthetic', body: { dueAt: '2026-12-20T12:00:00-03:00' } });
});

test('cancels without asking for a justification', async ({ page }) => {
  const calls = await mockApi(page, { ...replies, 'POST /workspaces/space/work-items/late/cancellation': { status: 204 } });
  await page.goto('/tasks');

  await page.getByRole('button', { name: 'Ações de Enviar intimação' }).click();

  await page.getByRole('button', { name: 'Detalhes de Enviar intimação' }).click();
  const panel = page.getByRole('dialog');
  await panel.getByRole('button', { name: 'Cancelar tarefa' }).click();
  await expect(panel).toBeHidden();
  expect(calls.find((call) => call.key.endsWith('/cancellation'))?.body).toEqual({ reason: '' });
});

test('keeps a finished task read-only and shows its history', async ({ page }) => {
  await mockApi(page, replies);
  await page.goto('/tasks');

  await page.getByRole('button', { name: 'Ações de Certidão pronta' }).click();

  await page.getByRole('button', { name: 'Detalhes de Certidão pronta' }).click();
  const panel = page.getByRole('dialog');
  await expect(panel.getByLabel('Título')).toBeDisabled();
  await expect(panel.getByRole('button', { name: 'Cancelar tarefa' })).toHaveCount(0);
  const history = panel.getByRole('region', { name: 'Histórico de alterações' });
  await expect(history.getByText('Justificativa: Cumprida em audiência')).toBeVisible();
  await expect(history.getByText(/Aberta\s*Encerrada/)).toBeVisible();
  await expect(history.getByRole('status').first()).toContainText('Modelo “Ofício sintético”, versão 1');
});

test('corrects an expedition and reports a record closed meanwhile', async ({ page }) => {
  const calls = await mockApi(page, { ...replies, 'PATCH /workspaces/space/expeditions/exp-late': { status: 409, body: { error: 'work_item_closed' } } });
  await page.goto('/tasks');

  await page.getByRole('button', { name: 'Ações da expedição Ofício sintético' }).click();

  await page.getByRole('button', { name: 'Dados da expedição Ofício sintético' }).click();
  const panel = page.getByRole('dialog');
  await panel.getByLabel('Prioridade').selectOption('high');
  await panel.getByRole('button', { name: 'Salvar alterações' }).click();
  await expect(panel.getByRole('alert')).toHaveText('O item já foi encerrado e não pode mais ser alterado.');
  expect(calls.find((call) => call.key === 'PATCH /workspaces/space/expeditions/exp-late')?.body).toEqual({ priority: 'high' });
});

test('shows what the sequence still has to release and changes an answer that is not locked', async ({ page }) => {
  const question = (position: number, changeable: boolean) => ({ position, text: `Pergunta ${position}?`, options: ['Pelo sistema', 'Por e-mail'], answer: 1, changeable });
  const calls = await mockApi(page, {
    ...replies,
    'GET /workspaces/space/expeditions/exp-late': { status: 200, body: { ...replies['GET /workspaces/space/expeditions/exp-late'].body,
      upcoming: [{ position: 2, step: 2, title: 'Certificar', dueInDays: 3, deadlineRule: 'CPC_219' }], questions: [question(1, false), question(2, true)] } },
    'PATCH /workspaces/space/expeditions/exp-late/answers': { status: 204 },
  });
  await page.goto('/tasks');
  await page.getByRole('button', { name: 'Ações da expedição Ofício sintético' }).click();
  await page.getByRole('button', { name: 'Dados da expedição Ofício sintético' }).click();
  const panel = page.getByRole('dialog');
  await expect(panel.getByRole('region', { name: 'Tarefas da expedição' })).toContainText('Certificar · A liberar, prazo de 3 dias úteis');
  await expect(panel.getByLabel('Pergunta 1?')).toBeDisabled();
  await panel.getByLabel('Pergunta 2?').selectOption('Por e-mail');
  await expect.poll(() => calls.find((call) => call.key.endsWith('/answers'))?.body).toEqual({ answers: [{ question: 2, option: 2 }] });
});

test('adds a task to an expedition without leaving the list', async ({ page }) => {
  const calls = await mockApi(page, {
    ...replies,
    'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: [...authorization.permissions, 'work.create'] } },
    'POST /workspaces/space/expeditions/exp-late/tasks': { status: 201, body: { id: 'new' } },
    'GET /workspaces/space/task-models': { status: 200, body: [{ id: 'm-certificar', name: 'Certificar prazo', status: 'active', currentVersion: 1, versions: [{ number: 1, publishedAt: '2026-12-01T12:00:00Z', points: 2, maximumDays: 5, deadlineRule: 'CPC_219', minimumPriority: 'low', overdueDaysPerLevel: 5, rules: [], stages: [] }] }] },
  });
  await page.goto('/tasks');

  await page.getByRole('button', { name: 'Ações da expedição Ofício sintético' }).click();

  await page.getByRole('button', { name: 'Dados da expedição Ofício sintético' }).click();
  const panel = page.getByRole('dialog');
  await panel.getByRole('button', { name: 'Adicionar tarefa' }).click();
  await expect(panel.getByRole('alert')).toContainText('Escolha a tarefa.');
  await panel.getByRole('combobox', { name: 'Tarefa', exact: true }).selectOption({ label: 'Certificar prazo' });
  await expect(panel.getByText('Prazo de 5 dias úteis, contado de hoje, e 2 pontos.')).toBeVisible();
  await expect(panel.getByText(/quem teve menos pontos nos últimos 30 dias/)).toBeVisible();
  await panel.getByRole('button', { name: 'Adicionar tarefa' }).click();
  await expect(panel.getByRole('combobox', { name: 'Tarefa', exact: true })).toHaveValue('');
  expect(calls.find((call) => call.key === 'POST /workspaces/space/expeditions/exp-late/tasks')?.body).toEqual({ taskModelId: 'm-certificar' });
});

