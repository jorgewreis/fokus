import { expect, test, type Page } from '@playwright/test';
import { authorization, mockApi, signedIn } from './support';

const model = {
  id: 'model-1', name: 'Minutar o documento', status: 'active', currentVersion: 3,
  versions: [{
    number: 3, publishedAt: '2026-12-01T12:00:00.000Z', points: 3, minimumPriority: 'medium', maximumDays: 10, overdueDaysPerLevel: 5,
    rules: [{ position: 1, criterion: 'role', role: 'lead', conditions: { actClasses: ['Citação'], priorities: ['high'] } }],
  }],
};
const lead = {
  ...signedIn,
  'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: [...authorization.permissions, 'work.catalog.manage'] } },
  'GET /workspaces/space/expedition-templates': { status: 200, body: [] },
  'GET /workspaces/space/task-models': { status: 200, body: [model] },
};

const openForm = async (page: Page) => {
  await page.goto('/templates');
  await page.getByRole('tab', { name: /^Tarefas/ }).click();
  return page.getByRole('form', { name: 'Modelo Minutar o documento' });
};

test('shows the task model with points and deadline, and asks who does it when it still uses the old rules', async ({ page }) => {
  await mockApi(page, lead);
  const form = await openForm(page);
  await expect(form.getByLabel('Pontuação (1 a 5)')).toHaveValue('3');
  await expect(form.getByLabel('Prazo em dias')).toHaveValue('10');
  await expect(form.getByLabel('Prioridade mínima')).toHaveValue('medium');
  await expect(form).toContainText('ainda distribui pelas regras antigas: papel chefia (atos Citação, prioridade Alta)');
  await form.getByRole('button', { name: 'Publicar versão 4' }).click();
  await expect(form.getByRole('alert')).toContainText('Escolha o setor que faz a tarefa.');
});

test('publishes a version done by a sector, then by the person who signs', async ({ page }) => {
  const calls = await mockApi(page, { ...lead, 'PUT /workspaces/space/task-models/model-1': { status: 200, body: { ...model, currentVersion: 4 } } });
  const form = await openForm(page);
  await form.getByLabel('Pontuação (1 a 5)').selectOption('4');
  await form.getByRole('combobox', { name: 'Setor' }).selectOption({ label: 'Gabinete' });
  await expect(form).toContainText('menos pontos nos últimos 30 dias');
  await form.getByRole('button', { name: 'Publicar versão 4' }).click();
  await expect.poll(() => calls.findLast((call) => call.key.startsWith('PUT'))?.body).toEqual({
    name: 'Minutar o documento', points: 4, minimumPriority: 'medium', maximumDays: 10, overdueDaysPerLevel: 5, isSignature: false, sectorId: 's-gabinete', rules: [],
  });
  await form.getByRole('radio', { name: 'Pessoa' }).check();
  await form.getByRole('combobox', { name: 'Pessoa' }).selectOption({ label: 'Servidora Sintética' });
  await form.getByLabel('É assinatura').check();
  await expect(form).toContainText('Quem faz é quem assina');
  await form.getByRole('button', { name: 'Publicar versão 4' }).click();
  await expect.poll(() => calls.findLast((call) => call.key.startsWith('PUT'))?.body).toMatchObject({ isSignature: true, rules: [{ criterion: 'user', assigneeSubject: 'server-synthetic' }] });
});

test('marks the task as a defense term, which counts twice for the public defender', async ({ page }) => {
  const calls = await mockApi(page, { ...lead, 'PUT /workspaces/space/task-models/model-1': { status: 200, body: { ...model, currentVersion: 4 } } });
  const form = await openForm(page);
  await form.getByRole('combobox', { name: 'Setor' }).selectOption({ label: 'Gabinete' });
  const owner = form.getByRole('combobox', { name: 'De quem é o prazo' });
  await expect(owner).toHaveValue('parties');
  await owner.selectOption({ label: 'Do ente público ou do Ministério Público' });
  await expect(form).toContainText('Os dias contam em dobro nos processos da Vara Cível, de Família e da Fazenda Pública.');
  await form.getByRole('button', { name: 'Publicar versão 4' }).click();
  const sent = () => calls.findLast((call) => call.key.startsWith('PUT'))?.body as Record<string, unknown> | undefined;
  await expect.poll(sent).toMatchObject({ maximumDays: 10, publicTerm: true });
  expect(sent()).not.toHaveProperty('defenseTerm');
  await owner.selectOption({ label: 'Da defesa' });
  await expect(form).toContainText('Quando houver Defensor público entre as pessoas do processo, os dias contam em dobro.');
  await form.getByRole('button', { name: 'Publicar versão 4' }).click();
  await expect.poll(() => calls.findLast((call) => call.key.startsWith('PUT'))?.body).toMatchObject({ maximumDays: 10, defenseTerm: true });
  expect(sent()).not.toHaveProperty('publicTerm');
});

test('blocks publishing a model with an invalid deadline', async ({ page }) => {
  const calls = await mockApi(page, lead);
  await page.goto('/templates');
  await page.getByRole('tab', { name: /^Tarefas/ }).click();
  const form = page.getByRole('form', { name: 'Modelo Minutar o documento' });
  await form.getByLabel('Prazo em dias').fill('0');
  await form.getByRole('button', { name: 'Publicar versão 4' }).click();
  await expect(form.getByRole('alert')).toContainText('prazo máximo');
  expect(calls.some((call) => call.key.startsWith('PUT'))).toBe(false);
});

test('shows one registry per tab, expeditions first', async ({ page }) => {
  await mockApi(page, lead);
  await page.goto('/templates');
  await expect(page.getByRole('tab', { name: /^Expedições/ })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('form', { name: 'Modelo Minutar o documento' })).toHaveCount(0);
  await page.getByRole('tab', { name: /^Tarefas/ }).click();
  await expect(page.getByRole('form', { name: 'Modelo Minutar o documento' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Modelos de expedição' })).toHaveCount(0);
});

