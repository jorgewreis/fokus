import { expect, test, type Page } from '@playwright/test';
import { contrastProblems } from './contrast';
import { authorization, list, mockApi, session, signedIn, type Replies } from './support';

// REI-892: saudação e indicadores do modelo visual, com dados da API e sem número inventado.
const TIME = new Date('2026-12-21T13:00:00Z');
const cards = [['proc.active', 0], ['exp.dueSoon', 3], ['proc.hearings', 6], ['exp.signatures', 9]].map(([id, x]) => ({ id, x, y: 0, w: 3, h: 2 }));
const days = (values: (number | null)[]) => values.map((value, index) => ({ day: `2026-12-${String(22 - values.length + index).padStart(2, '0')}`, activeProcesses: value, dueSoonTasks: value === null ? null : index, movements: null }));
const summary = { total: 1300, withNews: 0, noSituation: 0, restricted: 0, recent: 0, situations: [{ label: 'Em andamento', value: 1248 }, { label: 'Arquivado Definitivamente', value: 40 }, { label: 'Arquivado Provisoriamente', value: 12 }], classes: [], generatedAt: '2026-12-21T12:00:00.000Z' };

const replies = (extra: Replies = {}): Replies => ({
  ...signedIn,
  'GET /auth/session': { status: 200, body: { ...session, displayName: 'Jorge Reis' } },
  'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: [...authorization.permissions, 'process.read'] } },
  'GET /me/view-preferences/home': { status: 200, body: { version: 2, cards } },
  'PUT /me/view-preferences/home': { status: 204 },
  'GET /home/settings': { status: 200, body: { locked: [], canManage: false } },
  'GET /processes/summary': { status: 200, body: summary },
  'GET /processes/daily-series': { status: 200, body: { timeZone: 'America/Bahia', from: '2026-12-11', to: '2026-12-21', days: days([null, 1200, 1210, null, 1230, 1248]) } },
  'GET /workspaces/space/tasks': (url) => ({ status: 200, body: { ...list, total: url.searchParams.get('open') === 'true' ? 3 : list.total } }),
  'GET /workspaces/all/signatures/count': { status: 200, body: { total: 2, scope: 'unit' } },
  ...extra,
});
const card = (page: Page, name: string) => page.getByRole('article', { name, exact: true });

test.beforeEach(async ({ page }) => { await page.clock.setFixedTime(TIME); await page.setViewportSize({ width: 1440, height: 900 }); });

test('cumprimenta pelo primeiro nome e mostra os quatro indicadores com dados da API', async ({ page }) => {
  const calls = await mockApi(page, replies());
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Bom dia, Jorge', level: 1 })).toBeVisible();
  await expect(page.getByText('Resumo da sua unidade judiciária hoje')).toBeVisible();

  const active = card(page, 'Processos ativos');
  await expect(active.locator('.home-kpi__value')).toHaveText('1.248');
  await expect(active.getByText('Subiu 4% em 4 dias')).toBeAttached();
  await expect(active.getByRole('img', { name: 'Processos ativos por dia: de 1.200 a 1.248' })).toBeVisible();
  await expect(card(page, 'Prazos em 5 dias').locator('.home-kpi__value')).toHaveText('3');
  expect(calls.some((call) => call.key === 'GET /workspaces/all/tasks' && call.query === '?open=true&dueFrom=2026-12-21&dueTo=2026-12-26&pageSize=1')).toBe(true);
  await expect(card(page, 'Atos pendentes de assinatura').locator('.home-kpi__value')).toHaveText('2');

  const hearings = card(page, 'Audiências na semana');
  await expect(hearings.getByText('Indisponível')).toBeVisible();
  await expect(hearings.locator('.home-kpi__value, svg, a')).toHaveCount(0);
  // Os quatro numa fileira, com 104 px de altura.
  const boxes = await Promise.all(['Processos ativos', 'Prazos em 5 dias', 'Audiências na semana', 'Atos pendentes de assinatura'].map((name) => card(page, name).boundingBox()));
  expect(new Set(boxes.map((box) => Math.round(box!.y))).size).toBe(1);
  for (const box of boxes) expect(Math.round(box!.height)).toBe(104);
  // Rótulo em cima, número embaixo e minigráfico à direita dele, sem um passar por cima do outro.
  const [title, value, spark] = await Promise.all([active.getByRole('heading'), active.locator('.home-kpi__value'), active.locator('.kpi-spark')].map((item) => item.boundingBox()));
  expect(title!.y + title!.height).toBeLessThanOrEqual(value!.y);
  expect(value!.x + value!.width).toBeLessThanOrEqual(spark!.x);
});

