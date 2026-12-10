import { expect, test } from '@playwright/test';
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

test('shows the task model with points, minimum priority, maximum deadline and ordered rules', async ({ page }) => {
  await mockApi(page, lead);
  await page.goto('/templates');
  const form = page.getByRole('form', { name: 'Modelo Minutar o documento' });
  await expect(form.getByLabel('Pontuação (1 a 5)')).toHaveValue('3');
  await expect(form.getByLabel('Prioridade mínima')).toHaveValue('medium');
  await expect(form.getByLabel('Prazo máximo de execução')).toHaveValue('10');
  await expect(form.getByLabel('Dias vencidos por nível')).toHaveValue('5');
  await expect(form).toContainText('Classe do ato: Citação');
});

test('publishes a new version with the edited points and a second rule', async ({ page }) => {
  const calls = await mockApi(page, {
    ...lead,
    'PUT /workspaces/space/task-models/model-1': { status: 200, body: { ...model, currentVersion: 4 } },
  });
  await page.goto('/templates');
  const form = page.getByRole('form', { name: 'Modelo Minutar o documento' });
  await form.getByLabel('Pontuação (1 a 5)').selectOption('4');
  await form.getByRole('button', { name: 'Adicionar regra' }).click();
  await form.getByRole('button', { name: 'Publicar versão 4' }).click();
  await expect.poll(() => calls.find((call) => call.key === 'PUT /workspaces/space/task-models/model-1')?.body).toMatchObject({
    points: 4, minimumPriority: 'medium', maximumDays: 10, overdueDaysPerLevel: 5,
    rules: [{ criterion: 'role', role: 'lead' }, { criterion: 'least_loaded', role: 'server' }],
  });
});

test('edits the ordered stages and publishes them with the new version', async ({ page }) => {
  const withStages = { ...model, versions: [{ ...model.versions[0], stages: [{ position: 1, name: 'Em minuta', maximumDays: 3, notify: 'assignee' }] }] };
  const calls = await mockApi(page, {
    ...lead,
    'GET /workspaces/space/task-models': { status: 200, body: [withStages] },
    'PUT /workspaces/space/task-models/model-1': { status: 200, body: { ...withStages, currentVersion: 4 } },
  });
  await page.goto('/templates');
  const form = page.getByRole('form', { name: 'Modelo Minutar o documento' });
  await expect(form.getByLabel('Nome do estado 1')).toHaveValue('Em minuta');
  await expect(form.getByText('Concluída (final, fixa)', { exact: false })).toBeVisible();
  await form.getByRole('button', { name: 'Adicionar estado' }).click();
  await form.getByLabel('Nome do estado 2').fill('Em revisão');
  await form.getByLabel('Tempo máximo do estado 2').fill('2');
  await form.getByLabel('Quem é avisado no estado 2').selectOption('both');
  await form.getByRole('button', { name: 'Publicar versão 4' }).click();
  await expect.poll(() => calls.find((call) => call.key === 'PUT /workspaces/space/task-models/model-1')?.body).toMatchObject({
    stages: [{ name: 'Em minuta', maximumDays: 3, notify: 'assignee' }, { name: 'Em revisão', maximumDays: 2, notify: 'both' }],
  });
});

test('configures nature, proof and destinations of a state', async ({ page }) => {
  const withStages = { ...model, versions: [{ ...model.versions[0], stages: [
    { position: 1, name: 'Em minuta', maximumDays: 3, notify: 'assignee', nature: 'common', requiresProof: false, transitions: [2] },
    { position: 2, name: 'Aguardando assinatura', maximumDays: 2, notify: 'lead', nature: 'common', requiresProof: false, transitions: [1, 0] },
  ] }] };
  const calls = await mockApi(page, {
    ...lead,
    'GET /workspaces/space/task-models': { status: 200, body: [withStages] },
    'PUT /workspaces/space/task-models/model-1': { status: 200, body: { ...withStages, currentVersion: 4 } },
  });
  await page.goto('/templates');
  const form = page.getByRole('form', { name: 'Modelo Minutar o documento' });
  await expect(form.getByLabel('Caminho do fluxo')).toContainText('Em minuta');
  await form.getByLabel('Natureza do estado 2').selectOption('signature');
  await form.getByLabel('exige anexo assinado').check();
  await form.getByRole('button', { name: 'Adicionar estado' }).click();
  await form.getByLabel('Nome do estado 3').fill('Aguardando envio');
  await form.getByLabel('Natureza do estado 3').selectOption('dispatch');
  await form.getByRole('button', { name: 'Publicar versão 4' }).click();
  await expect.poll(() => calls.find((call) => call.key === 'PUT /workspaces/space/task-models/model-1')?.body).toMatchObject({
    stages: [
      { name: 'Em minuta', nature: 'common', requiresProof: false },
      { name: 'Aguardando assinatura', nature: 'signature', requiresProof: true },
      { name: 'Aguardando envio', nature: 'dispatch', requiresProof: false },
    ],
  });
});

test('requires each stage deadline and keeps the maximum time at or above their sum', async ({ page }) => {
  const withStages = { ...model, versions: [{ ...model.versions[0], stages: [{ position: 1, name: 'Expedir', maximumDays: 8, notify: 'assignee' }] }] };
  const calls = await mockApi(page, { ...lead, 'GET /workspaces/space/task-models': { status: 200, body: [withStages] } });
  await page.goto('/templates');
  const form = page.getByRole('form', { name: 'Modelo Minutar o documento' });
  await expect(form.getByText('Soma dos tempos dos estados: 8 de 10 dias')).toBeVisible();
  await form.getByRole('button', { name: 'Adicionar estado' }).click();
  await form.getByLabel('Nome do estado 2').fill('Assinar');
  await form.getByLabel('Tempo máximo do estado 2').fill('');
  await form.getByRole('button', { name: 'Publicar versão 4' }).click();
  await expect(form.getByRole('alert')).toContainText('Informe o prazo da etapa 2, de 1 a 90 dias');
  await form.getByLabel('Tempo máximo do estado 2').fill('3');
  await form.getByRole('button', { name: 'Publicar versão 4' }).click();
  await expect(form.getByRole('alert')).toContainText('não pode ser menor que a soma dos prazos das etapas (11 dias)');
  expect(calls.some((call) => call.key.startsWith('PUT '))).toBe(false);
});

test('blocks publishing a model with an invalid deadline', async ({ page }) => {
  const calls = await mockApi(page, lead);
  await page.goto('/templates');
  const form = page.getByRole('form', { name: 'Modelo Minutar o documento' });
  await form.getByLabel('Prazo máximo de execução').fill('0');
  await form.getByRole('button', { name: 'Publicar versão 4' }).click();
  await expect(form.getByRole('alert')).toContainText('prazo máximo');
  expect(calls.some((call) => call.key.startsWith('PUT'))).toBe(false);
});

test('shows one registry per tab and no demonstration composition', async ({ page }) => {
  await mockApi(page, lead);
  await page.goto('/templates');
  await expect(page.getByRole('tab', { name: 'Modelos de tarefa' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('form', { name: 'Modelo Minutar o documento' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Modelos de expedição publicados' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Composição sintética' })).toHaveCount(0);

  await page.getByRole('tab', { name: 'Modelos de expedição' }).click();
  await expect(page.getByRole('heading', { name: 'Modelos de expedição publicados' })).toBeVisible();
  await expect(page.getByRole('form', { name: 'Modelo Minutar o documento' })).toHaveCount(0);
});
