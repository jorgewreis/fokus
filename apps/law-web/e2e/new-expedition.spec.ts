import { expect, test } from '@playwright/test';
import { authorization, completeDocumentStep, mockApi, signedIn } from './support';

const cnj = '0000001-59.2026.8.05.0001';
const version = (number: number, tasks: { title: string; dueInDays: number }[]) =>
  ({ number, publishedAt: '2026-12-01T12:00:00.000Z', tasks: tasks.map((task, index) => ({ ...task, position: index + 1 })) });

const origins = ['Escolher origem…', 'Despacho', 'Decisão', 'Audiência', 'Petição', 'Ofício', 'Interno da unidade'];
const determinations = ['Escolher determinação…', 'Intimar', 'Citar', 'Juntar documento', 'Expedir', 'Cumprir', 'Arquivar'];

test('creates an expedition from an active template after review, without adjusting anything the task model owns', async ({ page }) => {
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
    'GET /workspaces/space/task-models': { status: 200, body: [{ id: 'm1', name: 'Minutar', status: 'active', currentVersion: 1, versions: [{
      number: 1, publishedAt: '2026-12-01T12:00:00.000Z', points: 3, minimumPriority: 'medium', maximumDays: 10, overdueDaysPerLevel: 5,
      rules: [{ position: 1, criterion: 'role', role: 'lead' }],
    }] }] },
    'POST /workspaces/space/expeditions/from-template': { status: 201, body: { id: 'expedition' } },
  });
  await page.goto('/tasks');
  await page.getByRole('button', { name: 'Nova', exact: true }).click();
  await page.getByRole('button', { name: 'Nova expedição' }).click();
  const panel = page.getByRole('dialog', { name: 'Nova expedição' });
  await expect(panel.getByLabel('Modelo').locator('option')).toHaveText(['Escolher modelo…', 'Modelo sintético']);
  await expect(panel.getByRole('combobox', { name: /^Origem/ }).locator('option')).toHaveText(origins);
  await expect(panel.getByLabel('Determinação').locator('option')).toHaveText(determinations);
  await expect(panel.locator('input[type="date"]')).toHaveCount(0);
  await expect(panel.getByLabel(/Alocação de|Direcionar/)).toHaveCount(0);

  await panel.getByLabel('Número do processo (CNJ)').fill(cnj);
  await panel.getByRole('combobox', { name: /^Origem/ }).selectOption('Audiência');
  await panel.getByLabel('Determinação').selectOption('Expedir');
  await panel.getByLabel('Número do documento').fill('0042/2026');
  await panel.getByLabel('Destinatário').fill('Réu Sintético');
  await panel.getByLabel('Setor de origem').selectOption('Gabinete');
  await panel.getByLabel('Setor de cumprimento').selectOption('Cartório');
  await panel.getByLabel('Data de envio prevista').fill('31/02/2026');
  await panel.getByLabel('Tipo do documento').selectOption('Mandado de citação');
  await panel.getByRole('button', { name: 'Avançar: diligências' }).click();
  await expect(panel.locator('#new-expedition-sendDate-error')).toHaveText('Use a data no formato dd/mm/aaaa.');
  await panel.getByLabel('Data de envio prevista').fill('10/12/2026');
  await panel.getByRole('button', { name: 'Avançar: diligências' }).click();
  await expect(panel.getByText(/Prazo, pontuação, prioridade mínima e regra de alocação vêm do modelo de tarefa e não são alterados na criação/)).toBeVisible();
  await panel.getByLabel('Modelo').selectOption('template');
  await expect(panel.getByText(/Versão vigente do modelo: 2/)).toBeVisible();
  const tasks = panel.getByRole('table', { name: 'Tarefas do modelo' }).locator('tbody tr');
  await expect(tasks).toHaveCount(2);
  await expect(tasks.nth(0)).toContainText('Conclusão prevista a partir da criação: 12/12/2026');
  await expect(tasks.nth(0)).toContainText('3');
  await expect(tasks.nth(0)).toContainText('Média');
  await expect(tasks.nth(0)).toContainText('chefia');
  await expect(panel.getByRole('list', { name: 'Etapas de Minutar' })).toContainText('Redigir');
  await expect(panel.getByLabel(/Dias de|Direcionar/)).toHaveCount(0);
  await expect(tasks.nth(1)).toContainText('Conclusão prevista a partir da criação: 15/12/2026');
  await expect(panel.getByText('2 tarefas serão criadas.')).toBeVisible();
  expect(calls.filter((call) => call.key === 'POST /workspaces/space/expeditions/from-template')).toHaveLength(0);

  await panel.getByRole('button', { name: 'Revisar e criar' }).click();
  await expect(panel.getByRole('heading', { name: 'Conferir expedição' })).toBeFocused();
  await expect(panel).toContainText('Modelo sintético');
  await expect(panel.locator('dt', { hasText: /^Origem$/ }).locator('xpath=following-sibling::dd[1]')).toHaveText('Audiência');
  await expect(panel.locator('dt', { hasText: /^Determinação$/ }).locator('xpath=following-sibling::dd[1]')).toHaveText('Expedir');
  await expect(panel.locator('dt', { hasText: /^Versão do modelo$/ }).locator('xpath=following-sibling::dd[1]')).toHaveText('2');
  await expect(panel).toContainText('Data inicial da expedição conjunta');
  await expect(panel.getByRole('list', { name: 'Prévia das tarefas' })).toContainText('alocação pela regra do modelo');
  await expect(panel.getByRole('list', { name: 'Prévia das tarefas' })).toContainText('5 dias');
  await expect(panel.getByRole('list', { name: 'Etapas de Expedir' })).toContainText('Registrar');
  expect(calls.filter((call) => call.key === 'POST /workspaces/space/expeditions/from-template')).toHaveLength(0);

  await panel.getByRole('button', { name: 'Confirmar criação' }).click();
  await expect(panel).toHaveCount(0);
  expect(calls.find((call) => call.key === 'POST /workspaces/space/expeditions/from-template')?.body).toEqual({
    processCnj: cnj, origin: 'Audiência', priority: 'medium', determinationTitle: 'Expedir',
    document: {
      type: 'Mandado de citação', number: '0042/2026', recipient: 'Réu Sintético',
      originSector: 'Gabinete', fulfillmentSector: 'Cartório', plannedSendDate: '2026-12-10',
    },
    templateId: 'template', templateVersion: 2,
  });
});

