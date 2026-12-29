import { expect, test } from '@playwright/test';
import { list, mockApi, row, signedIn, type Replies } from './support';

// REI-830: com dois espaços na unidade, a Central e o Painel geral somam os dois, e a lista de tarefas oferece
// "Todos os espaços", com cada escrita no espaço da própria tarefa.
const spaces = [{ id: 'space-a', code: 'criminal', name: 'Criminal' }, { id: 'space-b', code: 'civel', name: 'Cível' }];
const catalog = { workflow: { stages: [{ code: 'open', name: 'Aberta', terminal: false }, { code: 'doing', name: 'Em andamento', terminal: false }, { code: 'done', name: 'Encerrada', terminal: true }] }, taskTypes: [{ id: 'type-task', code: 'task', name: 'Tarefa' }] };
const members = [{ subject: 'server-synthetic', displayName: 'Servidora Sintética', role: 'server' }];

// O mesmo identificador nos dois espaços: a lista agregada distingue as tarefas pelo espaço.
const inA = row({ id: 'same', spaceId: 'space-a', title: 'Ofício do criminal', dueStatus: 'overdue', daysUntilDue: -1 });
const inB = row({ id: 'same', spaceId: 'space-b', title: 'Mandado do cível', dueStatus: 'today', daysUntilDue: 0 });
const group = (spaceId: string, overdue: number, dueToday: number) => ({ spaceId, expeditionId: null, title: null, createdAt: null, origin: null, total: 1, overdue, dueToday, progress: 0 });
const aggregate = {
  ...list, items: [inA, inB], groups: [group('space-a', 1, 0), group('space-b', 0, 1)], total: 2, visibleTotal: 2,
  quickCounts: { mine: 0, overdue: 7, dueToday: 4, pendingConfirmation: 0 },
};
const onlyA = { ...list, items: [inA], groups: [group('space-a', 1, 0)], total: 1, visibleTotal: 1, quickCounts: { mine: 0, overdue: 1, dueToday: 0, pendingConfirmation: 0 } };

const replies: Replies = {
  ...signedIn,
  'GET /workspaces': { status: 200, body: spaces },
  'GET /workspaces/all/tasks': { status: 200, body: aggregate },
  'GET /workspaces/all/notifications': { status: 200, body: { items: [], unread: 0 } },
  'GET /workspaces/all/signatures': { status: 200, body: [] },
  'GET /workspaces/all/central/history': { status: 200, body: { spaceId: 'all', spaces: 2, timeZone: 'America/Bahia', from: '', to: '', days: [] } },
  'GET /workspaces/all/central/deadlines': { status: 200, body: { spaceId: 'all', spaces: 2, timeZone: 'America/Bahia', from: '2026-12-01', to: '2026-12-15', days: [] } },
  'GET /workspaces/space-a/tasks': { status: 200, body: onlyA },
  'GET /workspaces/space-a/notifications': { status: 200, body: { items: [], unread: 0 } },
  'GET /workspaces/space-a/signatures': { status: 200, body: [] },
  'GET /workspaces/space-a/task-catalog': { status: 200, body: catalog },
  'GET /workspaces/space-b/task-catalog': { status: 200, body: catalog },
  'GET /workspaces/space-a/members': { status: 200, body: members },
  'GET /workspaces/space-b/members': { status: 200, body: members },
  'GET /workspaces/space-a/assignment-candidates': { status: 200, body: members },
  'GET /workspaces/space-b/assignment-candidates': { status: 200, body: members },
  'PATCH /workspaces/space-b/work-items/same/stage': { status: 204 },
};

test('the Central adds every space of the unit and says so', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const calls = await mockApi(page, replies);
  await page.goto('/central');

  await expect(page.getByTestId('central-scope')).toHaveText('Todos os espaços da unidade · 2 espaços');
  const overdue = page.locator('[data-widget="overdue"]');
  await expect(overdue).toContainText('7');
  await expect(page.locator('[data-widget="dueToday"]')).toContainText('4');
  // Nada é lido de um espaço só: antes o painel usava o primeiro espaço ativo sem avisar.
  expect(calls.some((call) => call.key === 'GET /workspaces/all/tasks')).toBe(true);
  expect(calls.some((call) => call.key === 'GET /workspaces/all/central/deadlines')).toBe(true);
  expect(calls.some((call) => /^GET \/workspaces\/space-[ab]\/(tasks|central|notifications|signatures)/.test(call.key))).toBe(false);
});

test('the task list offers every space and writes to the space of each task', async ({ page }) => {
  const calls = await mockApi(page, replies);
  await page.goto('/tasks');

  // Sem escolha, a lista continua no primeiro espaço.
  const select = page.getByLabel('Espaço de trabalho');
  await expect(select).toHaveValue('space-a');
  await expect(page.getByRole('cell', { name: /^Ofício do criminal/ })).toBeVisible();
  await expect(page.getByRole('cell', { name: /^Mandado do cível/ })).toHaveCount(0);

  await select.selectOption({ label: 'Todos os espaços' });
  await expect(page.getByTestId('tasks-scope')).toContainText('Todos os espaços da unidade · 2 espaços');
  await expect(page.getByRole('cell', { name: /^Ofício do criminal/ })).toBeVisible();
  await expect(page.getByRole('cell', { name: /^Mandado do cível/ })).toBeVisible();
  await expect(page.getByText('Espaço: Criminal')).toBeVisible();
  await expect(page.getByText('Espaço: Cível')).toBeVisible();
  expect(calls.some((call) => call.key === 'GET /workspaces/all/tasks')).toBe(true);

  // Quadro, calendário e expedições pedem um espaço.
  const listViews = page.getByRole('group', { name: 'Visão da lista' });
  for (const view of ['Quadro', 'Calendário', 'Expedições']) {
    await expect(listViews.getByRole('button', { name: view, exact: true })).toBeDisabled();
  }

  // Duas tarefas com o mesmo identificador, em espaços diferentes, são escolhidas uma de cada vez.
  await page.getByRole('checkbox', { name: 'Selecionar Mandado do cível' }).check({ force: true });
  await expect(page.getByRole('checkbox', { name: 'Selecionar Ofício do criminal' })).not.toBeChecked();
  const bar = page.getByRole('region', { name: 'Ações em lote' });
  await expect(bar).toContainText('1 selecionada');
  await bar.getByLabel('Nova etapa das selecionadas').selectOption('doing');
  await bar.getByRole('button', { name: 'Mover de etapa' }).click();
  await expect(page.getByText('1 de 1 tarefa atualizada.')).toBeVisible();
  // A escrita vai para o espaço da tarefa, nunca para o agregado.
  expect(calls.find((call) => call.key === 'PATCH /workspaces/space-b/work-items/same/stage')?.body).toEqual({ stage: 'doing' });
  expect(calls.some((call) => call.key.startsWith('PATCH /workspaces/all/') || call.key.startsWith('POST /workspaces/all/'))).toBe(false);

  // Tarefas de dois espaços não vão juntas para a ação em lote.
  await page.getByRole('checkbox', { name: 'Selecionar Mandado do cível' }).check({ force: true });
  // A barra de ações fica presa à base da janela e pode cobrir a linha: ela vai ao meio da tela antes do clique.
  const other = page.getByRole('checkbox', { name: 'Selecionar Ofício do criminal' });
  await other.evaluate((element) => element.scrollIntoView({ block: 'center' }));
  await other.check({ force: true });
  await expect(page.getByText('As ações em lote valem para um espaço por vez: escolha tarefas de um só espaço.')).toBeVisible();
  await expect(bar).toHaveCount(0);
});
