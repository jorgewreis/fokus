import { expect, test } from '@playwright/test';
import { mockApi, signedIn } from './support';

const expedition = {
  id: 'exp-late', cnj: '0000001-00.2026.8.05.0001', title: 'Ofício sintético', origin: 'Audiência', priority: 'high',
  stage: { code: 'open', name: 'Aberta', category: 'open' }, tasks: 3, completed: 1, overdue: 2, dueToday: 0, pendingConfirmation: 1,
  progress: 33, nextDueAt: '2026-11-30T15:00:00.000Z', createdAt: '2026-11-20T12:00:00.000Z', confidentialityLevel: 0,
};
const replies = {
  ...signedIn,
  'GET /workspaces/space/expedition-list': { status: 200, body: {
    items: [expedition], total: 1, visibleTotal: 1, page: 1, pageSize: 25, quickCounts: { mine: 0, overdue: 1, dueToday: 0, pendingConfirmation: 1 },
  } },
};

test('switches to expeditions and shows delays and indications waiting', async ({ page }) => {
  const calls = await mockApi(page, replies);
  await page.goto('/tasks');
  await page.getByRole('button', { name: 'Expedições', exact: true }).click();

  const table = page.getByRole('table', { name: 'Expedições' });
  await expect(table.getByText('▲ 2 vencidas')).toBeVisible();
  await page.getByRole('button', { name: 'Display', exact: true }).click();
  await page.getByRole('group', { name: 'Display' }).getByText('Confirmações').click();
  await page.keyboard.press('Escape');
  await expect(table.getByText('1 aguardando')).toBeVisible();
  await expect(table.getByText('1 de 3 · 33%')).toBeVisible();

  await page.getByRole('button', { name: 'Filtros', exact: true }).click();
  await page.getByRole('button', { name: /Com atraso 1/ }).click();
  await page.getByRole('button', { name: 'Display', exact: true }).click();
  await page.getByLabel('Ordenar por').selectOption('created');
  await expect.poll(() => calls.some((call) => call.key === 'GET /workspaces/space/expedition-list'
    && call.query.includes('due=overdue') && call.query.includes('sort=created'))).toBe(true);
});

test('keeps the chosen expedition columns', async ({ page }) => {
  await mockApi(page, replies);
  await page.goto('/tasks');
  await page.getByRole('button', { name: 'Expedições', exact: true }).click();
  await page.getByRole('button', { name: 'Display', exact: true }).click();
  await page.getByRole('group', { name: 'Display' }).getByText('Atrasos').click();
  await expect(page.getByRole('columnheader', { name: 'Atrasos' })).toHaveCount(0);

  await page.reload();
  await page.getByRole('button', { name: 'Expedições', exact: true }).click();
  await expect(page.getByRole('columnheader', { name: 'Expedição' })).toBeVisible();
  await expect(page.getByRole('columnheader', { name: 'Atrasos' })).toHaveCount(0);
});

test('reads the tasks again when the user comes back from the expeditions', async ({ page }) => {
  const calls = await mockApi(page, replies);
  await page.goto('/tasks');
  const reads = () => calls.filter((call) => call.key === 'GET /workspaces/space/tasks').length;
  await expect(page.getByRole('table', { name: 'Tarefas por expedição' })).toBeVisible();
  await page.getByRole('button', { name: 'Expedições', exact: true }).click();
  await expect(page.getByRole('table', { name: 'Expedições' })).toBeVisible();
  const before = reads();
  await page.getByRole('button', { name: 'Tarefas', exact: true }).click();
  await expect.poll(reads).toBeGreaterThan(before);
});

