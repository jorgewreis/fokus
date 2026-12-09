import { expect, test, type Page } from '@playwright/test';
import { authorization, list, mockApi, row, signedIn, type Replies } from './support';

const cnj = '0000001-59.2026.8.05.0001';
const stages = [
  { position: 1, name: 'Redigir', maximumDays: 3, notify: 'assignee' },
  { position: 2, name: 'Revisar', maximumDays: 2, notify: 'both' },
  { position: 3, name: 'Assinar', maximumDays: 1, notify: 'lead' },
];
const open = row({ id: 'late', title: 'Minutar o documento', expeditionId: 'exp-late', cnj,
  stage: { code: 'open', name: 'Aberta', category: 'open' }, nextStages: [{ code: 'doing', name: 'Em andamento' }] });

const replies = (extra: Replies = {}): Replies => ({
  ...signedIn,
  'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: [...authorization.permissions, 'process.read'] } },
  'GET /workspaces/space/tasks': { status: 200, body: { ...list, items: [open] } },
  'GET /workspaces/space/task-catalog': { status: 200, body: { workflow: { stages: [
    { code: 'open', name: 'Aberta', terminal: false }, { code: 'doing', name: 'Em andamento', terminal: false }, { code: 'done', name: 'Encerrada', terminal: true }] },
  taskTypes: [{ id: 'type-task', code: 'task', name: 'Tarefa' }] } },
  'GET /workspaces/space/work-items/late/stage-history': { status: 200, body: [] },
  [`GET /processes/${cnj}`]: { status: 404, body: { error: 'not_found' } },
  ...extra,
});

async function openDetail(page: Page) {
  await page.getByRole('button', { name: 'Ações de Minutar o documento' }).click();
  await page.getByRole('button', { name: 'Detalhes de Minutar o documento' }).click();
  return page.getByRole('dialog', { name: 'Detalhes da tarefa' });
}

test('shows the model stages of the task and moves to the next one', async ({ page }) => {
  const enteredAt = '2026-12-07T15:00:00.000Z';
  const calls = await mockApi(page, replies({
    'GET /workspaces/space/work-items/late/model-stage': { status: 200, body: { stages, current: 1, enteredAt, dueAt: '2026-12-10T15:00:00.000Z', overdue: false } },
    'POST /workspaces/space/work-items/late/model-stage': { status: 200, body: { stages, current: 2, enteredAt, dueAt: '2026-12-09T15:00:00.000Z', overdue: true } },
  }));
  await page.goto('/tasks');
  const panel = await openDetail(page);
  const section = panel.getByRole('region', { name: 'Etapas do modelo' });
  await expect(section.getByRole('listitem')).toHaveCount(3);
  await expect(section.getByRole('button', { name: 'Voltar' })).toHaveCount(0);
  await section.getByRole('button', { name: 'Avançar' }).click();
  await expect(section.getByRole('status')).toContainText('Revisar passou');
  await expect(section.getByRole('listitem').nth(1)).toHaveAttribute('aria-current', 'step');
  expect(calls.find((call) => call.key === 'POST /workspaces/space/work-items/late/model-stage')?.body).toEqual({ direction: 'next' });
});

test('hides the section for a task that does not follow a model with stages, and cancels without asking for a note', async ({ page }) => {
  const calls = await mockApi(page, replies({
    'GET /workspaces/space/work-items/late/model-stage': { status: 404, body: { error: 'model_stage_not_found' } },
    'POST /workspaces/space/work-items/late/cancellation': { status: 204 },
  }));
  await page.goto('/tasks');
  const panel = await openDetail(page);
  await expect(panel.getByRole('region', { name: 'Etapas do modelo' })).toHaveCount(0);
  await expect(panel.getByLabel('Observação (opcional)')).toHaveCount(0);
  await panel.getByRole('button', { name: 'Cancelar tarefa' }).click();
  await expect.poll(() => calls.find((call) => call.key.endsWith('/cancellation'))?.body).toEqual({ reason: '' });
});
