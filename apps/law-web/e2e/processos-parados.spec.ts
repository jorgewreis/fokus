import { expect, test, type Page } from '@playwright/test';
import { installRgb, worstContrast } from './contrast';
import { authorization, mockApi, signedIn, type Replies } from './support';

// Processos parados (28/12/2026): etiqueta, filtro, painel, registro do ato e prazos da unidade.
const idle = (more: object) => ({ state: 'counted', days: 20, since: '2026-12-08', act: 'Mero expediente', basis: 'datajud', level: null, mark: null, pause: null, movementOn: null, movementDays: null, ...more });
const item = (n: number, idleOf: object) => ({
  id: `p${n}`, cnj: `000000${n}-00.2026.8.05.0001`, className: 'Ação Penal - Procedimento Ordinário', confidentialityLevel: 0, lastConsultedAt: null, lastConsultedSource: null,
  hasNews: false, situationEditable: true, situation: { text: 'Em andamento', movement: null, date: null, origin: 'manual' }, subjects: ['Assunto sintético'],
  createdAt: '2026-12-01T12:00:00.000Z', sector: { id: 's1', name: 'Cartório', since: null, origin: null, act: null }, idle: idle(idleOf),
});
const items = [
  item(1, { days: 72, since: '2026-10-17', level: 'attention', mark: 60, next: 100 }), item(2, { days: 94, since: '2026-09-25', level: 'near', mark: 100, next: 100 }),
  item(3, { days: 108, since: '2026-09-11', level: 'over', mark: 100, next: 120, movementOn: '2026-12-25', movementDays: 3,
    expedition: { title: 'Carta precatória', since: '2026-11-12', days: 46, overdue: true, others: 1 } }), item(4, { expedition: null,  days: 131, since: '2026-08-19', level: 'official', mark: 120, basis: 'first_movement', act: null }),
  item(5, {}), item(6, { state: 'paused', pause: 'suspended' }), item(7, { state: 'unknown', days: null, since: null, act: null, basis: null }),
];
const last = items[6]!.cnj;
const limits = { idle_attention: 60, idle_near: 90, idle_over: 100, idle_official: 120, prescription_last: 90, prescription_high: 180, prescription_medium: 365 };
const replies = (canManage = true): Replies => ({
  ...signedIn,
  'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: [...authorization.permissions, 'process.read', 'process.create', ...(canManage ? ['process.alerts.manage'] : [])] } },
  'GET /processes': (url) => {
    const found = url.searchParams.get('idle') === 'over' ? items.slice(2, 4) : items;
    return { status: 200, body: { processes: found, total: found.length, page: 1, pageSize: 50 } };
  },
  'GET /process-sectors': { status: 200, body: { sectors: [{ id: 's1', name: 'Cartório' }] } },
  'GET /unit/alert-limits': { status: 200, body: { limits, canManage } },
  'GET /processes/summary': { status: 200, body: { total: 7, withNews: 0, noSituation: 0, restricted: 0, recent: 0, situations: [{ label: 'Em andamento', value: 7 }], classes: [{ label: 'Ação Penal', value: 7 }],
    idle: { attention: 4, near: 1, over: 2, official: 1, paused: 1, unknown: 1 }, idlePauses: { suspended: 1, appeal: 0, archived: 0 }, generatedAt: '2026-12-10T12:00:00.000Z' } },
  'GET /processes/consultation-health': { status: 200, body: { available: true, pending: 0, running: 0, failed: 0, oldestPendingAt: null } },
  'GET /unit/summary': { status: 200, body: { synced: false, syncedAt: null, portalUrl: null } },
  'GET /unit/policies': { status: 200, body: { policies: [], canManage: false } },
});
async function open(page: Page, path: string, width = 1280, answers: Replies = replies()) {
  await page.setViewportSize({ width, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const calls = await mockApi(page, answers);
  await page.goto(path);
  return calls;
}
const tag = (page: Page, text: string) => page.locator('.double-tag', { hasText: text });

test('a lista mostra a etiqueta de cada faixa, com o que falta só perto do próximo limite, e diz quando não há informação', async ({ page }) => {
  await open(page, '/processos/acervo');
  await expect(tag(page, 'Parado há 72 dias')).toHaveText('Parado há 72 dias');
  await expect(tag(page, 'Parado há 94 dias')).toHaveText('Parado há 94 dias faltam 6 para 100');
  await expect(tag(page, 'Parado há 108 dias')).toHaveText('Parado há 108 dias');
  await expect(tag(page, 'Parado há 131 dias')).toHaveText('Parado há 131 dias');
  await expect(page.locator('.double-tag')).toHaveCount(4);
  await expect(page.getByText('Há 20 dias')).toBeVisible();
  await expect(page.getByText('Pausado: suspenso')).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Sem informação' })).toBeVisible();
});

test('o filtro usa os prazos da unidade e fica no endereço', async ({ page }) => {
  await open(page, '/processos/acervo');
  await page.getByRole('combobox', { name: 'Filtrar por tempo sem ato do juiz' }).selectOption({ label: 'Mais de 100 dias' });
  await expect(page).toHaveURL(/parado=over/);
  await expect(page.locator('.processes-table tbody tr')).toHaveCount(2);
});

for (const width of [360, 768]) {
  test(`a etiqueta cabe em ${width} px, sem rolagem lateral da página`, async ({ page }) => {
    await open(page, '/processos/acervo', width);
    await expect(tag(page, 'Parado há 131 dias')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  });
}

test('no celular, o cartão só diz a situação que foge do comum, e o menu fica na linha do número', async ({ page }) => {
  await open(page, '/processos/acervo', 390, { ...replies(),
    'GET /processes': { status: 200, body: { processes: [items[0], { ...items[2]!, situation: { text: 'Suspenso', movement: null, date: null, origin: 'manual' } }], total: 2, page: 1, pageSize: 50 } },
    'GET /process-sectors': { status: 200, body: { sectors: [{ id: 's1', name: 'Cartório' }, { id: 's2', name: 'Gabinete' }] } } });
  const cards = page.locator('.processes-table tbody tr');
  await expect(cards.nth(0).getByText('Em andamento')).toBeHidden();
  await expect(cards.nth(1).getByText('Suspenso')).toBeVisible();
  const [number, menu, sector, idleTag] = await Promise.all([cards.nth(0).locator('.processes-row'), cards.nth(0).getByRole('button', { name: /^Ações do processo/ }),
    cards.nth(0).getByText('Cartório'), cards.nth(0).locator('.double-tag')].map((part) => part.boundingBox()));
  const middle = (box: typeof number) => box!.y + box!.height / 2;
  expect(Math.abs(middle(number) - middle(menu))).toBeLessThanOrEqual(6);
  expect(number!.x + number!.width).toBeLessThanOrEqual(menu!.x);
  expect(Math.abs(middle(sector) - middle(idleTag))).toBeLessThanOrEqual(2);
  await page.locator('.processes-table').screenshot({ path: '/tmp/cards-final.png' });
});

test('a lista diz só quando há expedição em espera, e o filtro mostra os esquecidos', async ({ page }) => {
  const reader = { ...replies(), 'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: [...authorization.permissions, 'process.read', 'work.read'] } } };
  const calls = await open(page, '/processos/acervo', 390, reader);
  await expect(page.locator('.processes-waiting')).toHaveText(['Expedição em espera há 46 dias']);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.locator('.processes-table').screenshot({ path: test.info().outputPath('parado-celular.png') });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.getByRole('combobox', { name: 'Filtrar por tempo sem ato do juiz' }).selectOption({ label: 'Sem expedição em espera' });
  await expect(page).toHaveURL(/parado=forgotten/);
  await expect.poll(() => calls.some((call) => call.query.includes('idle=forgotten'))).toBe(true);
});

test('o painel separa os parados com expedição em espera dos esquecidos', async ({ page }) => {
  const answers = replies(); const summary = answers['GET /processes/summary'] as { status: number; body: object };
  await open(page, '/processos', 1280, { ...answers, 'GET /processes/summary': { status: 200, body: { ...summary.body, idleExpeditions: 1 } } });
  const card = page.getByRole('region', { name: 'Processos parados' });
  await expect(card).toContainText('Dos 4 acima do primeiro alerta, 1 com expedição em espera e 3 sem nenhuma.');
  await expect(card.getByRole('link', { name: '3 sem nenhuma' })).toHaveAttribute('href', '/processos/acervo?parado=forgotten');
});

test('o painel conta por faixa e abre a mesma lista no Acervo', async ({ page }) => {
  await open(page, '/processos');
  const card = page.getByRole('region', { name: 'Processos parados' });
  await expect(card.getByRole('link', { name: 'Mais de 60 dias: 4. Abrir no acervo' })).toHaveAttribute('href', '/processos/acervo?parado=attention');
  await expect(card).toContainText('1 processo sem informação');
  await expect(card.getByRole('link', { name: 'Ajustar os prazos' })).toBeVisible();
  await expect(card).toContainText('1 pausado (suspensos: 1; em grau de recurso: 0; arquivados: 0)');
  const report = card.getByRole('link', { name: 'Relatório em PDF' });
  await expect(report).toHaveAttribute('href', /\/processes\/idle-report$/); await expect(report).toHaveAttribute('target', '_blank');
});

test('a ficha do processo parado mostra o último andamento e abre a expedição já com o número', async ({ page }) => {
  const third = items[2]!.cnj;
  await open(page, `/processos/acervo?cnj=${third}`, 1280, { ...replies(),
    'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: [...authorization.permissions, 'process.read', 'process.create', 'work.read', 'work.create'] } },
    [`GET /processes/${third}`]: { status: 200, body: { id: 'p3', cnj: third, className: null, confidentialityLevel: 0, legalPriorities: [], lockedLegalPriorities: [], subjects: [], subjectCodes: [] } } });
  const sheet = page.getByRole('region', { name: 'Cadastro' });
  await expect(sheet).toContainText('Último andamento em 25/12/2026, há 3 dias.');
  await expect(sheet).toContainText('Expedição em espera: Carta precatória, aberta em 12/11/2026, com prazo vencido, e mais 1.');
  await expect(sheet.getByRole('link', { name: 'Ver as expedições do processo' })).toHaveAttribute('href', `/expedicoes/tarefas?espaco=todos&visao=expedicoes&q=${third}`);
  await expect(sheet.getByRole('link', { name: 'Abrir expedição para este processo' })).toHaveCount(0);
  const fourth = items[3]!.cnj;
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await open(page, `/processos/acervo?cnj=${fourth}`, 1280, { ...replies(),
    'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: [...authorization.permissions, 'process.read', 'process.create', 'work.read', 'work.create'] } },
    [`GET /processes/${fourth}`]: { status: 200, body: { id: 'p4', cnj: fourth, className: null, confidentialityLevel: 0, legalPriorities: [], lockedLegalPriorities: [], subjects: [], subjectCodes: [] } } });
  await expect(sheet).toContainText('Nenhuma expedição em espera neste processo.');
  await expect(sheet.getByRole('link', { name: 'Abrir expedição para este processo' })).toHaveAttribute('href', `/expedicoes/tarefas?nova=expedicao&processo=${fourth}`);
});

test('a ficha explica a contagem e registra o ato que o DataJud não informou', async ({ page }) => {
  const calls = await open(page, `/processos/acervo?cnj=${last}`, 1280, {
    ...replies(),
    [`GET /processes/${last}`]: { status: 200, body: { id: 'p7', cnj: last, className: null, confidentialityLevel: 5, legalPriorities: [], lockedLegalPriorities: [], subjects: [], subjectCodes: [] } },
    [`PUT /processes/${last}/judicial-act`]: { status: 204 },
  });
  const sheet = page.getByRole('region', { name: 'Cadastro' });
  await expect(sheet).toContainText('Não há andamento do DataJud nem ato registrado pela unidade');
  await sheet.getByRole('button', { name: 'Registrar o último ato do juiz' }).click();
  await sheet.getByLabel('Tipo do ato').selectOption('decision');
  await sheet.getByLabel('Data do ato').fill('2026-12-01');
  await sheet.getByRole('button', { name: 'Salvar' }).click();
  await expect.poll(() => calls.find((call) => call.key.startsWith('PUT'))?.body).toEqual({ act: { on: '2026-12-01', kind: 'decision' } });
});

test('a chefia muda os prazos; fora de ordem, a tela explica e não envia', async ({ page }) => {
  const calls = await open(page, '/sistema/unidade', 1280, { ...replies(), 'PUT /unit/alert-limits': (_url, body) => ({ status: 200, body: { ...(body as object), canManage: true } }) });
  const form = page.getByRole('form', { name: 'Prazos dos alertas de processos' });
  await form.getByLabel('Primeiro alerta (dias)').fill('95');
  await form.getByRole('button', { name: 'Salvar prazos' }).click();
  await expect(form.getByRole('alert')).toContainText('Os prazos precisam crescer');
  expect(calls.some((call) => call.key.startsWith('PUT'))).toBe(false);
  await form.getByLabel('Primeiro alerta (dias)').fill('45');
  await form.getByRole('button', { name: 'Salvar prazos' }).click();
  await expect(page.getByText('Prazos dos alertas salvos.')).toBeVisible();
  expect(calls.find((call) => call.key.startsWith('PUT'))?.body).toEqual({ limits: { ...limits, idle_attention: 45 } });
});

test('quem não é chefia nem magistrada vê os prazos sem poder mudá-los', async ({ page }) => {
  await open(page, '/sistema/unidade', 1280, replies(false));
  await expect(page.getByLabel('Primeiro alerta (dias)')).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Salvar prazos' })).toHaveCount(0);
});

for (const theme of ['light', 'dark'] as const) {
  test(`contraste das etiquetas no tema ${theme}`, async ({ page }) => {
    await installRgb(page);
    await page.addInitScript((value) => localStorage.setItem('fokus-law.theme', value), theme);
    await open(page, '/processos/acervo');
    await expect(page.locator('.double-tag')).toHaveCount(4);
    await expect.poll(async () => (await worstContrast(page, page.locator('.processes-table tbody'), '.processes-table tbody')).filter(({ ratio }) => ratio < 4.5)).toEqual([]);
  });
}
