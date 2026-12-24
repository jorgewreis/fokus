import { expect, test, type Page } from '@playwright/test';
import { authorization, list, mockApi, row, signedIn, type Replies } from './support';

const active = row({ id: 'active', title: 'Preparar mandado' });
const done = row({ id: 'done', title: 'Certidão pronta', dueStatus: 'closed', stage: { code: 'done', name: 'Encerrada', category: 'completed' }, nextStages: [] });
const expedition = (id: string, title: string, category: string) => ({
  id, cnj: '0000001-00.2026.8.05.0001', title, origin: 'Audiência', priority: 'high', stage: { code: category, name: category === 'completed' ? 'Encerrada' : 'Aberta', category },
  tasks: 1, completed: 0, overdue: 0, dueToday: 0, pendingConfirmation: 0, progress: 0, nextDueAt: null, createdAt: '2026-11-20T12:00:00.000Z', confidentialityLevel: 0, document: null,
});
const tasksOf = (items: unknown[]) => ({ status: 200, body: { ...list, items, total: items.length, visibleTotal: 2 } });
const replies: Replies = {
  ...signedIn,
  'GET /workspaces/space/tasks': (url: URL) => tasksOf(url.searchParams.get('open') === 'true' ? [active] : [active, done]),
  'GET /workspaces/space/expedition-list': (url: URL) => {
    const items = [expedition('e1', 'Ofício em curso', 'open'), expedition('e2', 'Ofício encerrado', 'completed')];
    const shown = url.searchParams.get('open') === 'true' ? items.slice(0, 1) : items;
    return { status: 200, body: { items: shown, total: shown.length, visibleTotal: 2, page: 1, pageSize: 25, quickCounts: { mine: 0, overdue: 0, dueToday: 0, pendingConfirmation: 0 } } };
  },
};
const view = (page: Page, name: string) => page.getByRole('group', { name: 'Visão da lista' }).getByRole('button', { name, exact: true }).click();
async function showFinished(page: Page) {
  await page.getByRole('button', { name: 'Filtros', exact: true }).click();
  await page.getByRole('button', { name: 'Mostrar concluídas' }).click();
}

test('hides the finished tasks until they are asked for', async ({ page }) => {
  await mockApi(page, replies);
  await page.goto('/tasks');
  await expect(page.getByText('Preparar mandado').first()).toBeVisible();
  await expect(page.getByText('Certidão pronta')).toHaveCount(0);
  await showFinished(page);
  await expect(page.getByText('Certidão pronta').first()).toBeVisible();
  await expect(page.getByRole('status', { name: 'Filtros ativos' })).toContainText('Com as concluídas');
});

test('hides the finished expeditions until they are asked for', async ({ page }) => {
  await mockApi(page, replies);
  await page.goto('/tasks');
  await view(page, 'Expedições');
  const table = page.getByRole('table', { name: 'Expedições' });
  await expect(table.getByText('Ofício em curso')).toBeVisible();
  await expect(table.getByText('Ofício encerrado')).toHaveCount(0);
  await showFinished(page);
  await expect(table.getByText('Ofício encerrado')).toBeVisible();
});

test('says that only finished tasks remain and offers to show them', async ({ page }) => {
  await mockApi(page, { ...replies, 'GET /workspaces/space/tasks': (url: URL) => tasksOf(url.searchParams.get('open') === 'true' ? [] : [done]) });
  await page.goto('/tasks');
  await expect(page.getByText('Nenhuma tarefa ativa')).toBeVisible();
  await page.getByRole('button', { name: 'Mostrar concluídas' }).click();
  await expect(page.getByText('Certidão pronta').first()).toBeVisible();
});

test('a stage chosen in the filter shows what is in it, and a search from another page includes the finished', async ({ page }) => {
  const calls = await mockApi(page, replies);
  await page.goto('/tasks');
  await page.getByRole('button', { name: 'Filtros', exact: true }).click();
  await page.getByRole('button', { name: 'Mais filtros' }).click();
  await page.keyboard.press('Escape');
  const stage = page.locator('#task-filters').getByLabel('Etapa');
  await stage.selectOption({ index: 1 });
  await expect.poll(() => calls.some((call) => call.key.endsWith('/tasks') && call.query.includes('stage=') && !call.query.includes('open='))).toBe(true);

  await page.goto('/tasks?q=0000001-00.2026.8.05.0001');
  await expect(page.getByText('Certidão pronta').first()).toBeVisible();
});

test('undoes the completion of the last task shown on the board', async ({ page }) => {
  const stages = [{ code: 'open', name: 'Aberta', terminal: false }, { code: 'completed', name: 'Concluída', terminal: true }];
  const last = row({ id: 'last', title: 'Preparar mandado', stage: { code: 'open', name: 'Aberta', category: 'open' }, nextStages: [stages[1]!] });
  let finished = false;
  const calls = await mockApi(page, {
    ...replies,
    'GET /workspaces/space/task-catalog': { status: 200, body: { workflow: { stages }, taskTypes: [{ id: 'type-task', code: 'task', name: 'Tarefa' }] } },
    'GET /workspaces/space/tasks': () => tasksOf(finished ? [] : [last]),
    'PATCH /workspaces/space/work-items/last/stage': () => { finished = !finished; return { status: 204 }; },
  });
  await page.goto('/tasks?visao=quadro');
  await page.getByRole('button', { name: /Ações de Preparar mandado/ }).click();
  await page.getByRole('button', { name: 'Mover para Concluída' }).click();
  await expect(page.getByText('Concluídas ocultas. Para ver, use Filtros.')).toBeVisible();
  await expect(page.getByText('Nenhuma tarefa ativa')).toBeVisible();
  await page.getByRole('button', { name: 'Desfazer' }).click();
  await expect.poll(() => calls.filter((call) => call.key.startsWith('PATCH')).map((call) => call.body)).toEqual([{ stage: 'completed' }, { stage: 'open' }]);
  await expect(page.locator('.task-card', { hasText: 'Preparar mandado' })).toBeVisible();
});

test('keeps the whole filter menu inside a phone screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 760 });
  await mockApi(page, replies);
  await page.goto('/tasks');
  await page.getByRole('button', { name: 'Filtros', exact: true }).click();
  const box = (await page.getByRole('group', { name: 'Filtros', exact: true }).boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(390);
});

test('creates from every view, with the expedition as the main action', async ({ page }) => {
  await mockApi(page, { ...replies, 'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: [...authorization.permissions, 'work.create'] } }, 'GET /workspaces/space/task-models': { status: 200, body: [] }, 'GET /workspaces/space/expedition-templates': { status: 200, body: [] } });
  await page.goto('/tasks');
  await view(page, 'Expedições');
  await expect(page.getByRole('button', { name: 'Nova expedição' })).toHaveClass(/act-main/);
  await page.getByRole('button', { name: 'Nova expedição' }).click();
  await expect(page.getByRole('dialog', { name: 'Nova expedição' })).toBeVisible();
});
