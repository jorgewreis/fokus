import { expect, test } from '@playwright/test';
import { authorization, mockApi, signedIn, type Replies } from './support';

// Listas de controle e situação prisional do réu (Jorge, 26/12/2026). Pessoas e processos fictícios.
const cnj = '0000001-59.2026.8.05.0001';
const other = '0000002-44.2026.8.05.0001';
const counts = { active: 2, overdue: 1, upcoming: 0 };
const custodyList = { id: 'l-presos', name: 'Réus presos', description: null, source: 'custody', reviewDays: 90, alertDays: 15, reviewSector: { spaceId: 'space', id: 's-cartorio', name: 'Cartório' }, report: null, fields: [], closeReasons: [], archived: false, counts };
const monitoring = {
  id: 'l-monitor', name: 'Monitoramento eletrônico', description: 'Pessoas com tornozeleira.', source: 'manual', reviewDays: 90, alertDays: 15, reviewSector: null, report: null, archived: false, counts: { active: 1, overdue: 1, upcoming: 0 },
  fields: [{ id: 'f1', label: 'Tipo de medida', type: 'option', options: ['Cautelar', 'Protetiva'] }, { id: 'f2', label: 'Botão do pânico', type: 'boolean', options: [] }], closeReasons: ['Retirada do equipamento', 'Revogação'],
};
const record = { id: 'r1', cnj, personId: 'pe1', personName: 'Fulano Fictício', baseOn: '2026-09-01', nextReviewOn: '2026-11-30', reason: 'Decisão fictícia', values: { f1: 'Cautelar', f2: null }, closedOn: null, closeReason: null, reviewTaskId: 'draft', reviewBy: '2026-11-27' };
const pageOf = (list: object, items: unknown[]) => ({ list, total: items.length, page: 1, pageSize: 50, today: '2026-12-26', items });
const none = { nextReviewOn: null, reviewTaskId: null, reviewBy: null, charges: [], startType: null, lastDecision: null };
const free = (number: string) => ({ cnj: number, situation: 'released', type: null, startedOn: null, facility: null, ...none });
const theft = { title: 'Furto qualificado', reference: 'Código Penal, art. 155, § 4º', receivedOn: '2026-10-02', stage: null, expectedSentenceOn: '2027-03-15', sentenceKind: null, sentenceOn: null, appliedDays: null, fineOnly: false, regime: null, prescriptionOn: '2038-10-01' };
const convicted = { ...theft, title: 'Tráfico de drogas', reference: 'Lei 11.343/2006, art. 33', receivedOn: null, expectedSentenceOn: null, sentenceKind: 'conviction', sentenceOn: '2026-10-20', appliedDays: 2400, regime: 'closed', prescriptionOn: null };
const detainees = [
  { personId: 'pe1', personName: 'Fulano Fictício', birthDate: '1988-05-10', detainedSince: '2026-09-21', nextReviewOn: '2026-12-20', restrictedActive: false, external: [], processes: [
    { cnj, situation: 'detained', type: 'preventive', startedOn: '2026-09-21', facility: 'Unidade Fictícia', nextReviewOn: '2026-12-20', reviewTaskId: 'task-custody', reviewBy: '2026-12-18', charges: [theft], startType: 'flagrante', lastDecision: { kind: 'conversion', on: '2026-09-22' } }, free(other)] },
  { personId: 'pe3', personName: 'Sicrano Fictício', birthDate: null, detainedSince: '2026-10-20', nextReviewOn: null, restrictedActive: false, external: [], processes: [
    { cnj: other, situation: 'detained', type: 'sentence', startedOn: '2026-10-20', facility: null, ...none, charges: [convicted] }] },
  { personId: 'pe2', personName: 'Beltrano Fictício', birthDate: null, detainedSince: '2026-12-01', nextReviewOn: null, restrictedActive: true, external: [{ process: null, court: 'Vara Fictícia', type: 'preventive', startedOn: '2026-12-01', facility: null, checkedOn: '2026-12-10' }], processes: [free(other)] },
];
const as = (...permissions: string[]): Replies => ({ ...signedIn, 'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: [...authorization.permissions, ...permissions] } } });
const reader = as('process.read', 'person.read');
const chief = as('process.read', 'person.read', 'work.catalog.manage');
const people = { people: [{ personId: 'pe1', fullName: 'Fulano Fictício', nature: 'natural', role: 'defendant', hasTaxId: false, provisionalId: null, createdAt: '2026-12-03T12:00:00.000Z', detained: false, custodySituation: 'released' }], formerDefendants: [], defendantsEnabled: true };
const operation: Replies = {
  ...reader,
  'GET /control-lists': { status: 200, body: { lists: [custodyList, monitoring] } },
  'GET /control-lists/l-presos/detainees': { status: 200, body: pageOf(custodyList, detainees) },
  'GET /control-lists/l-monitor/records': (url: URL) => ({ status: 200, body: pageOf(monitoring, url.searchParams.get('status') === 'closed' ? [] : [record]) }),
  'GET /control-lists/l-monitor/records/r1/history': { status: 200, body: { events: [{ id: 'e1', action: 'included', actor: 'Servidora Sintética', at: '2026-09-01T15:00:00.000Z', changes: [] }] } },
  [`GET /processes/${cnj}/people`]: { status: 200, body: people },
  [`GET /processes/${cnj}/acts`]: { status: 200, body: { consultedAt: '2026-12-26T12:00:00.000Z', acts: [{ key: '12164:a', at: '2026-09-02T12:00:00.000Z', title: 'Concessão de medida fictícia', act: null }] } },
  'GET /sector-move-acts': { status: 200, body: { acts: [{ act: 'Ato Ordinatório', enabled: true, sectorId: null, templateId: null, movements: [] }], sectors: [], entrySectorId: null } },
};

test('mostra o réu preso com prisão, crime, pena e revisão, abre a ficha pelo nome e filtra as vencidas', async ({ page }) => {
  const calls = await mockApi(page, operation);
  await page.goto('/expedicoes/listas');
  const card = (name: string) => page.getByRole('listitem').filter({ has: page.getByRole('button', { name, exact: true }) });
  const first = card('Fulano Fictício');
  await expect(first).toContainText('38 anos · preso há 96 dias');
  await expect(first).toContainText('Preventiva');
  await expect(first).toContainText('Flagrante, desde 21/09/2026, Unidade Fictícia');
  await expect(first).toContainText('Conversão em preventiva, em 22/09/2026');
  await expect(first).toContainText('Furto qualificado');
  await expect(first).toContainText('Sentença prevista para 15/03/2027');
  await expect(first).toContainText('Sem sentença');
  await expect(first).toContainText('Responde solto em');
  await expect(first).toContainText('20/12/2026, vencida há');
  await expect(first).toContainText('Sem expediente nesse dia: decidir até 18/12/2026');
  await expect(first.getByRole('link', { name: 'Abrir tarefa' })).toHaveAttribute('href', `/expedicoes/tarefas?espaco=todos&q=${cnj}&abrir=task-custody`);
  await expect(card('Sicrano Fictício')).toContainText('regime fechado');
  await expect(card('Sicrano Fictício').getByRole('link', { name: 'informar o local' })).toHaveAttribute('href', `/processos/${other}?aba=pessoas`);
  await expect(page.getByRole('button', { name: /^Monitoramento eletrônico/ })).toContainText('1 vencida');
  await expect(page.getByText('O setor Cartório recebe a tarefa de revisão.')).toBeVisible();
  await expect(card('Beltrano Fictício')).toContainText('Vara Fictícia');
  await expect(card('Beltrano Fictício')).toContainText('Há prisão por processo restrito');
  // O nome abre a ficha da pessoa, por cima da lista.
  await first.getByRole('button', { name: 'Fulano Fictício' }).click();
  await expect(page.getByRole('dialog', { name: 'Ficha da pessoa' })).toBeVisible();
  expect(calls.some((call) => call.key === 'GET /people/pe1')).toBe(true);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  // A lista de réus presos sai das prisões registradas: não há inclusão à mão.
  await expect(page.getByRole('button', { name: 'Incluir registro' })).toHaveCount(0);
  await page.getByRole('button', { name: /Revisão vencida/ }).click();
  await expect.poll(() => calls.some((call) => call.key.endsWith('/detainees') && call.query.includes('review=overdue'))).toBe(true);
});

test('inclui pelo número do processo e encerra com motivo', async ({ page }) => {
  const calls = await mockApi(page, { ...operation, 'POST /control-lists/l-monitor/records': { status: 201, body: record }, 'POST /control-lists/l-monitor/records/r1/close': { status: 200, body: { ...record, closedOn: '2026-12-26', closeReason: 'Revogação' } } });
  await page.goto('/expedicoes/listas?lista=l-monitor');
  await page.getByRole('button', { name: 'Incluir registro' }).click();
  const include = page.getByRole('dialog', { name: 'Incluir em Monitoramento eletrônico' });
  await include.getByLabel('Número do processo').fill(cnj);
  await include.getByLabel('Pessoa').selectOption('pe1');
  // O motivo é um ato do processo ou da unidade; o do processo traz a data-base.
  const reason = include.getByLabel('Motivo da inclusão');
  await expect(reason.getByRole('option')).toHaveText(['Escolha o ato', 'Concessão de medida fictícia, de 02/09/2026', 'Ato Ordinatório', 'Outro motivo']);
  await reason.selectOption({ label: 'Concessão de medida fictícia, de 02/09/2026' });
  await expect(include.getByLabel('Data-base')).toHaveValue('2026-09-02');
  await include.getByLabel('Data-base').fill('2026-09-01');
  await reason.selectOption({ label: 'Outro motivo' });
  await include.getByLabel('Qual motivo').fill('Decisão fictícia');
  await include.getByLabel('Botão do pânico').selectOption('nao');
  await include.getByRole('button', { name: 'Incluir registro' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'registro incluído' })).toBeVisible();
  expect(calls.find((call) => call.key === 'POST /control-lists/l-monitor/records')?.body).toEqual({ cnj, personId: 'pe1', baseOn: '2026-09-01', reason: 'Decisão fictícia', values: { f1: null, f2: false } });

  await page.getByRole('button', { name: 'Fulano Fictício' }).click();
  const opened = page.getByRole('dialog', { name: 'Fulano Fictício' });
  await expect(opened).toContainText('Servidora Sintética incluiu o registro');
  await opened.getByRole('button', { name: 'Encerrar registro' }).click();
  const close = page.getByRole('dialog', { name: 'Encerrar registro' });
  await close.getByLabel('Motivo').selectOption('Revogação');
  await close.getByLabel('Data', { exact: true }).fill('2026-12-01');
  await close.getByRole('button', { name: 'Encerrar registro' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'registro encerrado' })).toBeVisible();
  expect(calls.find((call) => call.key.endsWith('/close'))?.body).toEqual({ closedOn: '2026-12-01', reason: 'Revogação' });
});

