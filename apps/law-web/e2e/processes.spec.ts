import { expect, test } from '@playwright/test';
import { expectModalKeyboard } from './modal';
import { authorization, list, mockApi, row, signedIn, type Replies } from './support';

const cnj = '0000001-59.2026.8.05.0001';
const cnj2 = '0000002-44.2026.8.05.0001';
const items = [
  { id: 'p1', cnj, className: 'Ação penal sintética', confidentialityLevel: 0, lastConsultedAt: '2026-12-06T15:00:00.000Z',
    lastConsultedSource: 'datajud', hasNews: true,
    situation: { text: 'Em andamento', movement: 'Conclusão sintética', date: '2026-12-02', origin: 'datajud' }, situationEditable: true, subjects: ['Roubo', 'Associação criminosa'], createdAt: '2026-12-01T12:00:00.000Z' },
  { id: 'p2', cnj: cnj2, className: null, confidentialityLevel: 3, lastConsultedAt: null,
    lastConsultedSource: null, hasNews: false,
    situation: null, situationEditable: true, subjects: [], createdAt: '2026-12-02T12:00:00.000Z' },
];
const processDetail = (item: (typeof items)[number], priorities: Array<{ code: string; weight: number }> = []) => ({
  organizationId: 'org', unitId: 'unit', id: item.id, cnj: item.cnj, defendantName: null,
  confidentialityLevel: item.confidentialityLevel, className: item.className, subjects: item.subjects,
  legalPriorities: priorities, createdAt: item.createdAt,
});
const withAccess = (permissions: string[]): Replies => ({
  ...signedIn,
  'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: [...authorization.permissions, ...permissions] } },
});
const both = withAccess(['process.read', 'process.create']);
const emptyExpeditions = {
  items: [], total: 0, visibleTotal: 0, page: 1, pageSize: 20,
  quickCounts: { mine: 0, overdue: 0, dueToday: 0, pendingConfirmation: 0 },
};
const detailReads = {
  [`GET /processes/${cnj}`]: { status: 200, body: processDetail(items[0]!) },
  [`GET /processes/${cnj2}`]: { status: 200, body: processDetail(items[1]!) },
  // Pré-carga da aba Expedições (REI-857); testes específicos sobrescrevem.
  'GET /workspaces/space/expedition-list': { status: 200, body: emptyExpeditions },
  // Pré-carga da aba Histórico (REI-858); testes específicos sobrescrevem.
  [`GET /processes/${cnj}/history`]: { status: 200, body: { events: [] } },
  [`GET /processes/${cnj2}/history`]: { status: 200, body: { events: [] } },
};
const capture = process.env.CAPTURE_DIR;
const shot = async (page: import('@playwright/test').Page, name: string) => {
  if (!capture) return;
  // Espera o card terminar de deslizar para a captura não sair translúcida.
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${capture}/${name}.png` });
};

test('lists the processes with news, secrecy and the display menu', async ({ page }) => {
  await mockApi(page, { ...both, 'GET /processes': { status: 200, body: { processes: items } } });
  await page.goto('/processes');
  const table = page.getByRole('table');
  await expect(table.getByRole('button', { name: cnj })).toBeVisible();
  await expect(table.getByRole('columnheader', { name: 'Assuntos' })).toBeVisible();
  // A última consulta cedeu lugar à prescrição: continua no Display.
  await expect(table.getByRole('columnheader', { name: 'Última consulta' })).toHaveCount(0);
  await expect(table.getByRole('columnheader', { name: 'Classe' })).toHaveCount(0);
  await expect(table).toContainText('Roubo · Associação criminosa');
  await expect(table.locator('.processes-class').nth(0)).toHaveText('Ação penal sintética');
  await expect(table.locator('.processes-class--empty')).toHaveText('Classe não informada');
  await expect(table).not.toContainText('DataJud');
  await expect(table.getByRole('columnheader', { name: 'Novidade' })).toHaveCount(0);
  await expect(table.getByRole('row').nth(1).getByRole('img', { name: 'Novidade' })).toBeVisible();
  await expect(table.getByRole('row').nth(2).getByRole('img', { name: 'Novidade' })).toHaveCount(0);
  await expect(table).toContainText('Sigilo médio');
  await expect(table).toContainText('Público');
  await shot(page, 'lista');

  await page.getByRole('button', { name: 'Exibir' }).click();
  await page.getByRole('group', { name: 'Colunas exibidas' }).getByLabel('Assuntos').uncheck();
  await expect(table.getByRole('columnheader', { name: 'Assuntos' })).toHaveCount(0);
  await page.getByRole('group', { name: 'Colunas exibidas' }).getByLabel('Última consulta').check();
  await expect(table).toContainText('06/12/2026');
  await shot(page, 'lista-display');
});

test('marks news as seen in bulk for the selected processes with NEW (REI-852)', async ({ page }) => {
  const cnj3 = '0000003-29.2026.8.05.0001';
  const withTwoNews = [
    items[0]!,
    { ...items[1]!, hasNews: false },
    { id: 'p3', cnj: cnj3, className: 'Ação penal sintética', confidentialityLevel: 0, lastConsultedAt: '2026-12-07T15:00:00.000Z',
      lastConsultedSource: 'datajud' as const, hasNews: true,
      situation: { text: 'Em andamento', movement: 'Juntada sintética', date: '2026-12-05', origin: 'datajud' as const },
      situationEditable: true, subjects: ['Furto'], createdAt: '2026-12-03T12:00:00.000Z' },
  ];
  let processes = withTwoNews;
  const calls = await mockApi(page, {
    ...both,
    'GET /processes': () => ({ status: 200, body: { processes } }),
    'GET /process-sectors': { status: 200, body: { sectors: [] } },
    'GET /processes/summary': { status: 200, body: summary },
    [`POST /processes/${cnj}/consultations/seen`]: { status: 202 },
    [`POST /processes/${cnj3}/consultations/seen`]: { status: 202 },
  });
  await page.goto('/processos/acervo');
  const table = page.getByRole('table');
  await expect(table.getByRole('button', { name: cnj })).toBeVisible();
  // O selo NEW ao lado do número anima; force evita flaky por “element is not stable”.
  await table.getByLabel(`Selecionar processo ${cnj}`).setChecked(true, { force: true });
  await table.getByLabel(`Selecionar processo ${cnj3}`).setChecked(true, { force: true });
  const bar = page.getByRole('region', { name: 'Ações em lote' });
  await expect(bar).toContainText('2 com novidade selecionados');
  processes = withTwoNews.map((item) => (item.hasNews ? { ...item, hasNews: false } : item));
  await bar.getByRole('button', { name: 'Marcar como visto' }).click();
  await expect.poll(() => calls.some((call) => call.key === `POST /processes/${cnj}/consultations/seen`)).toBe(true);
  await expect.poll(() => calls.some((call) => call.key === `POST /processes/${cnj3}/consultations/seen`)).toBe(true);
  await expect(bar).toHaveCount(0);
  await expect(table.getByRole('img', { name: 'Novidade' })).toHaveCount(0);
});

const summary = {
  total: 2, withNews: 1, noSituation: 1, restricted: 1, recent: 2,
  situations: [{ label: 'Em andamento', value: 1 }, { label: null, value: 1 }],
  classes: [{ label: 'Ação penal sintética', value: 1 }, { label: null, value: 1 }],
  generatedAt: '2026-12-10T12:00:00.000Z',
};

test('shows the panel with indicators, insight and charts from the server summary (REI-700)', async ({ page }) => {
  const calls = await mockApi(page, {
    ...both,
    'GET /processes/summary': { status: 200, body: summary },
    'GET /processes/consultation-health': { status: 200, body: { available: true, pending: 0, running: 0, failed: 0, oldestPendingAt: null } },
  });
  await page.goto('/processos');
  await expect(page.getByRole('heading', { name: 'Processos cadastrados' })).toBeVisible();
  await expect(page.getByRole('article', { name: 'Com novidade', exact: true })).toContainText('1');
  await expect(page.getByRole('article', { name: 'Sem situação', exact: true })).toContainText('1');
  await expect(page.getByRole('article', { name: 'Restritos', exact: true })).toContainText('1');
  await expect(page.getByRole('status').filter({ hasText: 'movimentação nova' })).toContainText('1 processo tem movimentação nova');
  await expect(page.getByRole('heading', { name: 'Situação dos processos' })).toBeVisible();
  await expect(page.getByRole('img', { name: /Classe não informada 50%/ })).toBeVisible();
  // The panel no longer reads the limited list to count.
  expect(calls.some((call) => call.key === 'GET /processes')).toBe(false);
  await shot(page, 'visao-geral');
});

test('shows DataJud/DJEN queue health on the panel with a link for unit admins (REI-853)', async ({ page }) => {
  const admin = withAccess(['process.read', 'process.create', 'unit.policies.manage']);
  await mockApi(page, {
    ...admin,
    'GET /processes/summary': { status: 200, body: summary },
    'GET /processes/consultation-health': {
      status: 200,
      body: { available: true, pending: 2, running: 1, failed: 3, oldestPendingAt: '2026-12-16T12:00:00.000Z' },
    },
  });
  await page.goto('/processos');
  await expect(page.getByRole('heading', { name: 'Consultas externas' })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'consultas na fila' })).toContainText('2 consultas na fila');
  await expect(page.getByRole('status').filter({ hasText: 'consultas com falha' })).toContainText('3 consultas com falha');
  await expect(page.getByRole('link', { name: 'Abrir Integrações' })).toHaveAttribute('href', '/sistema/integracoes');
});

test('counts beyond the list limit and folds the remaining classes into Outras', async ({ page }) => {
  await mockApi(page, { ...both, 'GET /processes/summary': { status: 200, body: {
    ...summary, total: 640, withNews: 0, noSituation: 0, restricted: 0,
    situations: [{ label: 'Em andamento', value: 640 }],
    classes: [{ label: 'Ação penal', value: 320 }, { label: 'Inquérito policial', value: 160 }, { label: 'Execução penal', value: 96 }, { label: 'Medida protetiva', value: 64 }],
  } } });
  await page.goto('/processos');
  await expect(page.getByRole('article', { name: 'Processos cadastrados', exact: true })).toContainText('640');
  await expect(page.getByRole('img', { name: /Outras 10%/ })).toBeVisible();
});

test('keeps the process list free of the panel', async ({ page }) => {
  await mockApi(page, { ...both, 'GET /processes': { status: 200, body: { processes: items } } });
  await page.goto('/processos/acervo');
  await expect(page.getByRole('table').getByRole('button', { name: cnj, exact: true })).toBeVisible();
  await expect(page.locator('.processes-overview')).toHaveCount(0);
});

test('searches by CNJ number on the server', async ({ page }) => {
  const calls = await mockApi(page, { ...both, 'GET /processes': { status: 200, body: { processes: items } } });
  await page.goto('/processes');
  await page.getByLabel('Buscar por CNJ ou nome da parte').fill('0000002');
  await expect.poll(() => calls.some((call) => call.key === 'GET /processes' && call.query === '?q=0000002')).toBe(true);
});

test('searches by party name on the server (REI-856)', async ({ page }) => {
  const calls = await mockApi(page, { ...both, 'GET /processes': { status: 200, body: { processes: items } } });
  await page.goto('/processes');
  await page.getByLabel('Buscar por CNJ ou nome da parte').fill('Vítima Sintética');
  // A lista monta `q` com URLSearchParams (espaço vira `+`), não encodeURIComponent (`%20`).
  await expect.poll(() => calls.some((call) => call.key === 'GET /processes' && call.query === `?${new URLSearchParams({ q: 'Vítima Sintética' })}`)).toBe(true);
});

test('shows the empty, error and no-permission states', async ({ page }) => {
  await mockApi(page, { ...both, 'GET /processes': { status: 200, body: { processes: [] } } });
  await page.goto('/processes');
  await expect(page.getByText('Nenhum processo cadastrado')).toBeVisible();
  await shot(page, 'lista-vazia');

  await mockApi(page, { ...both, 'GET /processes': { status: 500 } });
  await page.goto('/processes');
  // A leitura e as duas repetições automáticas falham (1 s e 2 s de espera) antes da tela de falha (Etapa 3b).
  await expect(page.getByText('Não foi possível carregar os processos')).toBeVisible({ timeout: 10_000 });
  await shot(page, 'lista-erro');
});

test('without the read permission the list is not requested', async ({ page }) => {
  const calls = await mockApi(page, signedIn);
  await page.goto('/processes');
  await expect(page.getByText('Sem permissão para ver os processos')).toBeVisible();
  expect(calls.filter((call) => call.key === 'GET /processes')).toHaveLength(0);
});

const personRow = { organizationId: 'o', unitId: 'u', id: 'pe1', nature: 'natural', fullName: 'Vítima Sintética', tradeName: null, birthDate: null, birthplace: null,
  createdAt: '2026-12-01T12:00:00.000Z', updatedAt: '2026-12-01T12:00:00.000Z',
  document: { type: 'cpf', masked: '***.***.*47-25' }, city: 'Ilhéus' };
// Homônimo (REI-771): mesmo nome, outro documento mascarado e outra cidade.
const homonymRow = { ...personRow, id: 'pe2', document: { type: 'cpf', masked: '***.***.*77-35' }, city: 'Itabuna' };

test('opens the detail with consultations and the people of the process, and links a person with a role (REI-707)', async ({ page }) => {
  const calls = await mockApi(page, {
    ...both,
    ...detailReads,
    'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: [...authorization.permissions, 'process.read', 'process.create', 'person.read', 'person.manage'] } },
    'GET /processes': { status: 200, body: { processes: items } },
    [`GET /processes/${cnj}`]: { status: 200, body: {
      id: 'p1', cnj, className: 'Ação penal sintética', subjects: ['Roubo'], defendantName: null,
      confidentialityLevel: 0, legalPriorities: [{ code: 'elderly', weight: 0 }], createdAt: '2026-12-01T12:00:00.000Z',
    } },
    [`GET /processes/${cnj}/consultations`]: { status: 200, body: { available: true, consultations: [{
      source: 'datajud', status: 'done', consultedAt: '2026-12-06T15:00:00.000Z', news: true,
      entries: [{ date: '2026-12-02', title: 'Conclusão sintética' }], notice: 'Resultado da fonte na data indicada.',
    }] } },
    [`GET /processes/${cnj}/people`]: { status: 200, body: {
      people: [{ personId: 'pe0', fullName: 'Testemunha Sintética', nature: 'natural', role: 'defense_witness', hasTaxId: true, provisionalId: null, createdAt: '2026-12-03T12:00:00.000Z' }],
      formerDefendants: [{ id: 'd1', fullName: 'Réu Sintético Um', cpfLast4: '4725', alternativeId: null, createdAt: '2026-12-03T12:00:00.000Z' }],
      defendantsEnabled: true,
    } },
    'GET /people': { status: 200, body: { people: [personRow, homonymRow], nextCursor: null } },
    [`POST /processes/${cnj}/people`]: { status: 201, body: {
      personId: 'pe1', fullName: 'Vítima Sintética', nature: 'natural', role: 'victim', hasTaxId: true, provisionalId: null, createdAt: '2026-12-07T12:00:00.000Z',
    } },
  });
  await page.goto('/processes');
  await expect(page.getByRole('img', { name: 'Novidade' })).toBeVisible();
  await page.getByRole('button', { name: cnj }).click();
  const detail = page.getByRole('dialog', { name: 'Detalhe do processo' });
  await expect(detail.getByRole('heading', { name: cnj })).toBeVisible();
  await expect(detail.getByRole('tab', { name: /Pessoas\s*1/ })).toBeVisible();
  await expect(detail.getByRole('region', { name: 'Cadastro' })).toContainText('Idoso');
  await detail.getByRole('tab', { name: 'Andamentos' }).click();
  const consultations = detail.getByRole('region', { name: 'Consultas externas' });
  await expect(consultations).toContainText('DataJud');
  await expect(consultations.getByText('Novidade')).toBeVisible();
  await expect(consultations).toContainText(/Consultado em/);
  await shot(page, 'detalhe');
  await detail.getByRole('tab', { name: /Pessoas/ }).click();
  const people = detail.getByRole('region', { name: 'Pessoas do processo' });
  await expect(people).toContainText('1 pessoa cadastrada');
  await expect(people).toContainText('Testemunha da defesa');
  await expect(people).toContainText('Testemunha Sintética');
  await expect(people.getByText('Réus do cadastro anterior')).toBeVisible();
  await expect(people).toContainText('***.***.*47-25');
  await shot(page, 'detalhe-pessoas');

  await people.getByRole('button', { name: 'Vincular pessoa' }).click();
  const dialog = people.getByRole('dialog', { name: 'Vincular pessoa' });
  const link = dialog.getByRole('button', { name: 'Vincular pessoa' });
  await expect(link).toBeDisabled();
  await dialog.getByLabel('Buscar pessoa no cadastro').fill('Vítima');
  // Dois homônimos: o documento mascarado e a cidade distinguem um do outro (REI-771); o número inteiro nunca aparece.
  const results = dialog.getByRole('list', { name: 'Pessoas encontradas' });
  await expect(results.getByRole('button')).toHaveCount(2);
  await expect(results).toContainText('CPF ***.***.*47-25 · Ilhéus');
  await expect(results).toContainText('CPF ***.***.*77-35 · Itabuna');
  await expect(dialog).not.toContainText(/\d{3}\.\d{3}\.\d{3}-\d{2}/);
  await results.getByRole('button', { name: /Itabuna/ }).click();
  await dialog.getByLabel('Papel no processo').selectOption('victim');
  await expect(link).toBeEnabled();
  await shot(page, 'detalhe-vincular');
  await link.click();
  await expect.poll(() => calls.find((call) => call.key === `POST /processes/${cnj}/people`)?.body)
    .toEqual({ personId: 'pe2', role: 'victim', provisionalId: null });
});

test('links a person without CPF marking Sem documento, with nothing to justify, and hides the Réu role without the add-on (REI-666, REI-704)', async ({ page }) => {
  const calls = await mockApi(page, {
    ...both,
    ...detailReads,
    'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: [...authorization.permissions, 'process.read', 'process.create', 'person.read'] } },
    'GET /processes': { status: 200, body: { processes: items } },
    [`GET /processes/${cnj}/consultations`]: { status: 200, body: { available: true, consultations: [] } },
    [`GET /processes/${cnj}/people`]: { status: 200, body: { people: [], formerDefendants: [], defendantsEnabled: false } },
    'GET /people': { status: 200, body: { people: [personRow], nextCursor: null } },
    [`POST /processes/${cnj}/people`]: { status: 201, body: {
      personId: 'pe1', fullName: 'Vítima Sintética', nature: 'natural', role: 'prosecutor', hasTaxId: false, provisionalId: 'Sem documento', createdAt: '2026-12-09T12:00:00.000Z',
    } },
  });
  await page.goto('/processes');
  await page.getByRole('button', { name: cnj }).click();
  const detail = page.getByRole('dialog', { name: 'Detalhe do processo' });
  await detail.getByRole('tab', { name: /Pessoas/ }).click();
  const people = detail.getByRole('region', { name: 'Pessoas do processo' });
  await expect(people).toContainText('Nenhuma pessoa cadastrada');
  await people.getByRole('button', { name: 'Vincular pessoa' }).click();
  const dialog = people.getByRole('dialog', { name: 'Vincular pessoa' });
  await expect(dialog.getByLabel('Papel no processo').getByRole('option', { name: 'Réu' })).toHaveCount(0);
  await dialog.getByLabel('Buscar pessoa no cadastro').fill('Vítima');
  await dialog.getByRole('button', { name: /Vítima Sintética/ }).click();
  await dialog.getByLabel('Papel no processo').selectOption('prosecutor');
  await dialog.getByRole('checkbox', { name: 'Sem documento' }).check();
  await expect(dialog.getByRole('textbox')).toHaveCount(0);
  await shot(page, 'vincular-sem-documento');
  await dialog.getByRole('button', { name: 'Vincular pessoa' }).click();
  await expect.poll(() => calls.find((call) => call.key === `POST /processes/${cnj}/people`)?.body)
    .toEqual({ personId: 'pe1', role: 'prosecutor', provisionalId: 'Sem documento' });
});

test('processo cível: oferece autor em lugar de vítima e não mostra a situação prisional', async ({ page }) => {
  const roles = ['claimant', 'defendant', 'defense_lawyer', 'public_defender', 'prosecution_witness', 'defense_witness', 'prosecutor', 'interested_third_party'];
  const roleLabels = { defendant: 'Executado', victim: 'Vítima', defense_witness: 'Testemunha do executado', prosecution_witness: 'Testemunha do exequente', public_defender: 'Defensor público',
    defense_lawyer: 'Advogado', prosecutor: 'Promotor de justiça', private_prosecutor: 'Assistente de acusação', interested_third_party: 'Terceiro interessado', claimant: 'Exequente' };
  const linked = { personId: 'pe0', fullName: 'Executado Sintético', nature: 'natural', role: 'defendant', hasTaxId: true, provisionalId: null, createdAt: '2026-12-03T12:00:00.000Z', detained: true, custodySituation: null };
  const calls = await mockApi(page, {
    ...both,
    ...detailReads,
    'GET /processes': { status: 200, body: { processes: items } },
    [`GET /processes/${cnj}/consultations`]: { status: 200, body: { available: true, consultations: [] } },
    [`GET /processes/${cnj}/people`]: { status: 200, body: { people: [linked], formerDefendants: [], defendantsEnabled: true, roles, roleLabels } },
    'GET /people': { status: 200, body: { people: [personRow], nextCursor: null } },
    [`POST /processes/${cnj}/people`]: { status: 201, body: { ...linked, personId: 'pe1', role: 'claimant' } },
  });
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto('/processes');
  await page.getByRole('button', { name: cnj }).click();
  const detail = page.getByRole('dialog', { name: 'Detalhe do processo' });
  await detail.getByRole('tab', { name: /Pessoas/ }).click();
  const people = detail.getByRole('region', { name: 'Pessoas do processo' });
  await expect(people).toContainText('Executado Sintético');
  await expect(people.getByRole('button', { name: /Situação prisional/ })).toHaveCount(0);
  await people.getByRole('button', { name: 'Vincular pessoa' }).click();
  const dialog = people.getByRole('dialog', { name: 'Vincular pessoa' });
  const role = dialog.getByLabel('Papel no processo');
  await expect(role).toHaveValue('claimant');
  await expect(role.getByRole('option')).toHaveText(roles.map((item) => roleLabels[item as keyof typeof roleLabels]));
  await dialog.getByLabel('Buscar pessoa no cadastro').fill('Sintética');
  await dialog.getByRole('button', { name: /Vítima Sintética/ }).click();
  await shot(page, 'vincular-civel');
  await dialog.getByRole('button', { name: 'Vincular pessoa' }).click();
  await expect.poll(() => calls.find((call) => call.key === `POST /processes/${cnj}/people`)?.body).toMatchObject({ personId: 'pe1', role: 'claimant' });
});

test('changes the role of a linked person and removes a person from the row menu', async ({ page }) => {
  const linked = { personId: 'pe0', fullName: 'Testemunha Sintética', nature: 'natural', role: 'defense_witness', hasTaxId: true, provisionalId: null, createdAt: '2026-12-03T12:00:00.000Z' };
  const calls = await mockApi(page, {
    ...both,
    ...detailReads,
    'GET /processes': { status: 200, body: { processes: items } },
    [`GET /processes/${cnj}/consultations`]: { status: 200, body: { available: true, consultations: [] } },
    [`GET /processes/${cnj}/people`]: { status: 200, body: { people: [linked], formerDefendants: [], defendantsEnabled: true } },
    [`PATCH /processes/${cnj}/people/pe0`]: { status: 200, body: { ...linked, role: 'victim' } },
    [`DELETE /processes/${cnj}/people/pe0`]: { status: 204 },
  });
  await page.goto('/processes');
  await page.getByRole('button', { name: cnj }).click();
  const detail = page.getByRole('dialog', { name: 'Detalhe do processo' });
  await detail.getByRole('tab', { name: /Pessoas/ }).click();
  const people = detail.getByRole('region', { name: 'Pessoas do processo' });
  await people.getByRole('button', { name: 'Ações de Testemunha Sintética' }).click();
  await shot(page, 'detalhe-pessoas-menu');
  await page.getByRole('menuitem', { name: 'Alterar papel' }).click();
  const dialog = people.getByRole('dialog', { name: 'Alterar papel' });
  await expect(dialog.getByLabel('Papel no processo')).toHaveValue('defense_witness');
  await dialog.getByLabel('Papel no processo').selectOption('victim');
  await dialog.getByRole('button', { name: 'Salvar' }).click();
  await expect.poll(() => calls.find((call) => call.key === `PATCH /processes/${cnj}/people/pe0`)?.body).toEqual({ role: 'victim' });
  await expect(dialog).toHaveCount(0);

  await people.getByRole('button', { name: 'Ações de Testemunha Sintética' }).click();
  await page.getByRole('menuitem', { name: 'Remover do processo' }).click();
  await expect.poll(() => calls.some((call) => call.key === `DELETE /processes/${cnj}/people/pe0`)).toBe(true);
});

test('registra a prisão pela ficha do processo e a soltura depois', async ({ page }) => {
  const custody = { id: 'c1', origin: 'process', cnj, type: 'preventive', startedOn: '2026-12-01', reviewBaseOn: '2026-12-01', facility: null, externalProcess: null, externalCourt: null, checkedOn: null, endedOn: null, endReason: null };
  const event = { id: 'e0', kind: 'start', on: '2026-12-01', type: 'preventive', facility: null, restartsReview: false, act: null, note: null, by: null, removable: false };
  let events: unknown[] = [event];
  let detained = false;
  const state = () => ({ personId: 'pe1', fullName: 'Fulano Fictício', detained, situation: detained ? 'detained' : 'released', custodies: detained ? [{ ...custody, reviewBaseOn: events.length > 1 ? '2026-12-02' : '2026-12-01', events }] : [], restrictedActive: false, reviewDays: 90 });
  const base = `/processes/${cnj}/people/pe1/custodies`;
  const calls = await mockApi(page, {
    ...both,
    ...detailReads,
    'GET /processes': { status: 200, body: { processes: items } },
    [`GET /processes/${cnj}/consultations`]: { status: 200, body: { available: true, consultations: [] } },
    [`GET /processes/${cnj}/people`]: () => ({ status: 200, body: { formerDefendants: [], defendantsEnabled: true, people: [{ personId: 'pe1', fullName: 'Fulano Fictício', nature: 'natural', role: 'defendant', hasTaxId: false, provisionalId: null, createdAt: '2026-12-03T12:00:00.000Z', detained, custodySituation: detained ? 'detained' : 'released' }] } }),
    [`GET ${base}`]: () => ({ status: 200, body: state() }),
    [`POST ${base}`]: () => { detained = true; return { status: 201, body: state() }; },
    [`GET /processes/${cnj}/acts`]: { status: 200, body: { consultedAt: '2026-12-05T12:00:00.000Z', acts: [{ key: 'k1', at: '2026-12-02T12:00:00.000Z', title: 'Decisão', act: null }, { key: 'k0', at: '2026-11-01T12:00:00.000Z', title: 'Despacho', act: null }] } },
    [`POST ${base}/c1/decisions`]: () => { events = [{ ...event, type: 'flagrante' }, { ...event, id: 'e1', kind: 'conversion', on: '2026-12-02', restartsReview: true, act: 'Decisão', note: 'Audiência de custódia', by: 'Ana Lima', removable: true }]; return { status: 200, body: state() }; },
    [`DELETE ${base}/c1/decisions/e1`]: () => { events = [event]; return { status: 200, body: state() }; },
    [`POST ${base}/c1/end`]: () => { detained = false; return { status: 200, body: state() }; },
  });
  await page.goto('/processes');
  await page.getByRole('button', { name: cnj }).click();
  await page.getByRole('dialog', { name: 'Detalhe do processo' }).getByRole('tab', { name: /Pessoas/ }).click();
  await page.getByRole('button', { name: 'Situação prisional de Fulano Fictício: Solto' }).click();
  const dialog = page.getByRole('dialog', { name: 'Situação prisional' });
  await expect(dialog).toContainText('Nenhuma prisão ativa registrada');
  await dialog.getByRole('button', { name: 'Registrar prisão', exact: true }).click();
  await dialog.getByLabel('Data da prisão').fill('2026-12-01');
  await dialog.getByRole('button', { name: 'Salvar' }).click();
  await expect(dialog).toContainText('Preso neste processo');
  expect(calls.find((call) => call.key === `POST ${base}`)?.body).toEqual({ origin: 'process', type: 'preventive', startedOn: '2026-12-01', facility: null });
  // A conversão entra como decisão ligada ao ato do processo, que preenche a data, e diz o que a prisão era antes.
  await dialog.getByRole('button', { name: 'Registrar decisão' }).click();
  await dialog.getByLabel('O que foi decidido').selectOption({ label: 'Conversão em preventiva' });
  await expect(dialog.getByLabel('Antes, a prisão era')).toHaveValue('flagrante');
  // O ato anterior à prisão não é oferecido.
  await expect(dialog.getByLabel('Ato do processo (opcional)').getByRole('option')).toHaveText(['Sem ligar a um ato', 'Decisão, de 02/12/2026']);
  await dialog.getByLabel('Ato do processo (opcional)').selectOption({ label: 'Decisão, de 02/12/2026' });
  await expect(dialog.getByLabel('Data da decisão')).toHaveValue('2026-12-02');
  await expect(dialog).toContainText('Próxima revisão: 02/03/2027');
  await shot(page, 'decisao-da-prisao');
  await dialog.getByRole('button', { name: 'Salvar' }).click();
  const line = dialog.getByRole('list', { name: 'Histórico da prisão' });
  await expect(line).toContainText('Conversão em preventiva');
  await expect(line).toContainText('Registrada por Ana Lima');
  await expect(line.getByRole('listitem').last()).toContainText('02/03/2027');
  expect(calls.find((call) => call.key === `POST ${base}/c1/decisions`)?.body).toEqual({ kind: 'conversion', on: '2026-12-02', actKey: 'k1', fromType: 'flagrante' });
  await dialog.getByRole('button', { name: 'Excluir Conversão em preventiva de 02/12/2026' }).click();
  await dialog.getByRole('button', { name: 'Excluir decisão' }).click();
  await expect(line).not.toContainText('Conversão em preventiva');
  await shot(page, 'situacao-prisional');
  await expect(page.locator('.pd-custody__open')).toHaveText('Preso');
  await dialog.getByRole('button', { name: 'Registrar fim da prisão' }).click();
  await dialog.getByLabel('Data', { exact: true }).fill('2026-12-20');
  await dialog.getByRole('button', { name: 'Salvar' }).click();
  await expect(dialog).toContainText('Sem prisão ativa');
  expect(calls.find((call) => call.key === `POST ${base}/c1/end`)?.body).toEqual({ endedOn: '2026-12-20', reason: 'release' });
});

test('shows the latest DataJud movement as the situation and still lets the unit change it afterwards', async ({ page }) => {
  const calls = await mockApi(page, {
    ...both,
    ...detailReads,
    'GET /processes': { status: 200, body: { processes: items } },
    [`GET /processes/${cnj}/consultations`]: { status: 200, body: { available: true, consultations: [] } },
    [`GET /processes/${cnj}/defendants`]: { status: 200, body: { defendants: [] } },
    [`GET /processes/${cnj2}/consultations`]: { status: 200, body: { available: true, consultations: [] } },
    [`GET /processes/${cnj2}/defendants`]: { status: 200, body: { defendants: [] } },
    [`PUT /processes/${cnj}/situation`]: { status: 204 },
    [`PUT /processes/${cnj2}/situation`]: { status: 204 },
  });
  await page.goto('/processes');
  const rows = page.locator('tbody tr');
  await expect(rows.nth(0)).toContainText('Em andamento');
  await expect(rows.nth(0)).not.toContainText('02/12/2026');
  await expect(rows.nth(0)).not.toContainText('Conclusão sintética');
  await expect(rows.nth(0).locator('.panel-source-tag')).toHaveCount(0);

  await page.getByRole('button', { name: cnj }).click();
  const detail = page.getByRole('dialog', { name: 'Detalhe do processo' });
  const sheet = detail.getByRole('region', { name: 'Cadastro' });
  await expect(sheet).toContainText('Em andamento');
  await expect(sheet).toContainText('DataJud');
  await detail.getByRole('button', { name: 'Editar situação' }).click();
  const edit = detail.getByRole('form', { name: 'Alterar situação' });
  await expect(edit).toContainText('02/12/2026 · Conclusão sintética');
  // Vocabulário alinhado (REI-668): a sugestão do DataJud já está no enum e pode ser adotada.
  await expect(edit.getByLabel('Situação da unidade')).toHaveValue('Em andamento');
  await shot(page, 'detalhe-editando-situacao');
  await edit.getByRole('button', { name: 'Salvar' }).click();
  await expect.poll(() => calls.find((call) => call.key === `PUT /processes/${cnj}/situation`)?.body).toEqual({ text: 'Em andamento', origin: 'manual' });

  await page.getByRole('button', { name: cnj2 }).click();
  await expect(detail.getByRole('heading', { name: cnj2 })).toBeVisible();
  await detail.getByRole('button', { name: 'Editar situação' }).click();
  await detail.getByLabel('Situação da unidade').selectOption('Em andamento');
  await detail.getByRole('form', { name: 'Alterar situação' }).getByRole('button', { name: 'Salvar' }).click();
  await expect.poll(() => calls.find((call) => call.key === `PUT /processes/${cnj2}/situation`)?.body).toEqual({ text: 'Em andamento', origin: 'manual' });
});

test('registers a process by CNJ number and secrecy level, then starts the background lookup', async ({ page }) => {
  const calls = await mockApi(page, {
    ...both,
    'GET /processes': { status: 200, body: { processes: [] } },
    'POST /processes': { status: 201, body: { process: { cnj, confidentialityLevel: 2 }, reused: false } },
    [`POST /processes/${cnj}/consultations`]: { status: 202 },
  });
  await page.goto('/processes/new');
  await shot(page, 'cadastro');
  const save = page.getByRole('button', { name: 'Salvar' });
  await page.getByLabel('Número CNJ').fill('0000001-00.2026.8.05.0001');
  await expect(page.getByText('Número CNJ inválido: o dígito verificador não confere.')).toBeVisible();
  await expect(save).toBeDisabled();
  await shot(page, 'cadastro-erro');

  await page.getByLabel('Número CNJ').fill(cnj);
  await page.getByLabel('Sigilo').selectOption('2');
  await expect(page.getByLabel('Sigilo')).toHaveValue('2');
  await expect(page.getByRole('status').filter({ hasText: 'sigilo grau 1 ou superior' })).toContainText('sigilo grau 1 ou superior');
  await expect(save).toBeEnabled();
  await save.click();
  await expect.poll(() => calls.find((call) => call.key === 'POST /processes')?.body)
    .toEqual({ cnj, confidentialityLevel: 2 });
  // Grau > 0 não dispara consulta externa (a API recusa com 409 court_consultation_restricted).
  expect(calls.some((call) => call.key === `POST /processes/${cnj}/consultations`)).toBe(false);
  await expect(page).toHaveURL(new RegExp(`/processos/acervo\\?cadastrado=${cnj.replaceAll('.', '\\.')}&sigilo=2`));
  // The list below also announces its loading in a status of its own while it is read.
  await expect(page.getByRole('status').filter({ hasText: 'cadastrado com sigilo 2' })).toBeVisible();
});

test('sends selected legal priorities on registration and shows them in the detail', async ({ page }) => {
  const calls = await mockApi(page, {
    ...both,
    'GET /processes': { status: 200, body: { processes: [{
      ...items[0],
      id: 'p1', cnj, confidentialityLevel: 0,
    }] } },
    'POST /processes': { status: 201, body: { process: { cnj, confidentialityLevel: 0 }, reused: false } },
    [`POST /processes/${cnj}/consultations`]: { status: 202 },
    [`GET /processes/${cnj}`]: { status: 200, body: {
      id: 'p1', cnj, className: 'Ação penal sintética', subjects: [], defendantName: null,
      confidentialityLevel: 0,
      legalPriorities: [{ code: 'elderly', weight: 0 }, { code: 'detained_defendant', weight: 0 }],
      createdAt: '2026-12-01T12:00:00.000Z',
    } },
    [`GET /processes/${cnj}/consultations`]: { status: 200, body: { available: true, consultations: [] } },
    [`GET /processes/${cnj}/defendants`]: { status: 200, body: { defendants: [] } },
  });
  await page.goto('/processes/new');
  await page.getByLabel('Número CNJ').fill(cnj);
  await page.getByLabel('Idoso').check();
  await page.getByLabel('Réu preso').check();
  await page.getByRole('button', { name: 'Salvar' }).click();
  await expect.poll(() => calls.find((call) => call.key === 'POST /processes')?.body)
    .toEqual({ cnj, confidentialityLevel: 0, legalPriorities: ['elderly', 'detained_defendant'] });

  await page.goto('/processes');
  await page.getByRole('button', { name: cnj }).click();
  const priorities = page.getByRole('dialog', { name: 'Detalhe do processo' }).getByRole('region', { name: 'Cadastro' });
  await expect(priorities).toContainText('Idoso');
  await expect(priorities).toContainText('Réu preso');
});

test('persists secrecy level 1 without calling external consultation', async ({ page }) => {
  const calls = await mockApi(page, {
    ...both,
    'GET /processes': { status: 200, body: { processes: [] } },
    'POST /processes': { status: 201, body: { process: { cnj, confidentialityLevel: 1 }, reused: false } },
  });
  await page.goto('/processes/new');
  await page.getByLabel('Número CNJ').fill(cnj);
  await page.getByLabel('Sigilo').selectOption('1');
  await expect(page.getByLabel('Sigilo')).toHaveValue('1');
  // REI-669: grau 1 (segredo de justiça) explica que DataJud/DJEN não são consultados após salvar.
  // Grau 1 ainda dispara prévia: pode coexistir com "Consultando as fontes…".
  const restriction = page.getByRole('status').filter({ hasText: 'sigilo grau 1 ou superior' });
  await expect(restriction).toContainText('DataJud');
  await expect(restriction).toContainText('DJEN');
  await page.getByRole('button', { name: 'Salvar' }).click();
  await expect.poll(() => calls.find((call) => call.key === 'POST /processes')?.body)
    .toEqual({ cnj, confidentialityLevel: 1 });
  expect(calls.some((call) => call.key.startsWith('POST /processes/') && call.key.endsWith('/consultations'))).toBe(false);
  await expect(page).toHaveURL(/sigilo=1/);
  await expect(page.getByRole('status').filter({ hasText: 'Segredo de justiça' })).toBeVisible();
});

test('explains DataJud/DJEN restriction for secrecy grade 1 in the process detail (REI-669)', async ({ page }) => {
  const secret = '0000003-28.2026.8.05.0001';
  const grade1 = {
    id: 'p3', cnj: secret, className: null, confidentialityLevel: 1, lastConsultedAt: null,
    lastConsultedSource: null, hasNews: false, situation: null, situationEditable: true, subjects: [],
    createdAt: '2026-12-03T12:00:00.000Z',
  };
  await mockApi(page, {
    ...both,
    'GET /processes': { status: 200, body: { processes: [grade1] } },
    [`GET /processes/${secret}`]: { status: 200, body: processDetail(grade1) },
    [`GET /processes/${secret}/consultations`]: { status: 200, body: { available: false, consultations: [] } },
    [`GET /processes/${secret}/defendants`]: { status: 200, body: { defendants: [] } },
  });
  await page.goto('/processes');
  await page.getByRole('button', { name: secret }).click();
  const detail = page.getByRole('dialog', { name: 'Detalhe do processo' });
  await expect(detail).toContainText('sigilo grau 1 ou superior');
  await detail.getByRole('tab', { name: 'Andamentos' }).click();
  const consultations = detail.getByRole('region', { name: 'Consultas externas' });
  await expect(consultations).toContainText('DataJud');
  await expect(consultations).toContainText('DJEN');
  await expect(consultations.getByRole('button', { name: 'Consultar agora' })).toHaveCount(0);
  await expect(detail.getByRole('region', { name: 'Inclusões de sigilo' })).toHaveCount(0);
});

test('warns when reuse would keep a different secrecy level', async ({ page }) => {
  const calls = await mockApi(page, {
    ...both,
    'POST /processes': { status: 200, body: { process: { cnj, confidentialityLevel: 0 }, reused: true } },
  });
  await page.goto('/processes/new');
  await page.getByLabel('Número CNJ').fill(cnj);
  await page.getByLabel('Sigilo').selectOption('3');
  await page.getByRole('button', { name: 'Salvar' }).click();
  await expect.poll(() => calls.find((call) => call.key === 'POST /processes')?.body)
    .toEqual({ cnj, confidentialityLevel: 3 });
  await expect(page.getByRole('alert').filter({ hasText: 'já está cadastrado com sigilo 0' })).toBeVisible();
  await expect(page).toHaveURL(/\/processos\/novo/);
});

test('classe and assuntos are never inputs on the registration form', async ({ page }) => {
  await mockApi(page, both);
  await page.goto('/processes/new');
  await expect(page.getByRole('textbox')).toHaveCount(1);
  await expect(page.getByRole('combobox')).toHaveCount(1);
});

test('shows consulting skeleton then filled seal with the answering source (REI-859 / REI-863)', async ({ page }) => {
  let releasePreview!: () => void;
  const holdPreview = new Promise<void>((resolve) => { releasePreview = resolve; });
  const calls = await mockApi(page, {
    ...both,
    'GET /processes': { status: 200, body: { processes: [] } },
    'GET /processes/preview': () => ({
      status: 200,
      body: {
        available: true, found: true, source: 'datajud',
        class: { code: 283, name: 'Ação Penal' },
        subjects: [{ code: 3370, name: 'Roubo' }, { code: 3438, name: 'Associação criminosa' }],
      },
      hold: holdPreview,
    }),
    'POST /processes': { status: 201, body: { process: { cnj, confidentialityLevel: 0 }, reused: false } },
    [`POST /processes/${cnj}/consultations`]: { status: 202 },
  });
  await page.goto('/processes/new');
  await page.getByLabel('Número CNJ').fill(cnj);
  const form = page.getByRole('form', { name: 'Cadastrar processo' });
  await expect(form.getByRole('status', { name: 'Consultando as fontes…' })).toBeVisible();
  releasePreview();
  await expect(form.getByRole('status').filter({ hasText: 'Preenchido pelo DataJud' })).toBeVisible();
  await expect(form).toContainText('Ação Penal (283)');
  await expect(form).toContainText('Roubo (3370)');
  await expect(form).toContainText('Preenchida pelo DataJud e bloqueada para edição.');
  await expect(page.getByRole('textbox')).toHaveCount(1);
  await shot(page, 'cadastro-preenchido');
  await page.getByRole('button', { name: 'Salvar' }).click();
  await expect.poll(() => calls.find((call) => call.key === 'POST /processes')?.body)
    .toEqual({ cnj, confidentialityLevel: 0, classCode: 283, subjectCodes: [3370, 3438] });
  await expect.poll(() => calls.some((call) => call.key === `POST /processes/${cnj}/consultations`)).toBe(true);
});

test('names DJEN when that source answered the preview (REI-863)', async ({ page }) => {
  await mockApi(page, {
    ...both,
    'GET /processes': { status: 200, body: { processes: [] } },
    'GET /processes/preview': {
      status: 200,
      body: {
        available: true, found: true, source: 'djen',
        class: { code: 283, name: 'Ação Penal' },
        subjects: [{ code: 3370, name: 'Roubo' }],
      },
    },
  });
  await page.goto('/processes/new');
  await page.getByLabel('Número CNJ').fill(cnj);
  const form = page.getByRole('form', { name: 'Cadastrar processo' });
  await expect(form.getByRole('status').filter({ hasText: 'Preenchido pelo DJEN' })).toBeVisible();
  await expect(form).toContainText('Preenchida pelo DJEN e bloqueada para edição.');
  await expect(form).toContainText('Preenchidos pelo DJEN e bloqueados para edição.');
});

test('without a source answer shows absence is not nonexistence and allows CNJ codes (REI-859 / REI-863)', async ({ page }) => {
  const calls = await mockApi(page, {
    ...both,
    'GET /processes': { status: 200, body: { processes: [] } },
    'GET /processes/preview': { status: 200, body: { available: true, found: false, source: null, class: null, subjects: [] } },
    'GET /cnj-tables/class/283': { status: 200, body: { kind: 'class', code: 283, name: 'Ação Penal', active: true } },
    'GET /cnj-tables/subject/3370': { status: 200, body: { kind: 'subject', code: 3370, name: 'Roubo', active: true } },
    'POST /processes': { status: 201, body: { process: { cnj, confidentialityLevel: 0 }, reused: false } },
    [`POST /processes/${cnj}/consultations`]: { status: 202 },
  });
  await page.goto('/processes/new');
  await page.getByLabel('Número CNJ').fill(cnj);
  const form = page.getByRole('form', { name: 'Cadastrar processo' });
  await expect(form.getByRole('status').filter({ hasText: 'Isso não significa que o processo não exista.' })).toBeVisible();
  await form.getByLabel('Número da classe na tabela do CNJ').fill('283');
  await form.getByRole('button', { name: 'Usar número' }).click();
  await expect(form).toContainText('Ação Penal (283)');
  await form.getByLabel('Número do assunto na tabela do CNJ').fill('3370');
  await form.getByRole('button', { name: 'Adicionar assunto' }).click();
  await expect(form).toContainText('Roubo (3370)');
  await shot(page, 'cadastro-codigo');
  await page.getByRole('button', { name: 'Salvar' }).click();
  await expect.poll(() => calls.find((call) => call.key === 'POST /processes')?.body)
    .toEqual({ cnj, confidentialityLevel: 0, classCode: 283, subjectCodes: [3370] });
});

test('grants and revokes secrecy inclusions on restricted processes', async ({ page }) => {
  const restricted = cnj2;
  let inclusions: Array<{
    includedSubject: string; validFrom: string; validUntil: string | null; grantedBySubject: string; revokedAt: string | null;
  }> = [];
  const members = [
    { subject: 'server-synthetic', userIdentifier: 'server@example.com', cpfLinked: true, displayName: 'Servidora Sintética',
      role: 'server', profileCode: 'server', profileName: 'Servidor', status: 'active', updatedAt: '2026-12-01T12:00:00.000Z' },
    { subject: 'admin-synthetic', userIdentifier: 'admin@example.com', cpfLinked: true, displayName: 'Admin Sintético',
      role: 'administrator', profileCode: 'administrator', profileName: 'Administrador', status: 'active', updatedAt: '2026-12-01T12:00:00.000Z' },
  ];
  const manager = withAccess(['process.read', 'process.create', 'process.inclusions.manage']);
  const calls = await mockApi(page, {
    ...manager,
    ...detailReads,
    'GET /processes': { status: 200, body: { processes: items } },
    'GET /authorization/members': () => ({ status: 200, body: members }),
    'GET /processes/p2/inclusions': () => ({ status: 200, body: inclusions }),
    'POST /processes/p2/inclusions': (_url, body) => {
      const input = body as { includedSubject: string; validUntil?: string | null };
      inclusions = [{
        includedSubject: input.includedSubject,
        validFrom: '2026-12-09T12:00:00.000Z',
        validUntil: input.validUntil ?? null,
        grantedBySubject: 'lead-synthetic',
        revokedAt: null,
      }];
      return { status: 204 };
    },
    'DELETE /processes/p2/inclusions/server-synthetic': () => {
      inclusions = inclusions.map((item) => item.includedSubject === 'server-synthetic'
        ? { ...item, revokedAt: '2026-12-09T13:00:00.000Z' } : item);
      return { status: 204 };
    },
    [`GET /processes/${cnj}/consultations`]: { status: 200, body: { available: true, consultations: [] } },
    [`GET /processes/${cnj}/defendants`]: { status: 200, body: { defendants: [] } },
    [`GET /processes/${restricted}/consultations`]: { status: 200, body: { available: false, consultations: [] } },
    [`GET /processes/${restricted}/defendants`]: { status: 200, body: { defendants: [] } },
  });

  await page.goto('/processes');
  await page.getByRole('button', { name: cnj }).click();
  await expect(page.getByRole('dialog', { name: 'Detalhe do processo' }).getByRole('region', { name: 'Inclusões de sigilo' })).toHaveCount(0);

  await page.getByRole('button', { name: restricted }).click();
  const detail = page.getByRole('dialog', { name: 'Detalhe do processo' });
  const block = detail.getByRole('region', { name: 'Inclusões de sigilo' });
  await expect(block).toContainText('Nenhuma inclusão vigente.');
  await expect.poll(() => calls.some((call) => call.key === 'GET /processes/p2/inclusions')).toBe(true);

  await block.getByLabel('Pessoa da unidade').selectOption('server-synthetic');
  await block.getByRole('button', { name: 'Conceder inclusão' }).click();
  await expect.poll(() => calls.find((call) => call.key === 'POST /processes/p2/inclusions')?.body)
    .toEqual({ includedSubject: 'server-synthetic', validUntil: null });
  await expect(block).toContainText('Servidora Sintética');
  await expect(block).toContainText('sem prazo');

  await block.getByRole('button', { name: 'Revogar' }).click();
  await page.getByRole('alertdialog', { name: 'Revogar inclusão?' }).getByRole('button', { name: 'Revogar' }).click();
  await expect.poll(() => calls.some((call) => call.key === 'DELETE /processes/p2/inclusions/server-synthetic')).toBe(true);
  await expect(block).toContainText('Nenhuma inclusão vigente.');
});

test('without inclusions permission the secrecy block is not requested', async ({ page }) => {
  const restricted = cnj2;
  const calls = await mockApi(page, {
    ...both,
    ...detailReads,
    'GET /processes': { status: 200, body: { processes: items } },
    [`GET /processes/${restricted}/consultations`]: { status: 200, body: { available: false, consultations: [] } },
    [`GET /processes/${restricted}/defendants`]: { status: 200, body: { defendants: [] } },
  });
  await page.goto('/processes');
  await page.getByRole('button', { name: restricted }).click();
  await expect(page.getByRole('dialog', { name: 'Detalhe do processo' }).getByRole('region', { name: 'Inclusões de sigilo' })).toHaveCount(0);
  expect(calls.some((call) => call.key.includes('/inclusions'))).toBe(false);
});

test('corrects secrecy, class, subjects and legal priorities from the process detail', async ({ page }) => {
  const updated = {
    ...processDetail(items[0]!, [{ code: 'elderly', weight: 10 }]),
    confidentialityLevel: 2,
    className: 'Ação Penal',
    subjects: ['Roubo'],
  };
  // Stateful like the API: after a save, the card reads the process again and gets the saved version.
  let stored: unknown = processDetail(items[0]!);
  const calls = await mockApi(page, {
    ...both,
    ...detailReads,
    [`GET /processes/${cnj}`]: () => ({ status: 200, body: stored }),
    'GET /processes': { status: 200, body: { processes: items } },
    'GET /cnj-tables/class/283': { status: 200, body: { kind: 'class', code: 283, name: 'Ação Penal', active: true } },
    'GET /cnj-tables/subject/3370': { status: 200, body: { kind: 'subject', code: 3370, name: 'Roubo', active: true } },
    [`PATCH /processes/${cnj}`]: () => { stored = updated; return { status: 200, body: updated }; },
    [`GET /processes/${cnj}/consultations`]: { status: 200, body: { available: true, consultations: [] } },
    [`GET /processes/${cnj}/defendants`]: { status: 200, body: { defendants: [] } },
  });
  await page.goto('/processes');
  await page.getByRole('button', { name: cnj }).click();
  const detail = page.getByRole('dialog', { name: 'Detalhe do processo' });
  const patches = () => calls.filter((call) => call.key === `PATCH /processes/${cnj}`).map((call) => call.body);

  await detail.getByRole('button', { name: 'Editar sigilo' }).click();
  const level = detail.getByRole('form', { name: 'Alterar sigilo' });
  await expect(level.getByLabel('Sigilo do processo')).toHaveValue('0');
  await level.getByLabel('Sigilo do processo').selectOption('2');
  await level.getByRole('button', { name: 'Salvar' }).click();
  await expect.poll(patches).toEqual([{ confidentialityLevel: 2 }]);
  await expect(detail.getByRole('region', { name: 'Cadastro' })).toContainText('Sigilo mínimo');

  await detail.getByRole('button', { name: 'Editar classe' }).click();
  const klass = detail.getByRole('form', { name: 'Alterar classe' });
  await klass.getByLabel('Número da classe na tabela do CNJ').fill('283');
  await klass.getByRole('button', { name: 'Usar número' }).click();
  await expect(klass).toContainText('Ação Penal (283)');
  await shot(page, 'detalhe-editando-classe');
  await klass.getByRole('button', { name: 'Salvar' }).click();
  await expect.poll(() => patches().at(-1)).toEqual({ classCode: 283 });

  await detail.getByRole('button', { name: 'Editar assuntos' }).click();
  const subjects = detail.getByRole('form', { name: 'Alterar assuntos' });
  await subjects.getByLabel('Número do assunto na tabela do CNJ').fill('3370');
  await subjects.getByRole('button', { name: 'Adicionar assunto' }).click();
  await expect(subjects).toContainText('Roubo (3370)');
  await subjects.getByRole('button', { name: 'Salvar' }).click();
  await expect.poll(() => patches().at(-1)).toEqual({ subjectCodes: [3370] });

  await detail.getByRole('button', { name: 'Editar prioridades' }).click();
  const priorities = detail.getByRole('form', { name: 'Alterar prioridades' });
  await priorities.getByLabel('Prioridade legal').selectOption('detained_defendant');
  await priorities.getByRole('button', { name: 'Adicionar' }).click();
  await expect(priorities).toContainText('Réu preso');
  await shot(page, 'detalhe-editando-prioridades');
  await expect(priorities).toContainText('Idoso');
  await priorities.getByRole('button', { name: 'Remover prioridade Réu preso' }).click();
  await priorities.getByRole('button', { name: 'Salvar' }).click();
  await expect.poll(() => patches().at(-1)).toEqual({ legalPriorities: ['elderly'] });
});

test('says whether the deadlines run through the recess and lets the court order be marked', async ({ page }) => {
  let stored: object = { ...processDetail(items[0]!), competence: 'criminal', deadlinesRunInRecess: false };
  const calls = await mockApi(page, {
    ...both,
    ...detailReads,
    'GET /processes': { status: 200, body: { processes: items } },
    [`GET /processes/${cnj}`]: () => ({ status: 200, body: stored }),
    [`PATCH /processes/${cnj}`]: () => { stored = { ...stored, deadlinesRunInRecess: true }; return { status: 200, body: stored }; },
    [`GET /processes/${cnj}/consultations`]: { status: 200, body: { available: true, consultations: [] } },
    [`GET /processes/${cnj}/defendants`]: { status: 200, body: { defendants: [] } },
  });
  await page.goto('/processes');
  await page.getByRole('button', { name: cnj }).click();
  const detail = page.getByRole('dialog', { name: 'Detalhe do processo' });
  await expect(detail.getByText('Ficam suspensos')).toBeVisible();
  await detail.getByRole('button', { name: 'Editar prazos no recesso' }).click();
  await detail.getByRole('checkbox', { name: 'Correm por decisão do juiz' }).check();
  await detail.getByRole('button', { name: 'Salvar' }).click();
  await expect.poll(() => calls.find((call) => call.key === `PATCH /processes/${cnj}`)?.body).toEqual({ deadlinesRunInRecess: true });
  await expect(detail.getByRole('button', { name: 'Editar prazos no recesso' })).toBeVisible();
  await expect(detail.getByText('Correm por decisão do juiz')).toBeVisible();
});

test('a minor victim locks the child and adolescent priority in the cadastro form', async ({ page }) => {
  const locked = { ...processDetail(items[0]!, [{ code: 'child_or_adolescent', weight: 10 }]), lockedLegalPriorities: ['child_or_adolescent'] };
  const calls = await mockApi(page, {
    ...both,
    ...detailReads,
    'GET /processes': { status: 200, body: { processes: items } },
    [`GET /processes/${cnj}`]: { status: 200, body: locked },
    [`PATCH /processes/${cnj}`]: { status: 200, body: locked },
    [`GET /processes/${cnj}/consultations`]: { status: 200, body: { available: true, consultations: [] } },
    [`GET /processes/${cnj}/defendants`]: { status: 200, body: { defendants: [] } },
  });
  await page.goto('/processes');
  await page.getByRole('button', { name: cnj }).click();
  const detail = page.getByRole('dialog', { name: 'Detalhe do processo' });
  await detail.getByRole('button', { name: 'Editar prioridades' }).click();
  const form = detail.getByRole('form', { name: 'Alterar prioridades' });
  await expect(form).toContainText('Criança/adolescente');
  await expect(form.getByRole('button', { name: 'Remover prioridade Criança/adolescente' })).toHaveCount(0);
  await expect(form).toContainText('vítima menor de 18 anos');
  await form.getByLabel('Prioridade legal').selectOption('elderly');
  await form.getByRole('button', { name: 'Adicionar' }).click();
  await form.getByRole('button', { name: 'Salvar' }).click();
  await expect.poll(() => (calls.find((call) => call.key === `PATCH /processes/${cnj}`)?.body as { legalPriorities: string[] } | undefined)?.legalPriorities.sort())
    .toEqual(['child_or_adolescent', 'elderly']);
});

test('without create permission the cadastro form is not shown', async ({ page }) => {
  const readOnly = withAccess(['process.read']);
  const calls = await mockApi(page, {
    ...readOnly,
    ...detailReads,
    'GET /processes': { status: 200, body: { processes: items } },
    [`GET /processes/${cnj}/consultations`]: { status: 200, body: { available: true, consultations: [] } },
    [`GET /processes/${cnj}/defendants`]: { status: 200, body: { defendants: [] } },
  });
  await page.goto('/processes');
  await page.getByRole('button', { name: cnj }).click();
  const detail = page.getByRole('dialog', { name: 'Detalhe do processo' });
  await expect(detail.getByRole('region', { name: 'Cadastro' })).toBeVisible();
  // Segmento, tribunal e comarca vêm do próprio número; depois o cadastro, o setor e a situação.
  await expect(detail.getByRole('region', { name: 'Cadastro' }).locator('dt')).toHaveText(
    ['Segmento', 'Tribunal', 'Comarca de origem', 'Classe', 'Assuntos', 'Sigilo', 'Prioridades', 'Setor ativo', 'Situação']);
  await expect(detail.getByRole('region', { name: 'Cadastro' })).toContainText('0001 - Salvador');
  await shot(page, 'dados-ordem');
  await expect(detail.getByRole('region', { name: 'Cadastro' })).toContainText('Ação penal sintética');
  await expect(detail.getByRole('button', { name: /^Editar / })).toHaveCount(0);
  expect(calls.some((call) => call.key.startsWith('PATCH /processes/'))).toBe(false);
});

test('shows the tasks linked to the process in the detail, only those of its number', async ({ page }) => {
  await mockApi(page, {
    ...both,
    ...detailReads,
    'GET /processes': { status: 200, body: { processes: items } },
    'GET /workspaces/space/tasks': { status: 200, body: { ...list, items: [
      row({ id: 't1', title: 'Preparar mandado', cnj, nextStages: [], document: { type: 'Ofício', number: '48/2026', cancelled: false, own: true } }),
      row({ id: 't2', title: 'Outra tarefa do número parecido', cnj: '0000009-17.2026.8.05.0001', nextStages: [] }),
    ] } },
    [`GET /processes/${cnj}/consultations`]: { status: 200, body: { available: true, consultations: [] } },
    [`GET /processes/${cnj}/defendants`]: { status: 200, body: { defendants: [] } },
    [`GET /processes/${cnj2}/consultations`]: { status: 200, body: { available: true, consultations: [] } },
    [`GET /processes/${cnj2}/defendants`]: { status: 200, body: { defendants: [] } },
  });
  await page.goto('/processes');
  await page.getByRole('button', { name: cnj }).click();
  const detail = page.getByRole('dialog', { name: 'Detalhe do processo' });
  await expect(detail.getByRole('tab', { name: /Tarefas\s*1/ })).toBeVisible();
  await detail.getByRole('tab', { name: /Tarefas/ }).click();
  const linked = detail.getByRole('region', { name: 'Tarefas vinculadas' });
  await expect(linked).toContainText('1 tarefa vinculada');
  await expect(linked).toContainText('Preparar mandado');
  // O número já gerado aparece junto da tarefa (Jorge, 24/12/2026).
  await expect(linked.getByText('Ofício 48/2026', { exact: true })).toBeVisible();
  await expect(linked).not.toContainText('Outra tarefa do número parecido');
  await expect(linked.getByRole('link', { name: 'Abrir em Tarefas' })).toHaveAttribute('href', `/expedicoes/tarefas?q=${encodeURIComponent(cnj)}`);
  await shot(page, 'detalhe-tarefas');

  await page.getByRole('button', { name: cnj2 }).click();
  await expect(detail.getByRole('heading', { name: cnj2 })).toBeVisible();
  await detail.getByRole('tab', { name: /Tarefas/ }).click();
  await expect(detail.getByRole('region', { name: 'Tarefas vinculadas' }))
    .toContainText('Nenhuma tarefa vinculada a este processo.');
});

test('shows the expeditions linked to the process in the detail (REI-857)', async ({ page }) => {
  const expedition = {
    id: 'exp-1', cnj, title: 'Ofício sintético', origin: 'Gabinete', priority: 'medium',
    stage: { code: 'open', name: 'Aberta', category: 'open' },
    tasks: 2, completed: 1, overdue: 0, dueToday: 0, pendingConfirmation: 0, progress: 50,
    nextDueAt: '2026-12-10T15:00:00.000Z', createdAt: '2026-12-01T12:00:00.000Z',
    confidentialityLevel: 0, document: { type: 'Ofício', number: '48/2026', recipient: null, fulfillmentSector: null, plannedSendDate: null },
  };
  await mockApi(page, {
    ...both,
    ...detailReads,
    'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: [...authorization.permissions, 'process.read', 'person.read'] } },
    [`GET /processes/${cnj}/control-records`]: { status: 200, body: { today: '2026-12-26', records: [{ id: 'r1', listId: 'l1', list: 'Monitoramento eletrônico', archived: false, personName: 'Davi Fictício', baseOn: '2026-09-01', nextReviewOn: '2026-11-30', closedOn: null, closeReason: null }] } },
    'GET /processes': { status: 200, body: { processes: items } },
    'GET /workspaces/space/expedition-list': { status: 200, body: {
      items: [
        expedition,
        { ...expedition, id: 'exp-other', cnj: '0000009-17.2026.8.05.0001', title: 'Outra expedição' },
      ],
      total: 2, visibleTotal: 2, page: 1, pageSize: 20,
      quickCounts: { mine: 0, overdue: 0, dueToday: 0, pendingConfirmation: 0 },
    } },
    [`GET /processes/${cnj}/consultations`]: { status: 200, body: { available: true, consultations: [] } },
    [`GET /processes/${cnj}/defendants`]: { status: 200, body: { defendants: [] } },
  });
  await page.goto('/processes');
  await page.getByRole('button', { name: cnj }).click();
  const detail = page.getByRole('dialog', { name: 'Detalhe do processo' });
  await expect(detail.getByRole('tab', { name: /Expedições\s*1/ })).toBeVisible();
  await detail.getByRole('tab', { name: /Expedições/ }).click();
  const linked = detail.getByRole('region', { name: 'Expedições vinculadas' });
  await expect(linked).toContainText('1 expedição vinculada');
  await expect(linked).toContainText('Ofício sintético');
  await expect(linked.getByText('Ofício 48/2026', { exact: true })).toBeVisible();
  await expect(linked).not.toContainText('Outra expedição');
  await expect(linked.getByRole('link', { name: 'Abrir em Expedições' })).toHaveAttribute('href', `/expedicoes/tarefas?visao=expedicoes&q=${encodeURIComponent(cnj)}`);
  const records = detail.getByRole('region', { name: 'Listas de controle do processo' });
  await expect(records).toContainText('revisão vencida em 30/11/2026');
  await expect(records.getByRole('link', { name: 'Monitoramento eletrônico' })).toHaveAttribute('href', '/expedicoes/listas?lista=l1');
});

test('shows open managerial deadlines for the process (REI-862)', async ({ page }) => {
  await mockApi(page, {
    ...both,
    ...detailReads,
    'GET /processes': { status: 200, body: { processes: items } },
    'GET /workspaces/space/tasks': { status: 200, body: { ...list, items: [
      row({
        id: 'due-1', title: 'Intimar a defesa', cnj, dueAt: '2026-12-10T15:00:00.000Z',
        dueStatus: 'overdue', daysUntilDue: -2, nextStages: [],
      }),
      row({
        id: 'due-2', title: 'Sem prazo', cnj, dueAt: null, dueStatus: 'upcoming', daysUntilDue: null, nextStages: [],
      }),
      row({
        id: 'due-other', title: 'Outro processo', cnj: '0000009-17.2026.8.05.0001',
        dueAt: '2026-12-11T15:00:00.000Z', dueStatus: 'today', daysUntilDue: 0, nextStages: [],
      }),
    ] } },
    [`GET /processes/${cnj}/consultations`]: { status: 200, body: { available: true, consultations: [] } },
    [`GET /processes/${cnj}/defendants`]: { status: 200, body: { defendants: [] } },
  });
  await page.goto('/processes');
  await page.getByRole('button', { name: cnj }).click();
  const detail = page.getByRole('dialog', { name: 'Detalhe do processo' });
  // Prazos e Tarefas são uma aba só (31/12/2026): cada tarefa diz quando vence, a mais urgente primeiro.
  await expect(detail.getByRole('tab', { name: /Prazos/ })).toHaveCount(0);
  await detail.getByRole('tab', { name: /Tarefas\s*2/ }).click();
  const deadlines = detail.getByRole('region', { name: 'Tarefas vinculadas' });
  await expect(deadlines.getByRole('listitem').first()).toContainText('Intimar a defesa');
  await expect(deadlines.getByRole('listitem').first()).toContainText('venceu em 10/12/2026, há 2 dias');
  await expect(deadlines.getByRole('listitem').nth(1)).toContainText('sem prazo');
  await expect(deadlines).not.toContainText('Outro processo');
  await expect(deadlines.getByRole('link', { name: 'Abrir em Tarefas' })).toHaveAttribute('href', `/expedicoes/tarefas?q=${encodeURIComponent(cnj)}`);
  await expect(deadlines.getByRole('link', { name: 'Agenda da unidade' })).toHaveAttribute('href', '/sistema/agenda');
});

test('shows process history of secrecy, situation, class and inclusions (REI-858)', async ({ page }) => {
  await mockApi(page, {
    ...both,
    ...detailReads,
    'GET /processes': { status: 200, body: { processes: items } },
    [`GET /processes/${cnj}/consultations`]: { status: 200, body: { available: true, consultations: [] } },
    [`GET /processes/${cnj}/defendants`]: { status: 200, body: { defendants: [] } },
    [`GET /processes/${cnj}/history`]: { status: 200, body: { events: [
      {
        id: 'e1', occurredAt: '2026-12-16T21:00:00.000Z', action: 'process.updated',
        text: 'Ana alterou o cadastro do processo.',
        actor: { subject: 'ana', name: 'Ana' },
        changes: [{ label: 'Grau de sigilo', before: 'Público', after: 'Sigilo médio' }],
      },
      {
        id: 'e2', occurredAt: '2026-12-16T19:00:00.000Z', action: 'process.situation.changed',
        text: 'Ana alterou a situação do processo.',
        actor: { subject: 'ana', name: 'Ana' },
        changes: [{ label: 'Situação', before: '—', after: 'Suspenso' }],
      },
    ] } },
  });
  await page.goto('/processes');
  await page.getByRole('button', { name: cnj }).click();
  const detail = page.getByRole('dialog', { name: 'Detalhe do processo' });
  await expect(detail.getByRole('tab', { name: /Histórico\s*2/ })).toBeVisible();
  await detail.getByRole('tab', { name: /Histórico/ }).click();
  const history = detail.getByRole('region', { name: 'Histórico do processo' });
  await expect(history).toContainText('2 eventos');
  await expect(history).toContainText('Ana alterou o cadastro do processo.');
  await expect(history).toContainText('Grau de sigilo: Público → Sigilo médio');
  await expect(history).toContainText('Ana alterou a situação do processo.');
  // O nome já está na frase, e o campo que estava vazio mostra só o valor novo.
  await expect(history).toContainText('Situação: Suspenso');
  await expect(history).not.toContainText('· Ana');
});

test('opens the process detail from ?cnj= and keeps the URL in sync', async ({ page }) => {
  await mockApi(page, {
    ...both,
    ...detailReads,
    'GET /processes': { status: 200, body: { processes: items } },
    [`GET /processes/${cnj}/consultations`]: { status: 200, body: { available: true, consultations: [] } },
    [`GET /processes/${cnj}/defendants`]: { status: 200, body: { defendants: [] } },
    [`GET /processes/${cnj2}/consultations`]: { status: 200, body: { available: true, consultations: [] } },
    [`GET /processes/${cnj2}/defendants`]: { status: 200, body: { defendants: [] } },
  });
  await page.goto(`/processes?cnj=${encodeURIComponent(cnj)}`);
  const detail = page.getByRole('dialog', { name: 'Detalhe do processo' });
  await expect(detail).toBeVisible();
  await expect(detail.getByRole('heading', { name: cnj })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`cnj=${encodeURIComponent(cnj).replaceAll('.', '\\.')}`));

  await page.getByRole('button', { name: cnj2 }).click();
  await expect(detail.getByRole('heading', { name: cnj2 })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`cnj=${encodeURIComponent(cnj2).replaceAll('.', '\\.')}`));

  await detail.getByRole('button', { name: 'Fechar' }).click();
  await expect(detail).toHaveCount(0);
  // O texto do campo fica no endereço (REI-924); o processo e a página 1, não.
  await expect(page).toHaveURL((url) => url.pathname.replace(/\/$/, '') === '/processos/acervo' && url.search === `?q=${cnj}`);
});

test('keeps the open panel situation after saving while the list reloads', async ({ page }) => {
  let situationSaved = false;
  const calls = await mockApi(page, {
    ...both,
    ...detailReads,
    'GET /processes': () => ({
      status: 200,
      body: {
        processes: items.map((item) => (item.cnj === cnj2
          ? {
            ...item,
            situation: situationSaved
              ? { text: 'Em andamento', movement: null, date: null, origin: 'manual' as const }
              : null,
          }
          : item)),
      },
    }),
    [`GET /processes/${cnj2}/consultations`]: { status: 200, body: { available: true, consultations: [] } },
    [`GET /processes/${cnj2}/defendants`]: { status: 200, body: { defendants: [] } },
    [`PUT /processes/${cnj2}/situation`]: () => {
      situationSaved = true;
      return { status: 204 };
    },
  });
  await page.goto(`/processes?cnj=${encodeURIComponent(cnj2)}`);
  const detail = page.getByRole('dialog', { name: 'Detalhe do processo' });
  await expect(detail.getByRole('heading', { name: cnj2 })).toBeVisible();
  await detail.getByRole('button', { name: 'Editar situação' }).click();
  await detail.getByLabel('Situação da unidade').selectOption('Em andamento');
  await detail.getByRole('form', { name: 'Alterar situação' }).getByRole('button', { name: 'Salvar' }).click();
  await expect.poll(() => calls.find((call) => call.key === `PUT /processes/${cnj2}/situation`)?.body)
    .toEqual({ text: 'Em andamento', origin: 'manual' });
  await expect(detail.getByRole('region', { name: 'Cadastro' })).toContainText('Em andamento');
  await expect(detail.getByRole('form', { name: 'Alterar situação' })).toHaveCount(0);
  await expect(detail).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`cnj=${encodeURIComponent(cnj2).replaceAll('.', '\\.')}`));
});

test('shows the sector of each process, filters by sector and moves it from the row menu', async ({ page }) => {
  const sector = (id: string, name: string, origin: 'manual' | 'datajud' | null, act: string | null) => ({ id, name, since: origin ? new Date(Date.now() - 3 * 86_400_000).toISOString() : null, origin, act });
  const withSectors = [
    { ...items[0]!, sector: sector('s-gab', 'Gabinete', 'manual', null) },
    { ...items[1]!, sector: sector('s-car', 'Cartório', 'datajud', 'Sentença') },
  ];
  let moved: unknown = null;
  await mockApi(page, {
    ...both,
    'GET /processes': { status: 200, body: { processes: withSectors } },
    'GET /process-sectors': { status: 200, body: { sectors: [{ id: 's-gab', name: 'Gabinete' }, { id: 's-car', name: 'Cartório' }] } },
  });
  await page.route('**/processes/*/sector', async (route) => { moved = route.request().postDataJSON(); await route.fulfill({ status: 200, contentType: 'application/json', body: '{}' }); });
  await page.goto('/processes');
  const table = page.getByRole('table');
  await expect(table.getByRole('columnheader', { name: 'Setor' })).toBeVisible();
  await expect(table.getByRole('row').nth(1)).toContainText('Gabinete');
  await expect(table.getByRole('row').nth(1)).toContainText('há 3 dias · movido manualmente');
  await expect(table.getByRole('row').nth(2)).toContainText('Sentença · DataJud');
  await page.getByRole('combobox', { name: 'Filtrar por setor' }).selectOption('s-car');
  await expect(page).toHaveURL(/setor=s-car/);
  await page.getByRole('button', { name: 'Limpar filtros' }).click();
  await expect(page).not.toHaveURL(/setor=/);
  await table.getByRole('button', { name: `Ações do processo ${cnj}` }).click();
  await page.getByRole('button', { name: 'Mover para Cartório' }).click();
  await expect.poll(() => moved).toEqual({ sectorId: 's-car' });
});

test('filters the Acervo by class, sector and priority on the server and clears them (REI-736)', async ({ page }) => {
  const calls = await mockApi(page, {
    ...both,
    'GET /processes': { status: 200, body: { processes: items } },
    'GET /processes/summary': { status: 200, body: summary },
    'GET /process-sectors': { status: 200, body: { sectors: [{ id: 's-gab', name: 'Gabinete' }, { id: 's-car', name: 'Cartório' }] } },
  });
  await page.goto('/processos/acervo');
  await expect(page.getByRole('table').getByRole('button', { name: cnj, exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Limpar filtros' })).toHaveCount(0);
  await page.getByRole('combobox', { name: 'Filtrar por classe' }).selectOption('Ação penal sintética');
  await expect(page).toHaveURL(/classe=/);
  await page.getByRole('combobox', { name: 'Filtrar por prioridade' }).selectOption('detained_defendant');
  await expect.poll(() => calls.some((call) => call.key === 'GET /processes' && call.query.includes('class=') && call.query.includes('priority=detained_defendant'))).toBe(true);
  await expect(page).toHaveURL(/classe=.*prioridade=detained_defendant/);
  await page.getByRole('button', { name: 'Limpar filtros' }).click();
  await expect(page).toHaveURL(/\/processos\/acervo\/?$/);
  await expect(page.getByRole('combobox', { name: 'Filtrar por classe' })).toHaveValue('');
});

test('filters the Acervo by sector origin and shows the optional Display column (REI-860)', async ({ page }) => {
  const sector = (id: string, name: string, origin: 'manual' | 'datajud' | null, act: string | null) => ({
    id, name, since: origin ? '2026-12-13T12:00:00.000Z' : null, origin, act,
  });
  const withSectors = [
    { ...items[0]!, sector: sector('s-gab', 'Gabinete', 'manual', null) },
    { ...items[1]!, sector: sector('s-car', 'Cartório', 'datajud', 'Sentença') },
  ];
  const calls = await mockApi(page, {
    ...both,
    'GET /processes': { status: 200, body: { processes: withSectors } },
    'GET /processes/summary': { status: 200, body: summary },
    'GET /process-sectors': { status: 200, body: { sectors: [{ id: 's-gab', name: 'Gabinete' }, { id: 's-car', name: 'Cartório' }] } },
  });
  await page.goto('/processos/acervo');
  const table = page.getByRole('table');
  await expect(table.getByRole('button', { name: cnj, exact: true })).toBeVisible();
  await expect(table.getByRole('columnheader', { name: 'Origem do setor' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Exibir' }).click();
  await page.getByRole('group', { name: 'Colunas exibidas' }).getByLabel('Origem do setor').check();
  await expect(table.getByRole('columnheader', { name: 'Origem do setor' })).toBeVisible();
  await expect(table.getByRole('row').nth(1)).toContainText('Manual');
  await expect(table.getByRole('row').nth(2)).toContainText('DataJud');
  await page.getByRole('combobox', { name: 'Filtrar por origem do setor' }).selectOption('datajud');
  await expect(page).toHaveURL(/origemSetor=datajud/);
  await expect.poll(() => calls.some((call) => call.key === 'GET /processes' && call.query.includes('sectorOrigin=datajud'))).toBe(true);
  await page.getByRole('button', { name: 'Limpar filtros' }).click();
  await expect(page).not.toHaveURL(/origemSetor=/);
  await expect(page.getByRole('combobox', { name: 'Filtrar por origem do setor' })).toHaveValue('');
});

// Desde a REI-843 o processo tem página própria: o endereço antigo leva a ela, e a capa volta ao card do Acervo.
test('the old process page address opens the process page, which links back to the Acervo card', async ({ page }) => {
  await mockApi(page, {
    ...both, ...detailReads,
    'GET /processes': { status: 200, body: { processes: items } },
    [`GET /processes/${cnj}/consultations`]: { status: 200, body: { available: true, consultations: [] } },
  });
  await page.goto(`/processos/acervo/${cnj}`);
  await expect(page).toHaveURL(new RegExp(`/processos/${encodeURIComponent(cnj).replaceAll('.', '\\.')}$`));
  await expect(page.getByRole('heading', { level: 1, name: cnj })).toBeVisible();
  await expect(page.locator('.process-page__crumb').getByRole('link', { name: 'Acervo', exact: true })).toHaveAttribute('href', `/processos/acervo?cnj=${encodeURIComponent(cnj)}`);
});

// A página própria usa a mesma ficha do card: as abas e os lápis não podem voltar ao desenho padrão do navegador.
test('the process page draws the same tabs and pencils as the card', async ({ page }) => {
  await mockApi(page, {
    ...both, ...detailReads,
    'GET /processes': { status: 200, body: { processes: items } },
    [`GET /processes/${cnj}/consultations`]: { status: 200, body: { available: true, consultations: [] } },
  });
  const looks = async () => page.getByRole('tab', { name: /^Dados/ }).evaluate((tab) => {
    const style = getComputedStyle(tab);
    return [style.height, style.borderBottomWidth, style.borderTopWidth, style.backgroundColor, style.color];
  });
  await page.goto('/processos/acervo');
  await page.getByRole('button', { name: cnj, exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Detalhe do processo' })).toBeVisible();
  const card = await looks();
  await page.goto(`/processos/${cnj}`);
  await expect(page.getByRole('heading', { level: 1, name: cnj })).toBeVisible();
  expect(await looks()).toEqual(card);
  expect(card.slice(0, 3)).toEqual(['40px', '2px', '0px']);
});

// Celular: nada da ficha pode passar da largura do card. Tablet: a tabela rola por dentro, sem alargar a página.
test('the process card fits the phone and the Acervo fits the tablet', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockApi(page, {
    ...both, ...detailReads,
    'GET /processes': { status: 200, body: { processes: items } },
    [`GET /processes/${cnj}/consultations`]: { status: 200, body: { available: true, consultations: [] } },
  });
  await page.goto('/processos/acervo');
  await page.getByRole('button', { name: cnj, exact: true }).click();
  const detail = page.getByRole('dialog', { name: 'Detalhe do processo' });
  for (const name of [/^Dados/, /^Pessoas/]) {
    await detail.getByRole('tab', { name }).click();
    await expect.poll(() => detail.locator('.pd-scroll').evaluate((box) => box.scrollWidth - box.clientWidth)).toBe(0);
    expect(await detail.evaluate((card) => card.scrollLeft)).toBe(0);
  }
  await page.setViewportSize({ width: 820, height: 1000 });
  await page.goto('/processos/acervo');
  await expect(page.getByRole('button', { name: cnj, exact: true })).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});

test('the non-modal process card and its modal keep separate keyboard behavior (REI-824)', async ({ page }) => {
  await mockApi(page, {
    ...both,
    ...detailReads,
    'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: [...authorization.permissions, 'process.read', 'process.create', 'person.read', 'person.manage'] } },
    'GET /processes': { status: 200, body: { processes: items } },
    [`GET /processes/${cnj}/consultations`]: { status: 200, body: { available: false, consultations: [] } },
    [`GET /processes/${cnj}/people`]: { status: 200, body: { people: [], formerDefendants: [], defendantsEnabled: false } },
    'GET /people': { status: 200, body: { people: [], nextCursor: null } },
  });
  await page.goto('/processes');
  const row = page.getByRole('button', { name: cnj, exact: true });
  const anotherRow = page.getByRole('button', { name: cnj2, exact: true });
  const detail = page.getByRole('dialog', { name: 'Detalhe do processo' });
  await row.focus();
  await row.press('Enter');
  await expect(detail).toBeVisible();
  await expect(detail).not.toHaveAttribute('aria-modal', 'true');
  await expect(detail).toHaveAccessibleDescription(cnj);
  await expect(row).toHaveAttribute('aria-expanded', 'true');
  await expect.poll(() => detail.evaluate((element) => element.contains(document.activeElement))).toBe(true);
  // O Fechar fica no alto: a saída pelo teclado é depois do último campo da ficha.
  await expect(detail.getByRole('button', { name: 'Fechar', exact: true })).toBeVisible();
  // A ficha ainda pode estar recebendo blocos: o último campo é procurado de novo até o Tab sair dela.
  await expect(async () => {
    await detail.locator('a[href], button, input, select').filter({ visible: true }).last().focus();
    await page.keyboard.press('Tab');
    expect(await detail.evaluate((element) => element.contains(document.activeElement))).toBe(false);
  }).toPass({ timeout: 10_000 });
  await anotherRow.focus();
  await anotherRow.press('Enter');
  await expect(detail).toHaveAccessibleDescription(cnj2);
  await expect(anotherRow).toHaveAttribute('aria-expanded', 'true');
  await expect(row).toHaveAttribute('aria-expanded', 'false');
  await page.keyboard.press('Escape');
  await expect(detail).toBeHidden();
  await expect(anotherRow).toBeFocused();

  // Com a janela de vincular pessoa sobre o card, Escape fecha só a de cima e o foco volta ao botão que a abriu.
  await row.click();
  await detail.getByRole('tab', { name: /Pessoas/ }).click();
  const link = detail.getByRole('region', { name: 'Pessoas do processo' }).getByRole('button', { name: 'Vincular pessoa' });
  await expectModalKeyboard(page, { open: () => link.click(), dialog: detail.getByRole('dialog', { name: 'Vincular pessoa' }), returnTo: link });
  await expect(detail).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(detail).toBeHidden();
  await expect(row).toBeFocused();
});

test('shows on the phone the name above and role, custody and document on the line below, with the tag at the standard size', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const base = { nature: 'natural', createdAt: '2026-12-03T12:00:00.000Z' };
  await mockApi(page, {
    ...both,
    ...detailReads,
    'GET /processes': { status: 200, body: { processes: items } },
    [`GET /processes/${cnj}/consultations`]: { status: 200, body: { available: true, consultations: [] } },
    [`GET /processes/${cnj}/people`]: { status: 200, body: { formerDefendants: [], defendantsEnabled: true, people: [
      { ...base, personId: 'a', fullName: 'Fulano Fictício', role: 'defendant', hasTaxId: false, provisionalId: 'Texto antigo', detained: true, custodySituation: 'detained' },
      { ...base, personId: 'b', fullName: 'Beltrano Fictício de Sobrenome Bastante Comprido', role: 'defendant', hasTaxId: true, provisionalId: null, detained: true, custodySituation: 'released' },
      { ...base, personId: 'c', fullName: 'Vítima Sintética', role: 'victim', hasTaxId: false, provisionalId: 'Sem documento', detained: false, custodySituation: null },
    ] } },
  });
  await page.goto('/processes');
  await page.getByRole('button', { name: cnj }).click();
  await page.getByRole('dialog', { name: 'Detalhe do processo' }).getByRole('tab', { name: /Pessoas/ }).click();
  const row = page.getByRole('region', { name: 'Pessoas do processo' }).getByRole('row').filter({ hasText: 'Fulano' });
  await expect(row).toContainText('Sem documento');
  await expect(row).not.toContainText('Texto antigo');
  const box = async (text: string) => (await row.getByText(text, { exact: true }).boundingBox())!;
  const [name, role, tag, document] = [await box('Fulano Fictício'), await box('Réu'), await box('Preso'), await box('Sem documento')];
  const middle = (item: { y: number; height: number }) => item.y + item.height / 2;
  expect(role.y).toBeGreaterThanOrEqual(name.y + name.height);
  expect(Math.abs(middle(role) - middle(tag))).toBeLessThan(2);
  expect(Math.abs(middle(document) - middle(tag))).toBeLessThan(2);
  expect(Math.round(tag.height)).toBe(24);
  await shot(page, 'pessoas-processo-celular');
  await page.setViewportSize({ width: 1280, height: 800 });
  // No painel do computador, a etiqueta longa quebra em vez de empurrar a tabela para fora.
  expect(await page.locator('.pd-people').evaluate((node) => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(0);
  await shot(page, 'pessoas-processo-pc');
});

// Nome do papel pela classe (29/12/2026): na medida protetiva, requerido e requerente; ao mudar a classe, o nome muda.
test('the class names the parties, and a new class renames them without touching the link', async ({ page }) => {
  let defendant = 'Requerido';
  const person = (personId: string, fullName: string, role: string) => ({ personId, fullName, nature: 'natural', role, hasTaxId: true, provisionalId: null, createdAt: '2026-12-09T12:00:00.000Z', detained: false, custodySituation: role === 'defendant' ? 'released' : null });
  await mockApi(page, {
    ...both, ...detailReads,
    'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: [...authorization.permissions, 'process.read', 'process.create', 'person.read'] } },
    'GET /processes': { status: 200, body: { processes: items } },
    'GET /cnj-tables/class/283': { status: 200, body: { code: 283, name: 'Ação penal fictícia' } },
    [`GET /processes/${cnj}/consultations`]: { status: 200, body: { available: true, consultations: [] } },
    [`GET /processes/${cnj}/people`]: () => ({ status: 200, body: { formerDefendants: [], defendantsEnabled: true, roleLabels: { defendant, victim: defendant === 'Réu' ? 'Vítima' : 'Requerente', prosecutor: 'Promotor de justiça' },
      people: [person('pe1', 'Fulano Fictício', 'defendant'), person('pe2', 'Beltrana Fictícia', 'victim')] } }),
    [`PATCH /processes/${cnj}`]: () => { defendant = 'Réu'; return { status: 200, body: { id: 'p1', cnj, className: 'Ação penal fictícia', classCode: 283, confidentialityLevel: 0, legalPriorities: [], subjects: [], subjectCodes: [] } }; },
  });
  await page.goto('/processes');
  await page.getByRole('button', { name: cnj }).click();
  const detail = page.getByRole('dialog', { name: 'Detalhe do processo' });
  await detail.getByRole('tab', { name: /Pessoas/ }).click();
  const people = detail.getByRole('region', { name: 'Pessoas do processo' });
  await expect(people.getByRole('row', { name: /Fulano/ })).toContainText('Requerido');
  await expect(people.getByRole('row', { name: /Beltrana/ })).toContainText('Requerente');
  await people.getByRole('button', { name: 'Vincular pessoa' }).click();
  await expect(people.getByLabel('Papel no processo').getByRole('option', { name: 'Requerido' })).toHaveCount(1);
  await page.keyboard.press('Escape');
  await detail.getByRole('tab', { name: 'Dados' }).click();
  await detail.getByRole('button', { name: 'Editar classe' }).click();
  await detail.getByLabel('Número da classe na tabela do CNJ').fill('283');
  await detail.getByRole('button', { name: 'Usar número' }).click();
  await detail.getByRole('button', { name: 'Salvar' }).click();
  await detail.getByRole('tab', { name: /Pessoas/ }).click();
  await expect(people.getByRole('row', { name: /Fulano/ })).toContainText('Réu');
  await expect(people.getByRole('row', { name: /Beltrana/ })).toContainText('Vítima');
});

// Indiciamento (29/12/2026): no inquérito a pessoa é investigada até a unidade registrar o ato do delegado.
test('in a police inquiry the person is Investigado until the indictment is recorded, and it can be withdrawn', async ({ page }) => {
  let indictedOn: string | null = null;
  const person = (personId: string, fullName: string, role: string) => ({ personId, fullName, nature: 'natural', role, hasTaxId: true, provisionalId: null, createdAt: '2026-12-09T12:00:00.000Z', detained: false,
    custodySituation: role === 'defendant' ? 'released' : null, indictedOn: role === 'defendant' ? indictedOn : null });
  const calls = await mockApi(page, {
    ...both, ...detailReads,
    'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: [...authorization.permissions, 'process.read', 'process.create', 'person.read'] } },
    'GET /processes': { status: 200, body: { processes: items } },
    [`GET /processes/${cnj}/consultations`]: { status: 200, body: { available: true, consultations: [] } },
    [`GET /processes/${cnj}/people`]: () => ({ status: 200, body: { formerDefendants: [], defendantsEnabled: true, roleLabels: { defendant: 'Investigado', victim: 'Vítima', indicted: 'Indiciado' },
      people: [person('pe1', 'Fulano Fictício', 'defendant'), person('pe2', 'Beltrana Fictícia', 'victim')] } }),
    [`PUT /processes/${cnj}/people/pe1/indictment`]: () => { indictedOn = indictedOn ? null : '2026-12-10'; return { status: 200, body: person('pe1', 'Fulano Fictício', 'defendant') }; },
  });
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/processes');
  await page.getByRole('button', { name: cnj }).click();
  const detail = page.getByRole('dialog', { name: 'Detalhe do processo' });
  await detail.getByRole('tab', { name: /Pessoas/ }).click();
  const people = detail.getByRole('region', { name: 'Pessoas do processo' });
  const row = people.getByRole('row', { name: /Fulano/ });
  await expect(row).toContainText('Investigado');
  await people.getByRole('button', { name: 'Ações de Beltrana Fictícia' }).click();
  await expect(page.getByRole('menuitem', { name: /indiciamento/ })).toHaveCount(0);
  await people.getByRole('button', { name: 'Ações de Beltrana Fictícia' }).click();
  await people.getByRole('button', { name: 'Ações de Fulano Fictício' }).click();
  await page.getByRole('menuitem', { name: 'Registrar indiciamento' }).click();
  const dialog = page.getByRole('dialog', { name: 'Registrar indiciamento' });
  await dialog.getByLabel('Data do indiciamento').fill('2026-12-10');
  if (process.env.SHOTS) { await page.waitForTimeout(400); await page.screenshot({ path: `${process.env.SHOTS}/indiciamento.png` }); }
  await dialog.getByRole('button', { name: 'Salvar' }).click();
  await expect(row).toContainText('Indiciado');
  expect(calls.find((call) => call.key.startsWith('PUT'))?.body).toEqual({ indictedOn: '2026-12-10' });
  await people.getByRole('button', { name: 'Ações de Fulano Fictício' }).click();
  await page.getByRole('menuitem', { name: 'Alterar indiciamento' }).click();
  await page.getByRole('dialog', { name: 'Alterar indiciamento' }).getByRole('button', { name: 'Retirar indiciamento' }).click();
  await expect(row).toContainText('Investigado');
  expect(calls.filter((call) => call.key.startsWith('PUT')).at(-1)?.body).toEqual({ indictedOn: null });
});

// Prioridades pela classe no cadastro novo (29/12/2026): em unidade com mais de uma competência, a classe diz qual será a do processo.
test('offers only the priorities of the competence that the class suggests, and never sends one that left the list', async ({ page }) => {
  const competence = (code: string) => ({ code, label: code, stage: 'available', status: 'active', since: null });
  const calls = await mockApi(page, {
    ...both,
    'GET /processes': { status: 200, body: { processes: [] } },
    'GET /unit/competences': { status: 200, body: { canManage: false, prescription: 'offered', competences: [competence('criminal'), competence('juizado_criminal')] } },
    'GET /processes/preview': { status: 200, body: { available: true, found: false, source: null, class: null, subjects: [] } },
    'GET /cnj-tables/class/278': { status: 200, body: { kind: 'class', code: 278, name: 'Termo circunstanciado', active: true, competence: 'juizado_criminal' } },
    'POST /processes': { status: 201, body: { process: { cnj, confidentialityLevel: 0 }, reused: false } },
    [`POST /processes/${cnj}/consultations`]: { status: 202 },
  });
  await page.goto('/processes/new');
  await page.getByLabel('Número CNJ').fill(cnj);
  const form = page.getByRole('form', { name: 'Cadastrar processo' });
  await form.getByLabel('Violência doméstica').check();
  await form.getByLabel('Idoso').check();
  await form.getByLabel('Número da classe na tabela do CNJ').fill('278');
  await form.getByRole('button', { name: 'Usar número' }).click();
  await expect(form.getByLabel('Violência doméstica')).toHaveCount(0);
  await expect(form.getByLabel('Idoso')).toBeChecked();
  await page.getByRole('button', { name: 'Salvar' }).click();
  await expect.poll(() => calls.find((call) => call.key === 'POST /processes')?.body).toEqual({ cnj, confidentialityLevel: 0, classCode: 278, legalPriorities: ['elderly'] });
});
