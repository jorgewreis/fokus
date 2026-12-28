import { expect, test } from '@playwright/test';
import { authorization, completeDocumentStep, forecastFrom, mockApi, signedIn } from './support';

const cnj = '0000001-59.2026.8.05.0001';
const version = (number: number, tasks: { title: string; dueInDays: number }[]) =>
  ({ number, publishedAt: '2026-12-01T12:00:00.000Z', tasks: tasks.map((task, index) => ({ ...task, position: index + 1 })) });

const origins = ['Escolher ato…', 'Despacho', 'Decisão', 'Audiência', 'Petição', 'Ofício', 'Interno da unidade'];

test('suggests the template of the chosen act without replacing one picked by hand', async ({ page }) => {
  const act = (name: string, templateId: string | null) => ({ act: name, enabled: true, sectorId: null, sectorArchived: false, templateId, movements: [], uses: 0 });
  const model = (id: string, name: string) => ({ id, name, status: 'active', currentVersion: 1, versions: [version(1, [{ title: 'Minutar', dueInDays: 2 }])] });
  await mockApi(page, {
    ...signedIn,
    'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: ['work.read', 'work.create', 'process.read'] } },
    'GET /sector-move-acts': { status: 200, body: { sectors: [], entrySectorId: null, acts: [act('Despacho', 'oficio'), act('Decisão', 'decisao'), act('Petição', null)] } },
    'GET /workspaces/space/expedition-templates': { status: 200, body: [model('oficio', 'Expedição de ofício'), model('decisao', 'Cumprimento de decisão')] },
  });
  await page.goto('/expedicoes/tarefas?nova=expedicao');
  const panel = page.getByRole('dialog', { name: 'Nova expedição' });
  const origin = panel.getByRole('combobox', { name: /^Ato de origem/ });
  const chosen = panel.locator('select[data-after-review]').first();
  await origin.selectOption('Despacho');
  await expect(chosen).toHaveValue('oficio');
  await origin.selectOption('Decisão');
  await expect(chosen).toHaveValue('decisao');
  await origin.selectOption('Petição');
  await expect(chosen).toHaveValue('');
  await origin.selectOption('Despacho');
  await panel.getByLabel('Número do processo (CNJ)').fill(cnj);
  await panel.getByRole('button', { name: /Avançar|Próxim|Continuar/ }).click();
  await chosen.selectOption('decisao');
  await panel.getByRole('button', { name: 'Voltar' }).click();
  await origin.selectOption('Petição');
  await expect(chosen).toHaveValue('decisao');
});

test('opens with the process number already filled when the link from the process sheet brings it', async ({ page }) => {
  await mockApi(page, {
    ...signedIn,
    'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: ['work.read', 'work.create', 'process.read'] } },
    'GET /sector-move-acts': { status: 200, body: { sectors: [], entrySectorId: null, acts: [] } },
    'GET /workspaces/space/expedition-templates': { status: 200, body: [] },
  });
  await page.goto(`/expedicoes/tarefas?nova=expedicao&processo=${cnj}`);
  const panel = page.getByRole('dialog', { name: 'Nova expedição' });
  await expect(panel.getByLabel('Número do processo (CNJ)')).toHaveValue(cnj);
  // Fechado e aberto de novo pelo botão, o cadastro volta vazio.
  await panel.getByRole('button', { name: /Cancelar|Fechar/ }).first().click();
  await page.getByRole('button', { name: 'Nova expedição' }).click();
  await expect(page.getByRole('dialog', { name: 'Nova expedição' }).getByLabel('Número do processo (CNJ)')).toHaveValue('');
});