test('prorroga pela lista só com data posterior à data-base', async ({ page }) => {
  const calls = await mockApi(page, { ...operation, 'POST /control-lists/l-monitor/records/r1/renew': { status: 200, body: { ...record, baseOn: '2026-12-01' } } });
  await page.goto('/expedicoes/listas?lista=l-monitor');
  await page.getByRole('button', { name: 'Fulano Fictício' }).click();
  await page.getByRole('dialog', { name: 'Fulano Fictício' }).getByRole('button', { name: 'Prorrogar' }).click();
  const dialog = page.getByRole('dialog', { name: 'Prorrogar medida' });
  await expect(dialog.getByLabel('Data da decisão')).toHaveAttribute('min', '2026-09-02');
  await dialog.getByLabel('Data da decisão').fill('2026-12-01');
  await dialog.getByRole('button', { name: 'Prorrogar' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'medida prorrogada' })).toBeVisible();
  expect(calls.find((call) => call.key.endsWith('/renew'))?.body).toEqual({ decidedOn: '2026-12-01' });
});

test('a chefia escolhe o setor que recebe a revisão', async ({ page }) => {
  const calls = await mockApi(page, { ...chief, 'GET /control-lists': { status: 200, body: { lists: [monitoring] } }, 'PUT /control-lists/l-monitor': { status: 200, body: monitoring } });
  await page.goto('/expedicoes/configuracao/listas');
  await page.getByRole('button', { name: 'Alterar Monitoramento eletrônico' }).click();
  const form = page.getByRole('form', { name: 'Alterar Monitoramento eletrônico' });
  await form.getByRole('combobox', { name: /^Setor que recebe a revisão/ }).selectOption({ label: 'Cartório' });
  await form.getByRole('button', { name: 'Salvar lista' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'lista salva' })).toBeVisible();
  expect(calls.find((call) => call.key.startsWith('PUT'))?.body).toMatchObject({ reviewDays: 90, reviewSector: { spaceId: 'space', id: 's-cartorio' } });
  // Sem prazo de revisão, não há o que abrir: o campo some e o setor é retirado.
  await page.getByRole('button', { name: 'Alterar Monitoramento eletrônico' }).click();
  await form.getByLabel('Revisão a cada (dias)').fill('');
  await expect(form.getByRole('combobox', { name: /^Setor/ })).toHaveCount(0);
});

