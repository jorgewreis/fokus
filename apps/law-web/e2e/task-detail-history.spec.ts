import { expect, test, type Page } from '@playwright/test';
import { authorization, list, mockApi, row, signedIn, type Replies } from './support';

const cnj = '0000001-59.2026.8.05.0001';

const catalog = {
  workflow: {
    stages: [
      { code: 'open', name: 'Aberta', terminal: false },
      { code: 'doing', name: 'Em andamento', terminal: false },
      { code: 'done', name: 'Encerrada', terminal: true },
      { code: 'cancelled', name: 'Cancelada', terminal: true },
    ],
  },
  taskTypes: [{ id: 'type-task', code: 'task', name: 'Tarefa' }],
};

const open = row({
  id: 'late',
  title: 'Enviar intimação',
  expeditionId: 'exp-late',
  cnj,
  stage: { code: 'open', name: 'Aberta', category: 'open' },
  nextStages: [{ code: 'doing', name: 'Em andamento' }],
});

const done = row({
  id: 'done',
  title: 'Certidão pronta',
  expeditionId: 'exp-late',
  cnj,
  dueStatus: 'closed',
  stage: { code: 'done', name: 'Encerrada', category: 'completed' },
  nextStages: [],
});

const loose = row({
  id: 'loose',
  title: 'Certidão avulsa',
  expeditionId: null,
  cnj,
});

const orderedEvents = [
  {
    fromStage: 'doing',
    toStage: 'done',
    actorSubject: 'server-synthetic',
    occurredAt: '2026-11-30T12:00:00.000Z',
    reason: 'Cumprida em audiência',
  },
  {
    fromStage: 'open',
    toStage: 'doing',
    actorSubject: 'server-synthetic',
    occurredAt: '2026-11-28T15:00:00.000Z',
    reason: null,
  },
  {
    fromStage: 'open',
    toStage: 'open',
    actorSubject: 'unknown-subject',
    occurredAt: '2026-11-27T18:00:00.000Z',
    reason: 'Registro inicial sintético',
  },
];

const expedition = {
  id: 'exp-late',
  spaceId: 'space',
  processId: 'process',
  origin: 'Audiência',
  priority: 'medium',
  stage: 'open',
  confidentialityLevel: 0,
  createdAt: '2026-11-20T12:00:00.000Z',
  determination: { id: 'determination', title: 'Ofício sintético', stage: 'open' },
  tasks: [],
  modelOrigin: {
    templateName: 'Ofício sintético',
    version: 2,
    publishedAt: '2026-11-01T12:00:00.000Z',
  },
};

const replies = (): Replies => ({
  ...signedIn,
  'GET /auth/authorization': {
    status: 200,
    body: { ...authorization, permissions: [...authorization.permissions, 'process.read'] },
  },
  'GET /workspaces/space/tasks': { status: 200, body: { ...list, items: [done, open, loose] } },
  'GET /workspaces/space/task-catalog': { status: 200, body: catalog },
  'GET /workspaces/space/work-items/late/stage-history': { status: 200, body: [] },
  'GET /workspaces/space/work-items/done/stage-history': { status: 200, body: orderedEvents },
  'GET /workspaces/space/work-items/loose/stage-history': { status: 200, body: [] },
  'GET /workspaces/space/expeditions/exp-late': { status: 200, body: expedition },
  [`GET /processes/${cnj}`]: { status: 404, body: { error: 'not_found' } },
});

async function openDetail(page: Page, title: string) {
  await page.getByRole('button', { name: `Ações de ${title}` }).click();
  await page.getByRole('button', { name: `Detalhes de ${title}` }).click();
  return page.getByRole('dialog', { name: 'Detalhes da tarefa' });
}

test('detail shows ordered changes with model origin, responsible and readable date', async ({ page }) => {
  await mockApi(page, replies());
  await page.goto('/tasks');
  const panel = await openDetail(page, 'Certidão pronta');
  const history = panel.getByRole('region', { name: 'Histórico de alterações' });

  await expect(history).toBeVisible();
  await expect(history.getByRole('status').first()).toContainText('Modelo “Ofício sintético”, versão 2');
  await expect(history.getByRole('status').first()).toContainText('01/11/2026');

  const events = history.getByRole('list', { name: 'Eventos de alteração' }).getByRole('listitem');
  await expect(events).toHaveCount(3);
  await expect(events.nth(0)).toContainText('Aberta → Aberta');
  await expect(events.nth(0)).toContainText('Responsável não identificado');
  await expect(events.nth(0)).toContainText('27/11/2026');
  await expect(events.nth(1)).toContainText('Aberta → Em andamento');
  await expect(events.nth(1)).toContainText('Servidora Sintética');
  await expect(events.nth(2)).toContainText('Em andamento → Encerrada');
  await expect(events.nth(2)).toContainText('Justificativa: Cumprida em audiência');
});

test('detail treats empty history and standalone tasks without model', async ({ page }) => {
  await mockApi(page, replies());
  await page.goto('/tasks');

  const emptyPanel = await openDetail(page, 'Enviar intimação');
  const emptyHistory = emptyPanel.getByRole('region', { name: 'Histórico de alterações' });
  await expect(emptyHistory.getByRole('status').first()).toContainText('Modelo “Ofício sintético”, versão 2');
  await expect(emptyHistory.getByText('Nenhuma alteração registrada até agora.')).toBeVisible();
  await emptyPanel.getByRole('button', { name: 'Fechar' }).click();

  const loosePanel = await openDetail(page, 'Certidão avulsa');
  const looseHistory = loosePanel.getByRole('region', { name: 'Histórico de alterações' });
  await expect(looseHistory.getByRole('status').first()).toContainText('Tarefa avulsa — sem modelo de expedição.');
  await expect(looseHistory.getByText('Nenhuma alteração registrada até agora.')).toBeVisible();
});

test('detail hides restricted history outside the simulated access scope', async ({ page }) => {
  await mockApi(page, {
    ...replies(),
    'GET /workspaces/space/work-items/done/stage-history': {
      status: 404,
      body: { error: 'work_item_not_found' },
    },
  });
  await page.goto('/tasks');
  const panel = await openDetail(page, 'Certidão pronta');
  const history = panel.getByRole('region', { name: 'Histórico de alterações' });

  await expect(history.getByRole('alert')).toContainText('fora do seu acesso');
  await expect(history.getByRole('alert')).toContainText('Nenhum conteúdo restrito');
  await expect(history.getByText('Ofício sintético')).toHaveCount(0);
  await expect(history.getByText('Cumprida em audiência')).toHaveCount(0);
  await expect(history.getByRole('list', { name: 'Eventos de alteração' })).toHaveCount(0);
});

test('mobile keeps the refined history readable without sideways scroll', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await mockApi(page, replies());
  await page.goto('/tasks');
  const panel = await openDetail(page, 'Certidão pronta');
  const history = panel.getByRole('region', { name: 'Histórico de alterações' });
  await expect(history.getByRole('status').first()).toContainText('versão 2');
  await expect(history.getByText('Servidora Sintética').first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});
