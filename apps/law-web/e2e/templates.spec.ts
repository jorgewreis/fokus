import { expect, test } from '@playwright/test';
import { authorization, mockApi, signedIn, type Replies } from './support';

const templateId = '6f1c0f7e-6a1e-4d55-9d7b-2a3b4c5d6e7f';
const template = {
  id: templateId, name: 'Expedição padrão', status: 'active' as const, currentVersion: 2,
  versions: [
    { number: 1, publishedAt: '2026-12-01T12:00:00.000Z', tasks: [
      { position: 1, title: 'Intimar', dueInDays: 5 }, { position: 2, title: 'Certificar', dueInDays: 2 },
    ] },
    { number: 2, publishedAt: '2026-12-03T12:00:00.000Z', tasks: [
      { position: 1, title: 'Intimar', dueInDays: 7 }, { position: 2, title: 'Publicar', dueInDays: 3 },
    ] },
  ],
};
const ouvirModel = {
  id: 'model-ouvir', name: 'Ouvir partes', status: 'active' as const, currentVersion: 1,
  versions: [{ number: 1, publishedAt: '2026-12-03T12:00:00.000Z', points: 2, minimumPriority: 'low', maximumDays: 4, overdueDaysPerLevel: 5, rules: [] }],
};
const lead: Replies = {
  ...signedIn,
  'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: [...authorization.permissions, 'work.catalog.manage'] } },
  'GET /workspaces/space/expedition-templates': { status: 200, body: [template] },
  'GET /workspaces/space/task-models': { status: 200, body: [ouvirModel] },
  [`GET /workspaces/space/expedition-templates/${templateId}/open-expeditions`]: { status: 200, body: [] },
};