test('review allows editing without creating and keeps the template version read-only', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-10T15:00:00.000Z'));
  const calls = await mockApi(page, {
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
  await page.getByRole('button', { name: 'Nova', exact: true }).click();
  await page.getByRole('button', { name: 'Nova expedição' }).click();
  const panel = page.getByRole('dialog', { name: 'Nova expedição' });
  await panel.getByLabel('Número do processo (CNJ)').fill(cnj);
  await panel.getByRole('combobox', { name: /^Origem/ }).selectOption('Despacho');
  await panel.getByLabel('Determinação').selectOption('Intimar');
  await completeDocumentStep(panel);
  await panel.getByLabel('Modelo').selectOption('template');
  await panel.getByRole('button', { name: 'Revisar e criar' }).click();
  await expect(panel.getByRole('heading', { name: 'Conferir expedição' })).toBeFocused();
  await expect(panel.locator('dt', { hasText: /^Versão do modelo$/ }).locator('xpath=following-sibling::dd[1]')).toHaveText('3');
  await panel.getByRole('button', { name: 'Voltar e editar' }).click();
  await expect(panel.getByRole('combobox', { name: /^Modelo/ })).toBeFocused();
  await expect(panel.getByLabel('Determinação')).toHaveValue('Intimar');
  await expect(panel.getByText(/Versão vigente do modelo: 3/)).toBeVisible();
  expect(calls.filter((call) => call.key === 'POST /workspaces/space/expeditions/from-template')).toHaveLength(0);
  page.once('dialog', (dialog) => dialog.accept());
  await panel.getByRole('button', { name: 'Cancelar' }).click();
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
  await page.getByRole('button', { name: 'Nova', exact: true }).click();
  await page.getByRole('button', { name: 'Nova expedição' }).click();
  const panel = page.getByRole('dialog', { name: 'Nova expedição' });
  await panel.getByLabel('Número do processo (CNJ)').fill(cnj);
  await panel.getByRole('combobox', { name: /^Origem/ }).selectOption('Despacho');
  await panel.getByLabel('Determinação').selectOption('Citar');
  await completeDocumentStep(panel);
  await panel.getByLabel('Modelo').selectOption('template');
  await expect(panel.getByRole('table', { name: 'Tarefas do modelo' })).toContainText('Minutar');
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
  await page.getByRole('button', { name: 'Nova', exact: true }).click();
  await page.getByRole('button', { name: 'Nova expedição' }).click();
  const panel = page.getByRole('dialog', { name: 'Nova expedição' });
  await panel.getByRole('button', { name: 'Avançar: diligências' }).click();

  const alert = panel.getByRole('alert');
  await expect(alert).toContainText('Informe o número do processo.');
  await expect(alert).toContainText('Escolha a origem.');
  await expect(alert).toContainText('Escolha a determinação.');
  await expect(alert).toContainText('Escolha o tipo do documento.');
  await expect(panel.getByLabel('Número do processo (CNJ)')).toBeFocused();

  await panel.getByLabel('Número do processo (CNJ)').fill(cnj);
  await expect(panel.getByRole('combobox', { name: /^Origem/ })).toHaveAttribute('aria-invalid', 'true');
  await expect(panel.locator('#new-expedition-origin-error')).toHaveText('Escolha a origem.');
  await panel.getByRole('combobox', { name: /^Origem/ }).selectOption('Despacho');
  await panel.getByLabel('Determinação').selectOption('Citar');
  await expect(panel.getByRole('combobox', { name: /^Origem/ })).toHaveValue('Despacho');
  await expect(panel.getByLabel('Determinação')).toHaveValue('Citar');

  page.once('dialog', (dialog) => dialog.dismiss());
  await panel.getByRole('button', { name: 'Cancelar' }).click();
  await expect(panel).toBeVisible();

  page.once('dialog', (dialog) => dialog.accept());
  await panel.getByRole('button', { name: 'Cancelar' }).click();
  await expect(panel).toHaveCount(0);
});

test('decides a conditional task by several yes or no conditions joined by "e"', async ({ page }) => {
  const version = {
    number: 1, publishedAt: '2026-12-01T12:00:00.000Z', questions: ['O réu está preso?', 'Há advogado constituído?'], tasks: [
      { position: 1, title: 'Minutar', dueInDays: 2, entry: 'always' },
      { position: 2, title: 'Requisitar escolta', dueInDays: 3, entry: 'conditional', question: 1,
        conditions: [{ question: 1, answer: 'yes' }, { question: 2, answer: 'no', join: 'and' }] },
    ],
  };
  await mockApi(page, {
    ...signedIn,
    'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: ['work.read', 'work.create', 'process.read'] } },
    [`GET /processes/${cnj}`]: { status: 200, body: { className: null, subjects: [], defendantName: 'Réu Sintético', legalPriorities: [] } },
    'GET /workspaces/space/expedition-templates': { status: 200, body: [{ id: 'template', name: 'Modelo sintético', status: 'active', currentVersion: 1, versions: [version] }] },
  });
  await page.goto('/tasks');
  await page.getByRole('button', { name: 'Nova', exact: true }).click();
  await page.getByRole('button', { name: 'Nova expedição' }).click();
  const panel = page.getByRole('dialog', { name: 'Nova expedição' });
  await panel.getByLabel('Número do processo (CNJ)').fill(cnj);
  await panel.getByRole('combobox', { name: /^Origem/ }).selectOption('Despacho');
  await panel.getByLabel('Determinação').selectOption('Citar');
  await completeDocumentStep(panel);
  await panel.getByLabel('Modelo').selectOption('template');
  await panel.getByRole('radiogroup', { name: 'O réu está preso?' }).getByLabel('Sim').check();
  await panel.getByRole('radiogroup', { name: 'Há advogado constituído?' }).getByLabel('Sim').check();
  await expect(panel.getByText('1 tarefa será criada.')).toBeVisible();
  await panel.getByRole('radiogroup', { name: 'Há advogado constituído?' }).getByLabel('Não').check();
  await expect(panel.getByText('2 tarefas serão criadas.')).toBeVisible();
});

test('asks the template questions and includes optional and conditional tasks only as chosen', async ({ page }) => {
  const conditional = {
    number: 1, publishedAt: '2026-12-01T12:00:00.000Z', questions: ['O réu está preso?'], tasks: [
      { position: 1, title: 'Minutar', dueInDays: 2, entry: 'always' }, { position: 2, title: 'Requisitar escolta', dueInDays: 3, entry: 'conditional', question: 1 },
      { position: 3, title: 'Juntar certidão', dueInDays: 2, entry: 'optional' },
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
  await page.getByRole('button', { name: 'Nova', exact: true }).click();
  await page.getByRole('button', { name: 'Nova expedição' }).click();
  const panel = page.getByRole('dialog', { name: 'Nova expedição' });
  await panel.getByLabel('Número do processo (CNJ)').fill(cnj);
  await panel.getByRole('combobox', { name: /^Origem/ }).selectOption('Despacho');
  await panel.getByLabel('Determinação').selectOption('Citar');
  await completeDocumentStep(panel);
  await panel.getByLabel('Modelo').selectOption('template');

  await expect(panel.getByText('1 tarefa será criada.')).toBeVisible();
  await panel.getByRole('button', { name: 'Revisar e criar' }).click();
  await expect(panel).toContainText('Responda às perguntas do modelo.');

  await panel.getByRole('radiogroup', { name: 'O réu está preso?' }).getByLabel('Sim').check();
  await panel.getByRole('checkbox', { name: 'Incluir Juntar certidão' }).check();
  await expect(panel.getByText('3 tarefas serão criadas.')).toBeVisible();
  await panel.getByRole('button', { name: 'Revisar e criar' }).click();
  await expect(panel.getByRole('list', { name: 'Prévia das tarefas' })).toContainText('Requisitar escolta');
  await panel.getByRole('button', { name: 'Confirmar criação' }).click();
  await expect(panel).toHaveCount(0);
  expect(calls.find((call) => call.key === 'POST /workspaces/space/expeditions/from-template')?.body).toMatchObject({
    templateId: 'template', includedPositions: [3], answers: [true],
  });
});