test('creates an expedition from an active template after review, without adjusting anything the task model owns', async ({ page }) => {
  // The days count from the creation, so the clock is fixed at the moment the panel opens.
  await page.clock.setFixedTime(new Date('2026-12-10T15:00:00.000Z'));
  const calls = await mockApi(page, {
    'GET /workspaces/space/deadline-forecast': forecastFrom('2026-12-10T15:00:00.000Z'),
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
    'GET /workspaces/space/task-models': { status: 200, body: [{ id: 'm1', name: 'Minutar', status: 'active', currentVersion: 1, versions: [{
      number: 1, publishedAt: '2026-12-01T12:00:00.000Z', points: 3, minimumPriority: 'medium', maximumDays: 10, overdueDaysPerLevel: 5,
      rules: [{ position: 1, criterion: 'role', role: 'lead' }],
      stages: [{ position: 1, name: 'Redigir', maximumDays: 2, notify: 'nobody' }],
    }] }] },
    'POST /workspaces/space/expeditions/from-template': { status: 201, body: { id: 'expedition' } },
  });
  await page.goto('/tasks');
  await page.getByRole('button', { name: 'Nova expedição' }).click();
  const panel = page.getByRole('dialog', { name: 'Nova expedição' });
  await expect(panel.getByLabel('Modelo').locator('option')).toHaveText(['Escolher modelo…', 'Modelo sintético']);
  await expect(panel.getByRole('combobox', { name: /^Ato de origem/ }).locator('option')).toHaveText(origins);
  // Determinação e documento emitido saíram do cadastro: o modelo de expedição já descreve as etapas.
  for (const label of ['Determinação', 'Tipo do documento', 'Número do documento', 'Destinatário', 'Data de envio prevista', 'Setor de origem', 'Setor de cumprimento']) {
    await expect(panel.getByLabel(label)).toHaveCount(0);
  }
  await expect(panel.locator('input[type="date"]')).toHaveCount(0);
  await expect(panel.getByLabel(/Alocação de|Direcionar/)).toHaveCount(0);

  await panel.getByLabel('Número do processo (CNJ)').fill(cnj);
  await panel.getByRole('combobox', { name: /^Ato de origem/ }).selectOption('Audiência');
  await panel.getByRole('button', { name: 'Avançar: diligências' }).click();
  // Sem parágrafos explicativos: o prazo, a pontuação, a prioridade e a alocação do modelo aparecem na própria linha da tarefa.
  await expect(panel.getByText(/vêm do modelo de tarefa e não são alterados/)).toHaveCount(0);
  await panel.getByLabel('Modelo').selectOption('template');
  await expect(panel.getByRole('combobox', { name: /^Modelo/ })).toHaveAttribute('title', /Versão vigente do modelo: 2/);
  // A etapa Diligências só pede o modelo e as perguntas: as tarefas aparecem na conferência.
  await expect(panel.getByRole('list', { name: 'Tarefas do modelo' })).toHaveCount(0);
  await expect(panel.getByLabel(/Dias de|Direcionar/)).toHaveCount(0);
  expect(calls.filter((call) => call.key === 'POST /workspaces/space/expeditions/from-template')).toHaveLength(0);

  await panel.getByRole('button', { name: 'Revisar e criar' }).click();
  await expect(panel.getByRole('heading', { name: 'Conferir expedição' })).toBeFocused();
  await expect(panel).toContainText('Modelo sintético');
  await expect(panel.locator('dt', { hasText: /^Origem$/ }).locator('xpath=following-sibling::dd[1]')).toHaveText('Audiência');
  await expect(panel.locator('dt', { hasText: /^Versão do modelo$/ }).locator('xpath=following-sibling::dd[1]')).toHaveText('2');
  await expect(panel).toContainText('Liberação de cada tarefa, com a contagem do modelo dela');
  const tasks = panel.getByRole('list', { name: 'Tarefas da sequência' }).locator(':scope > li');
  await expect(tasks).toHaveCount(2);
  await expect(tasks.nth(0)).toContainText('Conclusão prevista para 12/12/2026');
  await expect(tasks.nth(0)).toContainText('3');
  await expect(tasks.nth(0)).toContainText('Média');
  await expect(tasks.nth(0).getByRole('img', { name: /Alocação: .*chefia/ })).toBeVisible();
  await expect(panel.getByRole('list', { name: 'Etapas de Minutar' })).toContainText('Redigir');
  // A segunda só é liberada quando a primeira termina: o prazo dela conta de lá.
  await expect(tasks.nth(1)).toContainText('Prazo de 5 dias, a partir da liberação');
  await expect(panel.getByText('2 tarefas na sequência, 1 começa agora.')).toBeVisible();
  expect(calls.filter((call) => call.key === 'POST /workspaces/space/expeditions/from-template')).toHaveLength(0);

  await panel.getByRole('button', { name: 'Confirmar criação' }).click();
  await expect(panel).toHaveCount(0);
  expect(calls.find((call) => call.key === 'POST /workspaces/space/expeditions/from-template')?.body).toEqual({
    processCnj: cnj, origin: 'Audiência', priority: 'medium',
    templateId: 'template', templateVersion: 2,
  });
});