test('hides the expedition templates from profiles that do not manage the catalog', async ({ page }) => {
  const calls = await mockApi(page, signedIn);
  await page.goto('/templates');

  await expect(page.getByRole('heading', { name: 'Sem permissão para ver os modelos' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Modelos de expedição' })).toHaveCount(0);
  expect(calls.some((call) => call.key.includes('expedition-templates'))).toBe(false);
});

test('publishes a new version as a draft and compares it with the previous one', async ({ page }) => {
  const calls = await mockApi(page, {
    ...lead,
    [`POST /workspaces/space/expedition-templates/${templateId}/versions`]: { status: 200, body: template },
  });
  await page.goto('/templates');
  await page.getByRole('tab', { name: 'Modelos de expedição' }).click();
  await expect(page.getByRole('navigation', { name: 'Navegação principal' }).getByRole('link', { name: 'Modelos', exact: true })).toHaveAttribute('aria-current', 'page');

  await page.getByRole('button', { name: 'Nova versão', exact: true }).click();
  const editor = page.getByRole('form', { name: 'Nova versão de Expedição padrão' });
  await editor.getByRole('button', { name: 'Remover tarefa 2' }).click();
  await editor.getByRole('button', { name: 'Adicionar tarefa' }).click();
  await editor.getByRole('combobox', { name: 'Tarefa 2', exact: true }).selectOption('Ouvir partes');
  await expect(editor.getByLabel('Prazo da tarefa 2')).toHaveText('4 dias');
  await expect(editor.getByText('Incluída: Ouvir partes, em 4 dias')).toBeVisible();
  await editor.getByRole('button', { name: 'Publicar versão 3' }).click();

  await expect.poll(() => calls.find((call) => call.key.endsWith('/versions'))?.body).toEqual({
    tasks: [{ title: 'Intimar', dueInDays: 7 }, { title: 'Ouvir partes', dueInDays: 4, taskModelId: 'model-ouvir' }],
  });

  await expect(page.getByText('Prazo alterado: Intimar, de 5 para 7 dias')).toBeVisible();
  await expect(page.getByText('Removida: Certificar, que tinha 2 dias')).toBeVisible();
  await expect(page.getByText('Incluída: Publicar, em 3 dias')).toBeVisible();
});

test('archives a model only after an explicit confirmation', async ({ page }) => {
  const calls = await mockApi(page, {
    ...lead,
    [`DELETE /workspaces/space/expedition-templates/${templateId}`]: { status: 204 },
  });
  await page.goto('/templates');
  await page.getByRole('tab', { name: 'Modelos de expedição' }).click();

  await page.getByLabel('Mais ações do modelo').click();
  await page.getByRole('button', { name: 'Arquivar', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Confirmar arquivamento' })).toBeVisible();
  expect(calls.some((call) => call.key.startsWith('DELETE'))).toBe(false);
  await page.getByRole('button', { name: 'Confirmar arquivamento' }).click();

  await expect.poll(() => calls.find((call) => call.key.startsWith('DELETE'))?.body).toEqual({ permanent: false });
});

test('summarises the templates with indicators and an insight', async ({ page }) => {
  await mockApi(page, lead);
  await page.goto('/templates');
  await page.getByRole('tab', { name: 'Modelos de expedição' }).click();
  const summary = page.getByRole('region', { name: 'Resumo dos modelos' });
  await expect(summary).toContainText('Modelos ativos1modelo');
  await expect(summary).toContainText('Versões publicadas2versões');
  await expect(summary).toContainText('Prazo médio5dias');
  await expect(summary).toContainText('O modelo “Expedição padrão” é o mais extenso, com 2 tarefas na versão 2');
});

test('marks a task as conditional on a template question and publishes it with the version', async ({ page }) => {
  const calls = await mockApi(page, {
    ...lead,
    [`POST /workspaces/space/expedition-templates/${templateId}/versions`]: { status: 200, body: template },
  });
  await page.goto('/templates');
  await page.getByRole('tab', { name: 'Modelos de expedição' }).click();
  await page.getByRole('button', { name: 'Nova versão', exact: true }).click();
  const editor = page.getByRole('form', { name: 'Nova versão de Expedição padrão' });
  await editor.getByRole('button', { name: 'Adicionar pergunta' }).click();
  await editor.getByRole('textbox', { name: 'Pergunta 1' }).fill('O réu está preso?');
  await editor.getByRole('combobox', { name: 'Entrada da tarefa 2' }).selectOption('conditional');
  await editor.getByRole('combobox', { name: 'Pergunta da condição 1 da tarefa 2' }).selectOption('0');
  await editor.getByRole('combobox', { name: 'Entrada da tarefa 1' }).selectOption('always');
  await editor.getByRole('button', { name: 'Adicionar pergunta' }).click();
  await editor.getByRole('textbox', { name: 'Pergunta 2' }).fill('Há advogado constituído?');
  await editor.getByRole('button', { name: 'Adicionar condição' }).click();
  await editor.getByRole('combobox', { name: 'Ligação da condição 2 da tarefa 2' }).selectOption('or');
  await editor.getByRole('combobox', { name: 'Resposta da condição 2 da tarefa 2' }).selectOption('no');
  await editor.getByRole('combobox', { name: 'Pergunta da condição 2 da tarefa 2' }).selectOption('1');
  await editor.getByRole('button', { name: 'Publicar versão 3' }).click();
  await expect.poll(() => calls.find((call) => call.key.endsWith('/versions'))?.body).toEqual({
    tasks: [{ title: 'Intimar', dueInDays: 7 }, { title: 'Publicar', dueInDays: 3, entry: 'conditional',
      conditions: [{ question: 1, answer: 'yes' }, { question: 2, answer: 'no', join: 'or' }] }],
    questions: ['O réu está preso?', 'Há advogado constituído?'],
  });
});

test('refuses a conditional task whose question was removed', async ({ page }) => {
  const calls = await mockApi(page, lead);
  await page.goto('/templates');
  await page.getByRole('tab', { name: 'Modelos de expedição' }).click();
  await page.getByRole('button', { name: 'Nova versão', exact: true }).click();
  const editor = page.getByRole('form', { name: 'Nova versão de Expedição padrão' });
  await editor.getByRole('button', { name: 'Adicionar pergunta' }).click();
  await editor.getByRole('textbox', { name: 'Pergunta 1' }).fill('O réu está preso?');
  await editor.getByRole('combobox', { name: 'Entrada da tarefa 2' }).selectOption('conditional');
  await editor.getByRole('combobox', { name: 'Pergunta da condição 1 da tarefa 2' }).selectOption('0');
  await editor.getByRole('button', { name: 'Remover pergunta 1' }).click();
  await editor.getByRole('button', { name: 'Publicar versão 3' }).click();
  await expect(editor.getByRole('alert')).toContainText('Escolha a pergunta da tarefa condicional 2');
  expect(calls.some((call) => call.key.endsWith('/versions'))).toBe(false);
});

test('reviews and migrates an open expedition that still uses an older version', async ({ page }) => {
  let open = [{ id: 'exp-1', processCnj: '0000832-36.1997.8.19.0001', version: 1, tasks: [
    { position: 1, title: 'Intimar', dueInDays: 5, done: true }, { position: 2, title: 'Certificar', dueInDays: 2, done: false },
  ] }];
  const calls = await mockApi(page, {
    ...lead,
    [`GET /workspaces/space/expedition-templates/${templateId}/open-expeditions`]: () => ({ status: 200, body: open }),
    'POST /workspaces/space/expeditions/exp-1/migrate-template': () => { open = []; return { status: 204 }; },
  });
  await page.goto('/templates');
  await page.getByRole('tab', { name: 'Modelos de expedição' }).click();
  const section = page.getByRole('region', { name: 'Expedições abertas em versão anterior' });
  await expect(section.getByText('0000832-36.1997.8.19.0001').first()).toBeVisible();
  await expect(section.getByText('1 de 2 tarefas concluídas')).toBeVisible();
  await section.getByRole('button', { name: 'Revisar e migrar' }).click();
  const review = page.getByRole('region', { name: /Revisar migração de 0000832/ });
  await expect(review.getByText('Preservada')).toBeVisible();
  await expect(review.getByText('Intimar (concluída): mantém 5 dias e a produção registrada')).toBeVisible();
  await expect(review.getByText('Certificar passa a Publicar, com prazo de 3 dias')).toBeVisible();
  await review.getByRole('button', { name: 'Migrar para a versão 2' }).click();
  await expect(section.getByRole('status')).toContainText('passou para a versão 2');
  await expect(section.getByText('Nenhuma expedição aberta usa uma versão anterior deste modelo.')).toBeVisible();
  expect(calls.some((call) => call.key === 'POST /workspaces/space/expeditions/exp-1/migrate-template')).toBe(true);
});

test('shows when each task of the published version enters and how its deadline is counted', async ({ page }) => {
  const conditional = { ...template, versions: [template.versions[0], { number: 2, publishedAt: '2026-12-03T12:00:00.000Z', questions: ['O réu está preso?'], tasks: [
    { position: 1, title: 'Intimar', dueInDays: 1, deadlineRule: 'CPC_219' }, { position: 2, title: 'Publicar', dueInDays: 3, entry: 'optional' },
    { position: 3, title: 'Escolta', dueInDays: 2, deadlineRule: 'CPP_798', entry: 'conditional', conditions: [{ question: 1, answer: 'no' }] },
  ] }] };
  await mockApi(page, { ...lead, 'GET /workspaces/space/expedition-templates': { status: 200, body: [conditional] } });
  await page.goto('/templates');
  await page.getByRole('tab', { name: 'Modelos de expedição' }).click();
  const rows = page.getByRole('table', { name: 'Tarefas da versão 2' }).locator('tbody tr');
  await expect(rows.nth(0)).toContainText('1 dia útil');
  await expect(rows.nth(0)).toContainText('Sempre');
  await expect(rows.nth(1)).toContainText('Se quem cria marcar');
  await expect(rows.nth(2)).toContainText('2 dias corridos');
  await expect(rows.nth(2)).toContainText('Se “O réu está preso?” for não');
});
