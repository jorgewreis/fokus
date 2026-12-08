import { expect, test, type Page } from '@playwright/test';
import { list, mockApi, row, signedIn } from './support';

const waiting = row({ id: 'waiting', title: 'Preparar mandado', nextStages: [{ code: 'done', name: 'Encerrada' }] });
const finished = row({ id: 'finished', title: 'Certidão pronta', dueStatus: 'closed', stage: { code: 'done', name: 'Encerrada', category: 'completed' }, nextStages: [] });
const replies = {
  ...signedIn,
  'GET /workspaces/space/tasks': { status: 200, body: { ...list, items: [waiting, finished] } },
};

async function openBoard(page: Page) {
  await page.goto('/tasks');
  await page.getByRole('button', { name: 'Quadro' }).click();
}
const column = (page: Page, name: RegExp) => page.getByRole('region', { name });

test('shows the tasks by stage with the same filters and asks for more of them', async ({ page }) => {
  const calls = await mockApi(page, replies);
  await openBoard(page);
  await expect(column(page, /^Aberta: 1 tarefa/).getByRole('button', { name: 'Preparar mandado', exact: true })).toBeVisible();
  await expect(column(page, /^Encerrada: 1 tarefa/).getByRole('button', { name: 'Certidão pronta', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Filtros', exact: true }).click();
  await page.getByRole('button', { name: 'Minhas' }).click();
  await expect.poll(() => calls.some((call) => call.query.includes('mine=true') && call.query.includes('pageSize=100'))).toBe(true);
});

test('moves a task by keyboard and reports a move the server refuses', async ({ page }) => {
  const calls = await mockApi(page, {
    ...replies, 'PATCH /workspaces/space/work-items/waiting/stage': { status: 409, body: { error: 'invalid_stage_transition' } },
  });
  await openBoard(page);
  await page.getByLabel('Ações de Preparar mandado').click();
  await page.getByRole('button', { name: /^Mover para Encerrada$/ }).click();
  await expect(page.getByText('“Preparar mandado” não foi movida: a etapa não permite essa mudança.')).toBeVisible();
  expect(calls.find((call) => call.key === 'PATCH /workspaces/space/work-items/waiting/stage')?.body).toEqual({ stage: 'done' });
});

test('moves a task by dragging and opens the same panel of the list', async ({ page }) => {
  const calls = await mockApi(page, {
    ...replies,
    'PATCH /workspaces/space/work-items/waiting/stage': { status: 204 },
    'GET /workspaces/space/work-items/waiting/stage-history': { status: 200, body: [] },
  });
  await openBoard(page);
  await page.locator('.task-card', { hasText: 'Preparar mandado' }).dragTo(column(page, /^Encerrada/));
  await expect(page.getByText('“Preparar mandado” movida para Encerrada.')).toBeVisible();
  expect(calls.filter((call) => call.key === 'PATCH /workspaces/space/work-items/waiting/stage')).toHaveLength(1);

  await page.getByRole('button', { name: 'Preparar mandado', exact: true }).click();
  await expect(page.getByRole('dialog').getByRole('heading', { name: 'Detalhes da tarefa' })).toBeVisible();
});

test('keeps the cards in sight when the stage catalog cannot be read', async ({ page }) => {
  await mockApi(page, { ...replies, 'GET /workspaces/space/task-catalog': { status: 503, body: { error: 'unavailable' } } });
  await openBoard(page);
  await expect(column(page, /^Aberta: 1 tarefa/).getByRole('button', { name: 'Preparar mandado', exact: true })).toBeVisible();
  await expect(column(page, /^Encerrada: 1 tarefa/).getByRole('button', { name: 'Certidão pronta', exact: true })).toBeVisible();
});
