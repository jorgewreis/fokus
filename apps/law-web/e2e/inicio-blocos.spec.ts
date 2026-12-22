import { expect, test, type Page } from '@playwright/test';
import { contrastProblems } from './contrast';
import { authorization, list, mockApi, row, signedIn, type Replies } from './support';

// REI-893: movimentação, situações, prazos mais próximos e agenda, com dados da API.
const TIME = new Date('2026-12-21T13:00:00Z');
const cards = [['proc.movements', 0, 0, 8], ['proc.situations', 8, 0, 4], ['exp.nextDeadlines', 0, 5, 8], ['proc.agenda', 8, 5, 4]].map(([id, x, y, w]) => ({ id, x, y, w, h: 5 }));
const days = Array.from({ length: 91 }, (_, index) => {
  const day = new Date(TIME.getTime() - (90 - index) * 86_400_000).toISOString().slice(0, 10);
  return { day, activeProcesses: null, dueSoonTasks: null, movements: index === 90 || index === 70 ? null : 40 + ((index * 37) % 170) };
});
const tasks = [
  row({ id: 't1', spaceId: 'space', title: 'Contrarrazões de Apelação', dueAt: '2026-12-21T20:00:00.000Z', dueStatus: 'today', daysUntilDue: 0 }),
  row({ id: 't2', spaceId: 'space', title: 'Alegações Finais', dueAt: '2026-12-22T15:00:00.000Z', daysUntilDue: 1 }),
  row({ id: 't3', spaceId: 'space', title: 'Manifestação do MP', dueAt: '2026-12-26T21:00:00.000Z', daysUntilDue: 5 }),
  row({ id: 't4', spaceId: 'space', title: 'Laudo Pericial', dueAt: '2027-01-05T17:00:00.000Z', daysUntilDue: 15 }),
];
const situations = [{ label: 'Em andamento', value: 700 }, { label: 'Em Grau de Recurso', value: 260 }, { label: 'Suspenso', value: 200 }, { label: 'Arquivado Definitivamente', value: 88 }];
const replies = (extra: Replies = {}): Replies => ({
  ...signedIn,
  'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: [...authorization.permissions, 'process.read'] } },
  'GET /me/view-preferences/home': { status: 200, body: { version: 2, cards } },
  'GET /home/settings': { status: 200, body: { locked: [], canManage: false } },
  'GET /processes/summary': { status: 200, body: { total: 1248, withNews: 0, noSituation: 0, restricted: 0, recent: 0, situations, classes: [], generatedAt: TIME.toISOString() } },
  'GET /processes/daily-series': { status: 200, body: { timeZone: 'America/Bahia', from: days[0]!.day, to: days[90]!.day, days } },
  'GET /workspaces/space/tasks': { status: 200, body: { ...list, items: tasks } },
  ...extra,
});
const card = (page: Page, name: string) => page.getByRole('article', { name, exact: true });

test.beforeEach(async ({ page }) => { await page.clock.setFixedTime(TIME); await page.setViewportSize({ width: 1440, height: 1000 }); });

