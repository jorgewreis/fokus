import { expect, test } from '@playwright/test';
import { authorization, mockApi, signedIn, type Replies } from './support';

// Listas de controle e situação prisional do réu (Jorge, 26/12/2026). Pessoas e processos fictícios.
const cnj = '0000001-59.2026.8.05.0001';
const other = '0000002-44.2026.8.05.0001';
const counts = { active: 2, overdue: 1, upcoming: 0 };
const custodyList = { id: 'l-presos', name: 'Réus presos', description: null, source: 'custody', reviewDays: 90, alertDays: 15, fields: [], closeReasons: [], archived: false, counts };
const monitoring = {
  id: 'l-monitor', name: 'Monitoramento eletrônico', description: 'Pessoas com tornozeleira.', source: 'manual', reviewDays: 90, alertDays: 15, archived: false, counts: { active: 1, overdue: 1, upcoming: 0 },
  fields: [{ id: 'f1', label: 'Tipo de medida', type: 'option', options: ['Cautelar', 'Protetiva'] }, { id: 'f2', label: 'Botão do pânico', type: 'boolean', options: [] }], closeReasons: ['Retirada do equipamento', 'Revogação'],
};
const record = { id: 'r1', cnj, personId: 'pe1', personName: 'Fulano Fictício', baseOn: '2026-09-01', nextReviewOn: '2026-11-30', reason: 'Decisão fictícia', values: { f1: 'Cautelar', f2: null }, closedOn: null, closeReason: null };
const pageOf = (list: object, items: unknown[]) => ({ list, total: items.length, page: 1, pageSize: 50, today: '2026-12-26', items });
const detainees = [
  { personId: 'pe1', personName: 'Fulano Fictício', nextReviewOn: '2026-12-20', restrictedActive: false, external: [], processes: [
    { cnj, situation: 'detained', type: 'preventive', startedOn: '2026-09-21', facility: 'Unidade Fictícia', nextReviewOn: '2026-12-20' },
    { cnj: other, situation: 'released', type: null, startedOn: null, facility: null, nextReviewOn: null }] },
  { personId: 'pe2', personName: 'Beltrano Fictício', nextReviewOn: null, restrictedActive: true, external: [{ process: null, court: 'Vara Fictícia', type: 'preventive', checkedOn: '2026-12-10' }], processes: [
    { cnj: other, situation: 'released', type: null, startedOn: null, facility: null, nextReviewOn: null }] },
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
};

test('mostra o réu preso com a situação em cada processo e filtra as revisões vencidas', async ({ page }) => {
  const calls = await mockApi(page, operation);
  await page.goto('/expedicoes/listas');
  const row = page.getByRole('row').filter({ hasText: 'Fulano Fictício' });
  await expect(row.getByRole('listitem').filter({ hasText: cnj })).toContainText('Preso');
  await expect(row.getByRole('listitem').filter({ hasText: other })).toContainText('Solto');
  await expect(row).toContainText('20/12/2026, vencida há');
  await expect(page.getByRole('row').filter({ hasText: 'Beltrano Fictício' })).toContainText('Preso por outra Vara');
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
  await include.getByLabel('Data-base').fill('2026-09-01');
  await include.getByLabel('Motivo da inclusão').fill('Decisão fictícia');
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
    fields: [{ label: 'Forma', type: 'option', options: ['Depósito', 'Parcelada'] }], closeReasons: ['Término da medida'] });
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
