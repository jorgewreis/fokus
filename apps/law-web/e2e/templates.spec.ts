import { expect, test, type Page } from '@playwright/test';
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

const forecast = (_url: URL, body: unknown) => ({ status: 200, body: { start: '2027-03-01T15:00:00.000Z', dues: (body as { tasks: unknown[] }).tasks.map((_, index) => `2027-03-0${index + 3}T23:59:59.000Z`) } });
const act = (name: string, suggested: string | null) => ({ act: name, enabled: true, sectorId: null, sectorArchived: false, templateId: suggested, movements: [], uses: 0 });
const builder: Replies = {
  ...lead,
  'GET /sector-move-acts': { status: 200, body: { sectors: [], entrySectorId: null, acts: [act('Despacho', templateId), act('Decisão', null)] } },
  'PUT /sector-move-acts': (_url: URL, body: unknown) => ({ status: 200, body: { acts: (body as { acts: object[] }).acts.map((item) => ({ ...act('', null), ...item, movements: [] })) } }),
  'POST /workspaces/space/expedition-templates/forecast': forecast,
  [`POST /workspaces/space/expedition-templates/${templateId}/versions`]: { status: 200, body: { ...template, currentVersion: 3 } },
};
const editTemplate = async (page: Page) => {
  await page.goto('/templates');
  await page.getByLabel('Ações de Expedição padrão').click();
  await page.getByRole('dialog', { name: 'Ações de Expedição padrão' }).getByRole('button', { name: 'Editar' }).click();
};