test('review allows editing without creating and keeps the template version read-only', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-10T15:00:00.000Z'));
  const calls = await mockApi(page, {
    'GET /workspaces/space/deadline-forecast': forecastFrom('2026-12-10T15:00:00.000Z'),
    ...signedIn,
    'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: ['work.read', 'work.create', 'process.read'] } },
    [`GET /processes/${cnj}`]: { status: 200, body: { className: null, subjects: [], defendantName: 'Réu Sintético', legalPriorities: [] } },
    'GET /workspaces/space/expedition-templates': { status: 200, body: [
      { id: 'template', name: 'Modelo sintético', status: 'active', currentVersion: 3, versions: [
        version(3, [{ title: 'Minutar', dueInDays: 2 }, { title: 'Expedir', dueInDays: 5 }]),
      ] },
    ] },
    'POST /workspaces/space/expeditions/from-template': { status: 201, body: { id: 'expedition' } },
  });
  await page.goto('/tasks');
  await page.getByRole('button', { name: 'Nova expedição' }).click();
  const panel = page.getByRole('dialog', { name: 'Nova expedição' });
  await panel.getByLabel('Número do processo (CNJ)').fill(cnj);
  await panel.getByRole('combobox', { name: /^Ato de origem/ }).selectOption('Despacho');
  await completeDocumentStep(panel);
  await panel.getByLabel('Modelo').selectOption('template');
  await panel.getByRole('button', { name: 'Revisar e criar' }).click();
  await expect(panel.getByRole('heading', { name: 'Conferir expedição' })).toBeFocused();
  await expect(panel.locator('dt', { hasText: /^Versão do modelo$/ }).locator('xpath=following-sibling::dd[1]')).toHaveText('3');
  await panel.getByRole('button', { name: 'Voltar e editar' }).click();
  await expect(panel.getByRole('combobox', { name: /^Modelo/ })).toBeFocused();
  await expect(panel.getByRole('combobox', { name: /^Modelo/ })).toHaveAttribute('title', /Versão vigente do modelo: 3/);
  expect(calls.filter((call) => call.key === 'POST /workspaces/space/expeditions/from-template')).toHaveLength(0);
  await panel.getByRole('button', { name: 'Cancelar' }).click();
  await page.getByRole('alertdialog', { name: 'Descartar edições?' }).getByRole('button', { name: 'Descartar' }).click();
  await expect(panel).toHaveCount(0);
  expect(calls.filter((call) => call.key === 'POST /workspaces/space/expeditions/from-template')).toHaveLength(0);
});

