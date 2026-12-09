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

test('creates a complete task with stages and composes an expedition model from it', async ({ page }) => {
  await mockApi(page, lead);
  await page.goto('/templates');
  await expect(page.getByRole('heading', { name: 'Composição sintética' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Biblioteca de tarefas' })).toContainText('Minutar');
  await expect(page.getByRole('region', { name: 'Prévia dos modelos compostos' })).toContainText('Redigir');

  const taskForm = page.getByRole('form', { name: 'Nova tarefa completa' });
  await taskForm.getByLabel('Título').fill('Certificar saída');
  await taskForm.getByLabel('Prazo em dias').fill('3');
  await taskForm.getByLabel('Nome da etapa 1').fill('Coletar');
  await taskForm.getByLabel('O que a etapa 1 faz').fill('Reúne os comprovantes da saída.');
  await taskForm.getByRole('button', { name: 'Adicionar etapa' }).click();
  await taskForm.getByLabel('Nome da etapa 2').fill('Assinar');
  await taskForm.getByLabel('O que a etapa 2 faz').fill('Registra a certificação no controle.');
  await taskForm.getByRole('button', { name: 'Incluir tarefa' }).click();
  await expect(page.getByRole('list', { name: 'Biblioteca de tarefas' })).toContainText('Certificar saída');
  await expect(page.getByRole('list', { name: 'Biblioteca de tarefas' })).toContainText('Coletar');

  const modelForm = page.getByRole('form', { name: 'Novo modelo composto' });
  await modelForm.getByLabel('Nome do modelo').fill('Modelo de certificação');
  await modelForm.getByRole('checkbox', { name: /Certificar saída/ }).check();
  await modelForm.getByRole('checkbox', { name: /Minutar/ }).check();
  await modelForm.getByRole('button', { name: 'Incluir modelo' }).click();
  await expect(page.getByRole('list', { name: 'Modelos compostos' })).toContainText('Modelo de certificação');
  await expect(page.getByRole('region', { name: 'Prévia dos modelos compostos' })).toContainText('Assinar');
});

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