test('lists the templates as a chain of tasks, with the act that suggests each one', async ({ page }) => {
  await mockApi(page, builder);
  await page.goto('/templates');
  await expect(page.getByRole('navigation', { name: 'Navegação principal' }).getByRole('link', { name: 'Modelos', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('tab', { name: 'Expedições 1' })).toHaveAttribute('aria-selected', 'true');
  const card = page.getByRole('list', { name: 'Modelos de expedição' }).locator(':scope > li');
  await expect(card).toContainText('Sugerido em Despacho · 2 tarefas');
  await expect(card.locator('.template-chain span')).toHaveText(['Intimar', 'Publicar']);
});

test('builds the next version: order, simultaneous tasks, free options and the act, and saves the draft on the way', async ({ page }) => {
  const drafts: unknown[] = [];
  await mockApi(page, builder);
  await page.route('**/expedition-template-drafts/*', (route) => { drafts.push(route.request().postDataJSON()); return route.fulfill({ status: 204 }); });
  await editTemplate(page);
  await expect(page.getByText('Rascunho da versão 3. A versão 2 continua valendo até você publicar.')).toBeVisible();
  await page.getByLabel('Ato que sugere').selectOption('Decisão');
  await page.getByLabel('Prioridade mínima').selectOption('high');

  await page.getByRole('button', { name: 'Adicionar tarefa' }).click();
  await page.getByRole('combobox', { name: 'Tarefa', exact: true }).selectOption('Ouvir partes');
  await page.getByRole('button', { name: 'Adicionar pergunta' }).click();
  await page.getByLabel('Texto da pergunta 1').fill('Como enviar?');
  await page.getByLabel('Opção 1 da pergunta 1').fill('Pelo sistema');
  await page.getByLabel('Opção 2 da pergunta 1').fill('Por e-mail');
  const third = page.getByRole('article', { name: 'Ouvir partes' });
  await third.getByRole('radio', { name: 'Depende' }).check({ force: true });
  await third.getByLabel('Resposta da condição 1').selectOption({ label: 'Por e-mail' });
  await third.getByRole('button', { name: 'Pronto' }).click();
  await expect(third).toContainText('Se “Como enviar?” for “Por e-mail”');
  await page.getByRole('button', { name: 'Editar Publicar' }).click();
  await page.getByLabel('Fazer junto com a próxima').check();
  await expect(page.getByText('Feitas ao mesmo tempo')).toBeVisible();
  await expect(page.getByRole('complementary', { name: 'Como vai ficar' })).toContainText('03/03');
  await expect(page.getByText('Rascunho salvo.')).toBeVisible();
  expect((drafts.at(-1) as { templateId: string; content: { act: string; tasks: unknown[] } })).toMatchObject({ templateId, content: { act: 'Decisão', minimumPriority: 'high' } });

  await page.getByRole('button', { name: 'Publicar' , exact: true }).click();
  // "Intimar" e "Publicar" vieram de antes do cadastro de tarefas: a tela pede a escolha.
  await expect(page.locator('.tasks-alert')).toContainText('Há tarefa fora do cadastro');
});

test('publishes a version with the steps, the options and the act that suggests it', async ({ page }) => {
  const models = ['Intimar', 'Publicar'].map((name, index) => ({ ...ouvirModel, id: `m${index}`, name }));
  const calls = await mockApi(page, { ...builder, 'GET /workspaces/space/task-models': { status: 200, body: [...models, ouvirModel] } });
  await page.route('**/expedition-template-drafts/*', (route) => route.fulfill({ status: 204 }));
  await editTemplate(page);
  await page.getByLabel('Nome', { exact: true }).fill('Expedição revista');
  await page.getByLabel('Ato que sugere').selectOption('Decisão');
  await page.getByRole('button', { name: 'Descer Intimar' }).click();
  await page.getByRole('button', { name: 'Editar Publicar' }).click();
  await page.getByLabel('Fazer junto com a próxima').check();
  await page.getByRole('button', { name: 'Publicar', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'publicado, versão 3' })).toBeVisible();
  expect(calls.find((call) => call.key.endsWith('/versions'))?.body).toMatchObject({ name: 'Expedição revista', minimumPriority: 'low', overdueDaysPerLevel: 5, questions: [],
    tasks: [{ title: 'Publicar', dueInDays: 4 }, { title: 'Intimar', dueInDays: 4, startsWithPrevious: true }] });
  const acts = (calls.findLast((call) => call.key === 'PUT /sector-move-acts')?.body as { acts: { act: string; templateId: string | null }[] }).acts;
  expect(acts.map((item) => [item.act, item.templateId])).toEqual([['Despacho', null], ['Decisão', templateId]]);
});

test('creates a task without leaving the template, and drops the conditions of a removed question', async ({ page }) => {
  const created = { ...ouvirModel, id: 'model-novo', name: 'Protocolar' };
  let models = [ouvirModel];
  const calls = await mockApi(page, { ...builder, 'GET /workspaces/space/task-models': () => ({ status: 200, body: models }),
    'POST /workspaces/space/task-models': () => { models = [...models, created]; return { status: 201, body: created }; } });
  await page.route('**/expedition-template-drafts/*', (route) => route.fulfill({ status: 204 }));
  await page.goto('/templates');
  await page.getByRole('button', { name: 'Novo modelo' }).click();
  await page.getByRole('button', { name: 'Adicionar tarefa' }).click();
  await page.getByRole('combobox', { name: 'Tarefa', exact: true }).selectOption('Nova tarefa…');
  const form = page.getByRole('group', { name: 'Nova tarefa' });
  await form.getByLabel('Nome da tarefa').fill('Protocolar');
  await form.getByLabel('Prazo em dias').fill('4');
  // O modelo novo deixa a contagem para a competência do processo; quem cria pode fixar uma das duas.
  await expect(form.getByLabel('Contagem').locator('option')).toHaveText(['Conforme a competência do processo', 'Dias corridos (CPP, art. 798)', 'Dias úteis (CPC, art. 219)']);
  await expect(form.getByLabel('Contagem')).toHaveValue('COMPETENCE');
  await form.getByRole('button', { name: 'Criar tarefa' }).click();
  await expect(form.getByRole('alert')).toContainText('Escolha o setor que faz a tarefa.');
  await form.getByRole('combobox', { name: 'Setor' }).selectOption({ label: 'Cartório' });
  await form.getByLabel('Gera número ao concluir').check();
  await form.getByRole('button', { name: 'Criar tarefa' }).click();
  const card = page.getByRole('article', { name: 'Protocolar' });
  await expect(card).toContainText('2 pontos');
  expect(calls.find((call) => call.key === 'POST /workspaces/space/task-models')?.body).toMatchObject({ name: 'Protocolar', maximumDays: 4, deadlineRule: 'COMPETENCE', points: 1, sectorId: 's-cartorio', rules: [], numberTypeId: 'type-oficio' });

  await page.getByRole('button', { name: 'Adicionar pergunta' }).click();
  await page.getByLabel('Texto da pergunta 1').fill('Preso?');
  await card.getByRole('radio', { name: 'Depende' }).check({ force: true });
  await page.getByRole('button', { name: 'Remover pergunta 1' }).click();
  await page.getByLabel('Nome', { exact: true }).fill('Modelo novo');
  await page.getByRole('button', { name: 'Publicar', exact: true }).click();
  await expect(page.locator('.tasks-alert')).toContainText('Escolha a pergunta e a resposta de que a tarefa 1 depende');
});

test('continues and discards a saved draft', async ({ page }) => {
  let drafts: object[] = [{ id: '20000000-0000-4000-8000-000000000001', templateId: null, updatedAt: '2026-12-20T12:00:00.000Z',
    content: { name: 'Preparação de audiência', tasks: [{ title: 'Ouvir partes', dueInDays: 4, taskModelId: 'model-ouvir' }], questions: [] } }];
  const working = { ...ouvirModel, versions: [{ ...ouvirModel.versions[0]!, deadlineRule: 'CPC_219' }] };
  const calls = await mockApi(page, { ...builder, 'GET /workspaces/space/task-models': { status: 200, body: [working] }, 'GET /workspaces/space/expedition-template-drafts': () => ({ status: 200, body: drafts }),
    'DELETE /workspaces/space/expedition-template-drafts/20000000-0000-4000-8000-000000000001': () => { drafts = []; return { status: 204 }; } });
  await page.goto('/templates');
  const cards = page.getByRole('list', { name: 'Modelos de expedição' }).locator(':scope > li');
  await expect(cards.first()).toContainText('ainda não pode ser usado');
  await page.getByLabel('Ações de Preparação de audiência').click();
  await page.getByRole('button', { name: 'Continuar' }).click();
  await expect(page.getByLabel('Nome', { exact: true })).toHaveValue('Preparação de audiência');
  // O rascunho não guarda a contagem: a previsão usa a do modelo de tarefa.
  await expect.poll(() => calls.findLast((call) => call.key.endsWith('/forecast'))?.body).toEqual({ tasks: [{ dueInDays: 4, deadlineRule: 'CPC_219' }] });
  await page.getByRole('button', { name: 'Voltar' }).click();
  await page.getByLabel('Ações de Preparação de audiência').click();
  await page.getByRole('button', { name: 'Descartar' }).click();
  await page.getByRole('button', { name: 'Descartar', exact: true }).last().click();
  await expect(cards).toHaveCount(1);
});

test('fits the phone, list and builder', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockApi(page, builder);
  await page.goto('/templates');
  await expect(page.locator('.template-card')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await editTemplate(page);
  await page.getByRole('button', { name: 'Editar Intimar' }).click();
  await page.getByRole('button', { name: 'Adicionar pergunta' }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test('compares two published versions', async ({ page }) => {
  await mockApi(page, lead);
  await page.goto('/templates');
  await page.getByLabel('Ações de Expedição padrão').click();
  await page.getByRole('button', { name: 'Versões' }).click();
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

  await page.getByLabel('Ações de Expedição padrão').click();
  await page.getByRole('dialog', { name: 'Ações de Expedição padrão' }).getByRole('button', { name: 'Arquivar' }).click();
  await expect(page.getByRole('region', { name: 'Confirmar arquivamento' })).toBeVisible();
  expect(calls.some((call) => call.key.startsWith('DELETE'))).toBe(false);
  await page.getByRole('button', { name: 'Confirmar arquivamento' }).click();

  await expect.poll(() => calls.find((call) => call.key.startsWith('DELETE'))?.body).toEqual({ permanent: false });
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
  await page.getByLabel('Ações de Expedição padrão').click();
  await page.getByRole('button', { name: 'Versões' }).click();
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
  const conditional = { ...template, versions: [template.versions[0], { number: 2, publishedAt: '2026-12-03T12:00:00.000Z', questions: [{ text: 'O réu está preso?', options: ['Sim', 'Não'] }], tasks: [
    { position: 1, title: 'Intimar', dueInDays: 1, deadlineRule: 'CPC_219' }, { position: 2, title: 'Publicar', dueInDays: 3, entry: 'optional' },
    { position: 3, title: 'Escolta', dueInDays: 2, deadlineRule: 'CPP_798', entry: 'conditional', conditions: [{ question: 1, option: 2 }] },
  ] }] };
  await mockApi(page, { ...lead, 'GET /workspaces/space/expedition-templates': { status: 200, body: [conditional] } });
  await page.goto('/templates');
  await page.getByLabel('Ações de Expedição padrão').click();
  await page.getByRole('button', { name: 'Versões' }).click();
  const rows = page.getByRole('table', { name: 'Tarefas da versão 2' }).locator('tbody tr');
  await expect(rows.nth(0)).toContainText('1 dia útil');
  await expect(rows.nth(0)).toContainText('Sempre');
  await expect(rows.nth(1)).toContainText('Se quem cria marcar');
  await expect(rows.nth(2)).toContainText('2 dias corridos');
  await expect(rows.nth(2)).toContainText('Se “O réu está preso?” for “Não”');
});

// Sugestões das competências (29/12/2026): ponto de partida que só vale depois de conferido e publicado.
test('opens a suggestion of the unit competences, registers a missing task from it and publishes with its origin', async ({ page }) => {
  const suggestions = page.getByRole('list', { name: 'Modelos sugeridos' }).locator(':scope > li');
  let models: object[] = [];
  let templates: object[] = [];
  const views = { canManage: true, prescription: 'offered', competences: [{ code: 'juizado_criminal', label: 'Juizado Especial Criminal', stage: 'available', status: 'active', since: null }] };
  const calls = await mockApi(page, { ...builder,
    'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: [...authorization.permissions, 'work.catalog.manage', 'process.read'] } },
    'GET /unit/competences': { status: 200, body: views },
    'GET /workspaces/space/expedition-templates': () => ({ status: 200, body: templates }),
    'GET /workspaces/space/task-models': () => ({ status: 200, body: models }),
    'POST /workspaces/space/task-models': (_url, body) => { const { name } = body as { name: string }; const created = { ...ouvirModel, id: `model-${models.length}`, name }; models = [...models, created]; return { status: 201, body: created }; },
    'POST /workspaces/space/expedition-templates': (_url, body) => { const { name, suggestion } = body as { name: string; suggestion: string }; templates = [{ ...template, name, suggestion, currentVersion: 1 }]; return { status: 201, body: templates[0]! }; } });
  await page.route('**/expedition-template-drafts/*', (route) => route.fulfill({ status: 204 }));
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/templates');
  // Poucas sugestões: as etapas já vêm abertas, na ordem do rito.
  await expect(suggestions).toHaveCount(6);
  await expect(page.locator('.template-stage h3')).toHaveText(['Citação e resposta', 'Audiência e provas', 'Sentença e recursos', 'Cumprimento e execução']);
  await expect(suggestions.nth(3)).toContainText('Juizado Especial Criminal · 5 tarefas');
  await expect(suggestions.nth(3)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  if (process.env.SHOTS) { await suggestions.first().scrollIntoViewIfNeeded(); await page.waitForTimeout(400); await page.screenshot({ path: `${process.env.SHOTS}/sugestoes.png` }); }
  await page.getByRole('button', { name: 'Conferir Acompanhamento de transação penal' }).click();
  await expect(page.getByText('art. 76, § 4º')).toBeVisible();
  // Nada é gravado só por abrir, e a tarefa fora do cadastro impede a publicação.
  await page.getByRole('button', { name: 'Publicar', exact: true }).click();
  await expect(page.locator('.tasks-alert')).toContainText('Há tarefa fora do cadastro');
  expect(calls.filter((call) => /^(POST|PUT)/.test(call.key) && !call.key.endsWith('/forecast'))).toEqual([]);
  for (const name of ['Aguardar cumprimento', 'Certificar cumprimento', 'Abrir vista ao Ministério Público', 'Fazer conclusão']) await page.getByRole('button', { name: `Remover ${name}` }).click();
  await page.getByRole('button', { name: 'Editar Incluir na lista de controle' }).click();
  await page.getByRole('combobox', { name: 'Tarefa', exact: true }).selectOption('Nova tarefa…');
  const form = page.getByRole('group', { name: 'Nova tarefa' });
  await expect(form.getByLabel('Nome da tarefa')).toHaveValue('Incluir na lista de controle');
  await expect(form.getByLabel('Prazo em dias')).toHaveValue('2');
  await form.getByRole('combobox', { name: 'Setor' }).selectOption({ label: 'Cartório' });
  await form.getByRole('button', { name: 'Criar tarefa' }).click();
  await expect(form).toHaveCount(0);
  await page.getByRole('button', { name: 'Publicar', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'publicado, versão 1' })).toBeVisible();
  expect(calls.find((call) => call.key === 'POST /workspaces/space/expedition-templates')?.body).toMatchObject({ name: 'Acompanhamento de transação penal', suggestion: 'jecrim_transacao', tasks: [{ title: 'Incluir na lista de controle' }] });
  await expect(suggestions).toHaveCount(5);
});

test('suggests to a criminal court only what it does not have yet, with the questions that choose the tasks', async ({ page }) => {
  const own = (name: string, index: number) => ({ ...template, id: `6f1c0f7e-6a1e-4d55-9d7b-2a3b4c5d6e${String(index).padStart(2, '0')}`, name });
  const calls = await mockApi(page, { ...builder,
    'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: [...authorization.permissions, 'work.catalog.manage', 'process.read'] } },
    'GET /unit/competences': { status: 200, body: { canManage: true, prescription: 'offered', competences: [{ code: 'criminal', label: 'Vara Criminal', stage: 'available', status: 'active', since: null }] } },
    'GET /workspaces/space/expedition-templates': { status: 200, body: ['Carta Expedida', 'Baixa Cedep', 'audiência de custódia'].map(own) } });
  await page.route('**/expedition-template-drafts/*', (route) => route.fulfill({ status: 204 }));
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/templates');
  const suggestions = page.getByRole('list', { name: 'Modelos sugeridos' }).locator(':scope > li');
  // Muitas sugestões: as etapas vêm fechadas, e o que a unidade já tem não aparece.
  await expect(page.locator('.template-stage > summary')).toHaveCount(6);
  await expect(suggestions.first()).toBeHidden();
  if (process.env.SHOTS) { await page.locator('.template-suggestions').scrollIntoViewIfNeeded(); await page.waitForTimeout(400); await page.screenshot({ path: `${process.env.SHOTS}/etapas.png` }); }
  await page.locator('.template-stage > summary', { hasText: 'Prisão e medidas urgentes' }).click();
  await expect(page.getByRole('list', { name: 'Modelos sugeridos: Prisão e medidas urgentes' }).getByRole('heading')).toHaveText(['Mandado de prisão', 'Alvará de soltura', 'Revisão da prisão preventiva', 'Concessão de medidas protetivas']);
  await expect(page.getByRole('listitem').filter({ has: page.getByRole('heading', { name: 'Concessão de medidas protetivas' }) }).locator('.template-chain__together span')).toHaveCount(5);
  await page.locator('.template-stage > summary', { hasText: 'Citação e resposta' }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await page.getByRole('button', { name: 'Conferir Publicação de edital' }).click();
  await expect(page.getByText('art. 392, § 1º')).toBeVisible();
  await expect(page.getByLabel('Texto da pergunta 2')).toHaveValue('Qual é o prazo do edital?');
  await expect(page.getByRole('article', { name: 'Aguardar decurso do prazo de 90 dias' })).toContainText('90 dias');
  await page.getByLabel('Nome', { exact: true }).fill('Edital da vara');
  await expect.poll(() => (calls.findLast((call) => call.key.endsWith('/forecast'))?.body as { tasks: unknown[] } | undefined)?.tasks.length).toBe(7);
  if (process.env.SHOTS) { await page.waitForTimeout(400); await page.screenshot({ path: `${process.env.SHOTS}/edital.png`, fullPage: true }); }
});