test('mostra os quatro blocos com os dados da API, na disposição do modelo', async ({ page }) => {
  const calls = await mockApi(page, replies());
  await page.goto('/');
  const flow = card(page, 'Movimentação processual');
  await expect(flow.getByText('Últimos 30 dias')).toBeVisible();
  // O dia de hoje não terminou e fica de fora.
  await expect(flow.getByRole('img', { name: /^Andamentos por dia, de 21\/11 a 20\/12/ })).toBeVisible();
  await expect(flow.getByRole('row')).toHaveCount(31);
  await flow.getByRole('button', { name: '7 dias' }).click();
  await expect(flow.getByRole('row')).toHaveCount(8);
  await flow.getByRole('button', { name: '90 dias' }).click();
  await expect(flow.getByRole('row')).toHaveCount(91);
  await expect(flow.getByRole('row', { name: /Sem registro/ })).toHaveCount(1);

  const donut = card(page, 'Processos por situação');
  await expect(donut.getByText('1.248')).toBeVisible();
  await expect(donut.getByRole('listitem')).toHaveText(['Em andamento56%', 'Em Grau de Recurso21%', 'Suspenso16%', 'Arquivado Definitivamente7%']);

  const due = card(page, 'Prazos mais próximos');
  await expect(due.locator('tbody tr')).toHaveCount(4);
  await expect(due.locator('tbody tr').nth(0)).toContainText('Hoje, 17:00');
  await expect(due.locator('tbody tr').nth(1)).toContainText('Amanhã');
  await expect(due.locator('.home-deadlines__tag')).toHaveText(['Urgente', 'Urgente', 'Em andamento', 'No prazo']);
  expect(calls.some((call) => call.key === 'GET /workspaces/all/tasks' && call.query === '?open=true&dueFrom=2026-12-21&sort=nearest&pageSize=4')).toBe(true);

  const agenda = card(page, 'Agenda de hoje');
  await expect(agenda.getByText('Segunda-feira, 21 de dezembro')).toBeVisible();
  await expect(agenda.getByText('Indisponível')).toBeVisible();

  const [a, b, c, d] = await Promise.all([flow, donut, due, agenda].map((item) => item.boundingBox()));
  expect(Math.round(a!.y)).toBe(Math.round(b!.y));
  expect(Math.round(c!.y)).toBe(Math.round(d!.y));
  expect(a!.width / b!.width).toBeGreaterThan(2);
  // Nenhum bloco precisa de rolagem própria a 1440 px.
  expect(await page.locator('.home-block__body').evaluateAll((items) => items.filter((item) => item.scrollHeight > item.clientHeight + 1 || item.scrollWidth > item.clientWidth + 1).length)).toBe(0);
});

test('"Ver todos" abre a lista pelo prazo e o ato abre a tarefa', async ({ page }) => {
  await mockApi(page, replies());
  await page.goto('/');
  const due = card(page, 'Prazos mais próximos');
  await expect(due.getByRole('link', { name: 'Ver todos' })).toHaveAttribute('href', '/expedicoes/tarefas?espaco=todos&abertas=1&de=2026-12-21&ordem=prazo');
  await expect(due.getByRole('link', { name: 'Alegações Finais' })).toHaveAttribute('href', /abrir=t2&espaco=todos$/);
});

test('diz o motivo quando não há dado e tenta de novo depois de uma falha', async ({ page }) => {
  const answers = replies({
    'GET /processes/daily-series': { status: 200, body: { timeZone: 'America/Bahia', from: days[0]!.day, to: days[90]!.day, days: days.map((item) => ({ ...item, movements: null })) } },
    'GET /workspaces/space/tasks': { status: 200, body: { ...list, items: [], total: 0 } },
    'GET /processes/summary': { status: 403, body: { error: 'permission_denied' } },
  });
  await mockApi(page, answers);
  await page.goto('/');
  await expect(card(page, 'Movimentação processual').getByText(/Ainda não há andamentos registrados/)).toBeVisible();
  await expect(card(page, 'Prazos mais próximos').getByText('Nenhuma tarefa aberta com prazo de hoje em diante.')).toBeVisible();
  const donut = card(page, 'Processos por situação');
  await expect(donut.getByRole('alert')).toContainText('Não foi possível carregar.');
  answers['GET /processes/summary'] = replies()['GET /processes/summary']!;
  await donut.getByRole('button', { name: 'Tentar novamente' }).click();
  await expect(donut.getByRole('listitem')).toHaveCount(4);
});

test('no celular só a tabela rola na horizontal', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 900 });
  await mockApi(page, replies());
  await page.goto('/');
  const table = card(page, 'Prazos mais próximos').locator('.home-deadlines');
  await expect.poll(() => table.evaluate((item) => item.scrollWidth > item.clientWidth)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

for (const theme of ['light', 'dark']) {
  test(`mantém o contraste AA dos blocos, tema ${theme}`, async ({ page }) => {
    await page.addInitScript((value) => localStorage.setItem('fokus-law.theme', value), theme);
    await mockApi(page, replies());
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('data-law-theme', theme);
    await expect(card(page, 'Prazos mais próximos').locator('tbody tr')).toHaveCount(4);
    await page.waitForTimeout(900);
    expect((await contrastProblems(page)).filter((problem) => JSON.stringify(problem).includes('home'))).toEqual([]);
  });
}