test('does not offer days or manual assignment at creation, even to who can assign', async ({ page }) => {
  await mockApi(page, {
    ...signedIn,
    'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: ['work.read', 'work.create', 'work.assign', 'process.read'] } },
    [`GET /processes/${cnj}`]: { status: 200, body: { className: null, subjects: [], defendantName: 'Réu Sintético', legalPriorities: [] } },
    'GET /workspaces/space/expedition-templates': { status: 200, body: [
      { id: 'template', name: 'Modelo sintético', status: 'active', currentVersion: 1, versions: [
        version(1, [{ title: 'Minutar', dueInDays: 2 }]),
      ] },
    ] },
  });
  await page.goto('/tasks');
  await page.getByRole('button', { name: 'Nova expedição' }).click();
  const panel = page.getByRole('dialog', { name: 'Nova expedição' });
  await panel.getByLabel('Número do processo (CNJ)').fill(cnj);
  await panel.getByRole('combobox', { name: /^Ato de origem/ }).selectOption('Despacho');
  await completeDocumentStep(panel);
  await panel.getByLabel('Modelo').selectOption('template');
  await expect(panel.getByRole('list', { name: 'Tarefas do modelo' })).toHaveCount(0);
  await expect(panel.getByLabel(/Dias de|Direcionar/)).toHaveCount(0);
});

test('shows an error summary, focuses the first invalid field, keeps values and guards unsaved edits', async ({ page }) => {
  await mockApi(page, {
    ...signedIn,
    'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: ['work.read', 'work.create', 'process.read'] } },
    [`GET /processes/${cnj}`]: { status: 200, body: { className: null, subjects: [], defendantName: 'Réu Sintético', legalPriorities: [] } },
    'GET /workspaces/space/expedition-templates': { status: 200, body: [
      { id: 'template', name: 'Modelo sintético', status: 'active', currentVersion: 1, versions: [
        version(1, [{ title: 'Minutar', dueInDays: 2 }]),
      ] },
    ] },
  });
  await page.goto('/tasks');
  await page.getByRole('button', { name: 'Nova expedição' }).click();
  const panel = page.getByRole('dialog', { name: 'Nova expedição' });
  await panel.getByRole('button', { name: 'Avançar: diligências' }).click();

  const alert = panel.getByRole('alert');
  await expect(alert).toContainText('Informe o número do processo.');
  await expect(alert).toContainText('Escolha o ato de origem.');
  await expect(panel.getByLabel('Número do processo (CNJ)')).toBeFocused();

  await panel.getByLabel('Número do processo (CNJ)').fill(cnj);
  await expect(panel.getByRole('combobox', { name: /^Ato de origem/ })).toHaveAttribute('aria-invalid', 'true');
  await expect(panel.locator('#new-expedition-origin-error')).toHaveText('Escolha o ato de origem.');
  await panel.getByRole('combobox', { name: /^Ato de origem/ }).selectOption('Despacho');
  await expect(panel.getByRole('combobox', { name: /^Ato de origem/ })).toHaveValue('Despacho');

  await panel.getByRole('button', { name: 'Cancelar' }).click();
  await page.getByRole('alertdialog', { name: 'Descartar edições?' }).getByRole('button', { name: 'Continuar editando' }).click();
  await expect(panel).toBeVisible();

  await panel.getByRole('button', { name: 'Cancelar' }).click();
  await page.getByRole('alertdialog', { name: 'Descartar edições?' }).getByRole('button', { name: 'Descartar' }).click();
  await expect(panel).toHaveCount(0);
});

