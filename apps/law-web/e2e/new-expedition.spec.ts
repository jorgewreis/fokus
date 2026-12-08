import { expect, test } from '@playwright/test';
import { authorization, mockApi, signedIn } from './support';

const cnj = '0000001-59.2026.8.05.0001';
const version = (number: number, tasks: { title: string; dueInDays: number }[]) =>
  ({ number, publishedAt: '2026-12-01T12:00:00.000Z', tasks: tasks.map((task, index) => ({ ...task, position: index + 1 })) });

test('creates an expedition from an active template, adjusting days only for it', async ({ page }) => {
  // The days count from the creation, so the clock is fixed at the moment the panel opens.
  await page.clock.setFixedTime(new Date('2026-12-10T15:00:00.000Z'));
  const calls = await mockApi(page, {
    ...signedIn,
    'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: ['work.read', 'work.create', 'process.read'] } },
    [`GET /processes/${cnj}`]: { status: 200, body: { className: null, subjects: [], defendantName: 'Réu Sintético', legalPriorities: [] } },
    'GET /workspaces/space/expedition-templates': { status: 200, body: [
      { id: 'template', name: 'Modelo sintético', status: 'active', currentVersion: 2, versions: [
        version(1, [{ title: 'Antiga', dueInDays: 1 }]),
        version(2, [{ title: 'Minutar', dueInDays: 2 }, { title: 'Expedir', dueInDays: 5 }]),
      ] },
      { id: 'old', name: 'Modelo arquivado', status: 'archived', currentVersion: 1, versions: [version(1, [{ title: 'Nada', dueInDays: 1 }])] },
    ] },
    'POST /workspaces/space/expeditions/from-template': { status: 201, body: { id: 'expedition' } },
  });
  await page.goto('/tasks');
  await page.getByRole('button', { name: 'Nova', exact: true }).click();
  await page.getByRole('button', { name: 'Nova expedição' }).click();
  const panel = page.getByRole('dialog', { name: 'Nova expedição' });
  await expect(panel.getByLabel('Modelo').locator('option')).toHaveText(['Escolher modelo…', 'Modelo sintético']);

  await panel.getByLabel('Número do processo (CNJ)').fill(cnj);
  await panel.getByLabel('Origem').fill('Audiência sintética');
  await panel.getByLabel('Determinação').fill('Determinação sintética');
  await panel.getByLabel('Modelo').selectOption('template');
  const tasks = panel.getByRole('list', { name: 'Tarefas do modelo' }).getByRole('listitem');
  await expect(tasks).toHaveCount(2);
  await expect(tasks.nth(0)).toContainText('Conclusão prevista: 12/12/2026');
  await panel.getByLabel('Dias de Expedir').fill('30');
  await expect(tasks.nth(1)).toContainText('Conclusão prevista: 09/01/2027');
  await panel.getByLabel('Alocação de Expedir').selectOption('self_claim');
  await expect(panel.getByText('2 tarefas serão criadas.')).toBeVisible();
  await panel.getByRole('button', { name: 'Criar expedição' }).click();

  await expect(panel).toHaveCount(0);
  expect(calls.find((call) => call.key === 'POST /workspaces/space/expeditions/from-template')?.body).toEqual({
    processCnj: cnj, origin: 'Audiência sintética', priority: 'medium', determinationTitle: 'Determinação sintética',
    templateId: 'template', templateVersion: 2, dueInDays: [2, 30],
    assigneeSubjects: [null, null], allocationModes: ['rule', 'self_claim'],
  });
});