test('sem histórico o cartão mostra o número, sem minigráfico nem variação', async ({ page }) => {
  await mockApi(page, replies({ 'GET /processes/daily-series': { status: 200, body: { timeZone: 'America/Bahia', from: '2026-12-21', to: '2026-12-21', days: days([null, null, 1248]) } } }));
  await page.goto('/');
  const active = card(page, 'Processos ativos');
  await expect(active.locator('.home-kpi__value')).toHaveText('1.248');
  await expect(active.locator('.kpi-spark, .home-kpi__change')).toHaveCount(0);
});

test('uma falha aparece no próprio cartão e a nova tentativa a resolve', async ({ page }) => {
  const answers = replies({ 'GET /processes/summary': { status: 403, body: { error: 'permission_denied' } } });
  await mockApi(page, answers);
  await page.goto('/');
  const active = card(page, 'Processos ativos');
  await expect(active.getByRole('alert')).toContainText('Não foi possível carregar.');
  await expect(card(page, 'Prazos em 5 dias').locator('.home-kpi__value')).toHaveText('3');
  answers['GET /processes/summary'] = { status: 200, body: summary };
  await active.getByRole('button', { name: 'Tentar de novo' }).click();
  await expect(active.locator('.home-kpi__value')).toHaveText('1.248');
});

test('o cartão inteiro abre a lista com o mesmo filtro do número', async ({ page }) => {
  const calls = await mockApi(page, replies());
  await page.goto('/');
  await card(page, 'Prazos em 5 dias').locator('.home-kpi__value').click({ force: true });
  await expect(page).toHaveURL(/\/expedicoes\/tarefas\?espaco=todos&abertas=1&de=2026-12-21&ate=2026-12-26$/);
  await expect.poll(() => calls.some((call) => call.key.endsWith('/tasks') && call.query.includes('open=true&dueFrom=2026-12-21&dueTo=2026-12-26&page=1'))).toBe(true);
  await page.goto('/');
  await page.getByRole('link', { name: 'Abrir Atos pendentes de assinatura' }).press('Enter');
  await expect(page.getByRole('button', { name: /^Assinaturas/ })).toHaveAttribute('aria-pressed', 'true');
});

test('usa quatro, duas e uma coluna sem rolagem horizontal', async ({ page }) => {
  await mockApi(page, replies());
  await page.goto('/');
  for (const [width, columns] of [[1440, 4], [1280, 4], [1000, 2], [375, 1]] as const) {
    await page.setViewportSize({ width, height: 900 });
    await expect.poll(async () => new Set(await page.locator('.home-kpi').evaluateAll((items) => items.map((item) => Math.round(item.getBoundingClientRect().x)))).size).toBe(columns);
    // A grade anima a mudança de largura: a medida vale depois dela.
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  }
});

test('converte a disposição guardada antes da nova grade e a grava na versão atual', async ({ page }) => {
  const calls = await mockApi(page, replies({ 'GET /me/view-preferences/home': { status: 200, body: { version: 1, cards: [{ id: 'exp.overdue', x: 0, y: 0, w: 3, h: 2 }, { id: 'proc.total', x: 3, y: 0, w: 3, h: 2 }] } } }));
  await page.goto('/');
  await page.getByRole('button', { name: 'Remover o cartão Vencidas' }).click({ force: true });
  await expect.poll(() => calls.find((call) => call.key === 'PUT /me/view-preferences/home')?.body).toEqual({ version: 2, cards: [{ id: 'proc.total', x: 3, y: 0, w: 3, h: 3 }] });
});

for (const theme of ['light', 'dark']) {
  test(`mantém o contraste AA dos indicadores, tema ${theme}`, async ({ page }) => {
    await page.addInitScript((value) => localStorage.setItem('fokus-law.theme', value), theme);
    await mockApi(page, replies());
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('data-law-theme', theme);
    await expect(card(page, 'Processos ativos').locator('.home-kpi__value')).toHaveText('1.248');
    await page.waitForTimeout(900);
    expect((await contrastProblems(page)).filter((problem) => JSON.stringify(problem).includes('home'))).toEqual([]);
  });
}