test('decides a conditional task by several yes or no conditions joined by "e"', async ({ page }) => {
  const version = {
    number: 1, publishedAt: '2026-12-01T12:00:00.000Z', questions: [{ text: 'O réu está preso?', options: ['Sim', 'Não'] }, { text: 'Há advogado constituído?', options: ['Sim', 'Não'] }], tasks: [
      { position: 1, title: 'Minutar', dueInDays: 2, entry: 'always' },
      { position: 2, title: 'Requisitar escolta', dueInDays: 3, entry: 'conditional', question: 1,
        conditions: [{ question: 1, option: 1 }, { question: 2, option: 2, join: 'and' }] },
    ],
  };
  await mockApi(page, {
    ...signedIn,
    'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: ['work.read', 'work.create', 'process.read'] } },
    [`GET /processes/${cnj}`]: { status: 200, body: { className: null, subjects: [], defendantName: 'Réu Sintético', legalPriorities: [] } },
    'GET /workspaces/space/expedition-templates': { status: 200, body: [{ id: 'template', name: 'Modelo sintético', status: 'active', currentVersion: 1, versions: [version] }] },
  });
  await page.goto('/tasks');
  await page.getByRole('button', { name: 'Nova expedição' }).click();
  const panel = page.getByRole('dialog', { name: 'Nova expedição' });
  await panel.getByLabel('Número do processo (CNJ)').fill(cnj);
  await panel.getByRole('combobox', { name: /^Ato de origem/ }).selectOption('Despacho');
  await completeDocumentStep(panel);
  await panel.getByLabel('Modelo').selectOption('template');
  await panel.getByRole('radiogroup', { name: 'O réu está preso?' }).getByLabel('Sim').check();
  await panel.getByRole('radiogroup', { name: 'Há advogado constituído?' }).getByLabel('Sim').check();
  await panel.getByRole('button', { name: 'Revisar e criar' }).click();
  await expect(panel.getByText('1 tarefa na sequência, 1 começa agora.')).toBeVisible();
  await panel.getByRole('button', { name: 'Voltar e editar' }).click();
  await panel.getByRole('radiogroup', { name: 'Há advogado constituído?' }).getByLabel('Não').check();
  await panel.getByRole('button', { name: 'Revisar e criar' }).click();
  await expect(panel.getByText('2 tarefas na sequência, 1 começa agora.')).toBeVisible();
});

