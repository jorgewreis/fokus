import { expect, test } from '@playwright/test';
import { authorization, completeDocumentStep, mockApi, signedIn } from './support';

const cnj = '0000001-59.2026.8.05.0001';
const lead = {
  ...signedIn,
  'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: [...authorization.permissions, 'work.catalog.manage', 'work.create', 'process.read'] } },
  [`GET /processes/${cnj}`]: { status: 200, body: { className: null, subjects: [], defendantName: 'Réu Sintético', legalPriorities: [] } },
  'GET /workspaces/space/task-models': { status: 200, body: [] },
  'GET /workspaces/space/expedition-templates': { status: 200, body: [
    { id: 'template', name: 'Modelo sintético', status: 'active', currentVersion: 1, versions: [
      { number: 1, publishedAt: '2026-12-01T12:00:00.000Z', tasks: [
        { position: 1, title: 'Minutar', dueInDays: 2 },
        { position: 2, title: 'Expedir', dueInDays: 5 },
      ] },
    ] },
  ] },
};

test('shows composed stages when creating an expedition from the linked template', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-10T15:00:00.000Z'));
  await mockApi(page, lead);
  await page.goto('/tasks');
  await page.getByRole('button', { name: 'Nova', exact: true }).click();
  await page.getByRole('button', { name: 'Nova expedição' }).click();
  const panel = page.getByRole('dialog', { name: 'Nova expedição' });
  await panel.getByLabel('Número do processo (CNJ)').fill(cnj);
  await panel.getByRole('combobox', { name: /^Origem/ }).selectOption('Audiência');
  await panel.getByLabel('Determinação').selectOption('Expedir');
  await completeDocumentStep(panel);
  await panel.getByLabel('Modelo').selectOption('template');
  await expect(panel.getByRole('list', { name: 'Etapas de Minutar' })).toContainText('Redigir');
  await expect(panel.getByRole('list', { name: 'Etapas de Expedir' })).toContainText('Enviar');
  await panel.getByRole('button', { name: 'Revisar e criar' }).click();
  await expect(panel.getByRole('heading', { name: 'Conferir expedição' })).toBeFocused();
  await expect(panel.getByRole('list', { name: 'Etapas de Minutar' })).toContainText('Conferir');
  await expect(panel).toContainText('Data inicial da expedição conjunta');
});