test('a chefia cria uma lista em branco com coluna de opção, e o erro preserva o que foi digitado', async ({ page }) => {
  let taken = true;
  const calls = await mockApi(page, { ...chief, 'GET /control-lists': { status: 200, body: { lists: [custodyList] } },
    'POST /control-lists': () => { const reply = taken ? { status: 409, body: { error: 'control_list_name_taken' } } : { status: 201, body: monitoring }; taken = false; return reply; } });
  await page.goto('/expedicoes/configuracao/listas');
  // Só há uma lista de réus presos por unidade: o modelo dela some.
  await expect(page.getByRole('button', { name: /^Réus presos/ })).toHaveCount(0);
  await page.getByRole('button', { name: /^Em branco/ }).click();
  const form = page.getByRole('form', { name: 'Nova lista' });
  await form.getByLabel('Nome', { exact: true }).fill('Fianças');
  await form.getByRole('button', { name: 'Adicionar coluna' }).click();
  const column = form.getByRole('group', { name: 'Coluna 1' });
  await column.getByLabel('Nome da coluna').fill('Forma');
  await column.getByLabel('Tipo').selectOption('option');
  await column.getByLabel('Opções, uma por linha').fill('Depósito\nParcelada');
  await form.getByRole('button', { name: 'Salvar lista' }).click();
  await expect(form.getByRole('alert')).toContainText('Já existe uma lista com esse nome');
  await expect(form.getByLabel('Nome', { exact: true })).toHaveValue('Fianças');
  await form.getByRole('button', { name: 'Salvar lista' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Fianças: lista salva.' })).toBeVisible();
  expect(calls.findLast((call) => call.key === 'POST /control-lists')?.body).toEqual({ name: 'Fianças', description: null, source: 'manual', reviewDays: null, alertDays: null,
    fields: [{ label: 'Forma', type: 'option', options: ['Depósito', 'Parcelada'] }], closeReasons: ['Término da medida'], reviewSector: null, report: null });
});

test('quem não configura o catálogo não cria listas, e quem não vê pessoas não lê registros', async ({ page }) => {
  const calls = await mockApi(page, { ...operation, 'GET /control-lists': { status: 200, body: { lists: [] } } });
  await page.goto('/expedicoes/configuracao/listas');
  await expect(page.getByRole('heading', { name: 'Sem permissão para configurar as listas' })).toBeVisible();
  await page.goto('/expedicoes/listas');
  await expect(page.getByRole('heading', { name: 'Nenhuma lista de controle' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Criar lista' })).toHaveCount(0);
  calls.length = 0;
  await mockApi(page, signedIn);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Sem permissão para ver as listas' })).toBeVisible();
});