for (const [width, long, short] of [[320, 1, 2], [390, 1, 3], [1280, 1, 3]] as const) {
  test(`lines up the options of each question under its text at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    const version = {
      number: 1, publishedAt: '2026-12-01T12:00:00.000Z', tasks: [{ position: 1, title: 'Publicar', dueInDays: 2, entry: 'always' }],
      questions: [{ text: 'Finalidade', options: ['Intimação da Decisão', 'Intimação da Sentença', 'Intimação para Audiência', 'Citação para Defesa Prévia'] }, { text: 'Prazo do Edital', options: ['15 dias', '60 dias', '90 dias'] }],
    };
    await mockApi(page, {
      ...signedIn,
      'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: ['work.read', 'work.create', 'process.read'] } },
      [`GET /processes/${cnj}`]: { status: 200, body: { className: null, subjects: [], defendantName: 'Réu Sintético', legalPriorities: [] } },
      'GET /workspaces/space/expedition-templates': { status: 200, body: [{ id: 'template', name: 'Modelo sintético', status: 'active', currentVersion: 1, versions: [version] }] },
    });
    await page.goto('/tasks');
    await page.getByRole('button', { name: 'Nova expedição' }).click();
    const panel = page.getByRole('dialog', { name: 'Nova expedição' });
    await panel.getByLabel('Número do processo (CNJ)').fill(cnj);
    await panel.getByRole('combobox', { name: /^Ato de origem/ }).selectOption('Despacho');
    await completeDocumentStep(panel);
    await panel.getByLabel('Modelo').selectOption('template');
    for (const [name, columns] of [['Finalidade', long], ['Prazo do Edital', short]] as const) {
      const group = panel.getByRole('radiogroup', { name });
      await group.scrollIntoViewIfNeeded();
      const text = (await group.locator('span').first().boundingBox())!;
      const boxes = await group.locator('label').evaluateAll((labels) => labels.map((label) => { const box = label.getBoundingClientRect(); return { x: Math.round(box.x), y: Math.round(box.y), width: Math.round(box.width), height: box.height, fits: label.scrollWidth <= label.clientWidth }; }));
      expect(boxes[0]!.x).toBe(Math.round(text.x));
      expect(boxes[0]!.y).toBeGreaterThanOrEqual(text.y + text.height);
      expect(new Set(boxes.map((box) => box.width)).size, 'colunas de mesma largura').toBe(1);
      expect(boxes.every((box) => box.height >= 44 && box.fits)).toBe(true);
      expect(new Set(boxes.map((box) => box.x)).size).toBeGreaterThanOrEqual(columns);
    }
    // A caixa inteira escolhe a opção, não só o círculo.
    const option = panel.locator('.panel-question label', { hasText: 'Intimação da Sentença' });
    await option.click({ position: { x: (await option.boundingBox())!.width - 6, y: 22 } });
    await expect(option.getByRole('radio')).toBeChecked();
  });
}

test('asks the template questions and includes optional and conditional tasks only as chosen', async ({ page }) => {
  const conditional = {
    number: 1, publishedAt: '2026-12-01T12:00:00.000Z', questions: [{ text: 'O réu está preso?', options: ['Sim', 'Não'] }], tasks: [
      { position: 1, title: 'Minutar', dueInDays: 2, entry: 'always' }, { position: 2, title: 'Requisitar escolta', dueInDays: 3, entry: 'conditional', question: 1 },
      { position: 3, title: 'Juntar certidão', dueInDays: 2, deadlineRule: 'CPC_219', entry: 'optional' },
    ],
  };
  const calls = await mockApi(page, {
    ...signedIn,
    'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: ['work.read', 'work.create', 'process.read'] } },
    [`GET /processes/${cnj}`]: { status: 200, body: { className: null, subjects: [], defendantName: 'Réu Sintético', legalPriorities: [] } },
    'GET /workspaces/space/expedition-templates': { status: 200, body: [{ id: 'template', name: 'Modelo sintético', status: 'active', currentVersion: 1, versions: [conditional] }] },
    'POST /workspaces/space/expeditions/from-template': { status: 201, body: { id: 'expedition' } },
  });
  await page.goto('/tasks');
  await page.getByRole('button', { name: 'Nova expedição' }).click();
  const panel = page.getByRole('dialog', { name: 'Nova expedição' });
  await panel.getByLabel('Número do processo (CNJ)').fill(cnj);
  await panel.getByRole('combobox', { name: /^Ato de origem/ }).selectOption('Despacho');
  await completeDocumentStep(panel);
  await panel.getByLabel('Modelo').selectOption('template');

  await panel.getByRole('button', { name: 'Revisar e criar' }).click();
  await expect(panel).toContainText('Responda às perguntas do modelo.');

  await panel.getByRole('radiogroup', { name: 'O réu está preso?' }).getByLabel('Sim').check();
  await panel.getByRole('button', { name: 'Revisar e criar' }).click();
  // Na conferência a opcional aparece desmarcada e pode ser incluída antes de criar.
  await expect(panel.getByText('2 tarefas na sequência, 1 começa agora.')).toBeVisible();
  await panel.getByRole('checkbox', { name: 'Incluir Juntar certidão' }).check();
  await expect(panel.getByText('3 tarefas na sequência, 1 começa agora.')).toBeVisible();
  await expect(panel.getByRole('list', { name: 'Tarefas da sequência' })).toContainText('Requisitar escolta');
  await expect(panel.getByRole('list', { name: 'Tarefas da sequência' })).toContainText('Prazo de 2 dias úteis, a partir da liberação');
  await panel.getByRole('button', { name: 'Confirmar criação' }).click();
  await expect(panel).toHaveCount(0);
  expect(calls.find((call) => call.key === 'POST /workspaces/space/expeditions/from-template')?.body).toMatchObject({
    templateId: 'template', includedPositions: [3], answers: [1],
  });
});

test('offers the court movements of the case as origin and links the chosen one', async ({ page }) => {
  const act = (name: string, templateId: string | null) => ({ act: name, enabled: true, sectorId: null, sectorArchived: false, templateId, movements: [], uses: 0 });
  const key = '332:2026-12-10T12:00:00.000Z';
  let refused = true;
  const calls = await mockApi(page, {
    ...signedIn,
    'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: ['work.read', 'work.create', 'process.read'] } },
    [`GET /processes/${cnj}`]: { status: 200, body: { className: null, subjects: [], defendantName: 'Réu Sintético', legalPriorities: [] } },
    [`GET /processes/${cnj}/act-movements`]: { status: 200, body: { consultedAt: '2026-12-20T12:00:00.000Z', movements: [
      { key, code: 332, at: '2026-12-10T12:00:00.000Z', title: 'Concessão de liberdade', act: 'Decisão', expeditions: 1 },
      { key: '970:2026-12-05', code: 970, at: '2026-12-05', title: 'Audiência', act: 'Audiência', expeditions: 0 }] } },
    'GET /sector-move-acts': { status: 200, body: { sectors: [], entrySectorId: null, acts: [act('Despacho', null), act('Decisão', 'decisao'), act('Audiência', null)] } },
    'GET /workspaces/space/expedition-templates': { status: 200, body: [{ id: 'decisao', name: 'Cumprimento de decisão', status: 'active', currentVersion: 1, versions: [version(1, [{ title: 'Minutar', dueInDays: 2 }])] }] },
    'POST /workspaces/space/expeditions/from-template': () => (refused ? { status: 422, body: { error: 'origin_movement_unavailable' } } : { status: 201, body: { id: 'expedition' } }),
  });
  await page.goto('/expedicoes/tarefas?nova=expedicao');
  const panel = page.getByRole('dialog', { name: 'Nova expedição' });
  const origin = panel.getByRole('combobox', { name: /^Ato de origem/ });
  await panel.getByLabel('Número do processo (CNJ)').fill(cnj);
  await expect(origin.locator('optgroup')).toHaveCount(2);
  await expect(origin.locator('option')).toHaveText(['Escolher ato…', /10\/12\/2026.* · Concessão de liberdade \(Decisão\) · já tem expedição/, '05/12/2026 · Audiência', 'Despacho', 'Decisão', 'Audiência']);
  // A opção longa não alarga o painel no celular.
  await page.setViewportSize({ width: 360, height: 800 });
  await origin.selectOption({ index: 1 });
  expect(await panel.evaluate((node) => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
  await origin.selectOption('');
  const id = panel.getByLabel(/^Id da movimentação/);
  await expect(id).toHaveCount(0);
  const choose = async () => {
    await origin.selectOption({ index: 1 });
    await expect(panel.getByText('esta movimentação já gerou 1 expedição')).toBeVisible();
    await id.fill('12a');
    await panel.getByRole('button', { name: 'Avançar: diligências' }).click();
    await expect(panel.getByRole('alert')).toContainText('só tem números');
    await id.fill('482913');
    await completeDocumentStep(panel);
    await expect(panel.locator('select[data-after-review]')).toHaveValue('decisao');
    await panel.getByRole('button', { name: 'Revisar e criar' }).click();
    await expect(panel.locator('dt', { hasText: /^Movimentação$/ }).locator('xpath=following-sibling::dd[1]')).toContainText('(id 482913)');
    await panel.getByRole('button', { name: 'Confirmar criação' }).click();
  };
  await choose();
  // A consulta mudou no meio: volta ao campo, sem a escolha antiga.
  await expect(panel.getByRole('alert')).toContainText('mudou na última consulta');
  await expect(origin).toBeVisible();
  await expect(origin).toHaveValue('');
  refused = false;
  await choose();
  await expect(panel).toHaveCount(0);
  expect(calls.filter((call) => call.key === 'POST /workspaces/space/expeditions/from-template').at(-1)?.body).toEqual({
    processCnj: cnj, origin: 'Decisão', originMovement: { key, courtId: '482913' }, priority: 'medium', templateId: 'decisao', templateVersion: 1,
  });
});
