import { expect, test, type Page } from '@playwright/test';
import { authorization, list, mockApi, row, signedIn, type Replies } from './support';

const cnj = '0000001-59.2026.8.05.0001';
const task = row({ id: 'waiting', title: 'Preparar mandado', cnj, nextStages: [] });
const consultationsPath = `/processes/${cnj}/consultations`;
const base: Replies = {
  ...signedIn,
  'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: [...authorization.permissions, 'process.read'] } },
  'GET /workspaces/space/tasks': { status: 200, body: { ...list, items: [task] } },
  [`GET /processes/${cnj}`]: { status: 200, body: { className: 'Ação sintética', subjects: [], defendantName: 'Réu Sintético', legalPriorities: [] } },
};
const refresh = { enabled: true, maxAgeHours: 24, workerIntervalMs: 60_000 };
const withConsultations = (body: Record<string, unknown>): Replies => ({
  ...base,
  [`GET ${consultationsPath}`]: { status: 200, body: { refresh, ...body } },
});

async function openTask(page: Page) {
  await page.goto('/tasks');
  await page.getByRole('button', { name: 'Quadro' }).click();
  await page.getByRole('button', { name: 'Preparar mandado' }).click();
  return page.getByRole('dialog').getByRole('region', { name: 'Consultas externas' });
}

test('shows source, date and news, and marks them as seen without touching the task', async ({ page }) => {
  const calls = await mockApi(page, {
    ...withConsultations({ available: true, consultations: [{
      source: 'datajud', status: 'done', consultedAt: '2026-12-06T15:00:00.000Z', news: true,
      entries: [{ date: '2026-11-30', title: 'Juntada de petição sintética' }, { date: '2026-12-02', title: 'Conclusão sintética' }],
      notice: 'Resultado da fonte na data indicada. Pode haver movimentações ou publicações ainda não disponíveis.',
    }] }),
    [`POST ${consultationsPath}/seen`]: { status: 202 },
  });
  const block = await openTask(page);

  await expect(block).toContainText('DataJud');
  await expect(block).toContainText(/[Cc]onsultado em 06\/12\/2026.{1,3}12:00/);
  await expect(block.getByText('Novidade')).toBeVisible();
  await expect(block.getByRole('heading', { name: '02/12/2026' })).toBeVisible();
  await expect(block).toContainText('Conclusão sintética');
  await expect(block).toContainText('DataJud 2 movimentos');
  await expect(block).not.toContainText('Resultado da fonte na data indicada');

  await block.getByRole('button', { name: 'Ações das consultas externas' }).click();
  await page.getByRole('menu').getByRole('button', { name: 'Marcar como visto' }).click();
  await expect.poll(() => calls.some((call) => call.key === `POST ${consultationsPath}/seen`)).toBe(true);
  expect(calls.filter((call) => call.key.startsWith('PATCH') || call.key.startsWith('PUT'))).toHaveLength(0);
});

test('merges the entries of both sources in one list with the origin as a tag', async ({ page }) => {
  await mockApi(page, withConsultations({ available: true, consultations: [
    { source: 'datajud', status: 'done', consultedAt: '2026-12-06T15:00:00.000Z', news: false, notice: 'x',
      entries: [{ date: '2026-12-02', title: 'Conclusão sintética' }] },
    { source: 'djen', status: 'done', consultedAt: '2026-12-07T15:00:00.000Z', news: false, notice: 'x',
      entries: [{ date: '2026-12-05', title: 'Publicação sintética' }] },
  ] }));
  const block = await openTask(page);
  const items = block.locator('.consult__rows li');
  await expect(items).toHaveCount(2);
  await expect(block.getByRole('heading', { name: '05/12/2026' })).toBeVisible();
  await expect(items.nth(0)).toContainText('Publicação sintética');
  await expect(items.nth(0).locator('.panel-source-tag')).toHaveText('DJEN');
  // Só a publicação do DJEN leva a origem: o restante é do DataJud.
  await expect(items.nth(1).locator('.panel-source-tag')).toHaveCount(0);
  // The origin filter keeps only the chosen source.
  await block.getByRole('button', { name: 'DJEN · 1' }).click();
  await expect(items).toHaveCount(1);
  await expect(items.nth(0)).toContainText('Publicação sintética');
  await block.getByRole('button', { name: 'Todos · 2' }).click();
  await expect(items).toHaveCount(2);
});

test('lists each movement with date, time, code, description and origin, and expands the rest', async ({ page }) => {
  const many = Array.from({ length: 7 }, (_, index) => ({ date: '2026-12-01', at: `2026-12-01T1${index}:00:00.000Z`, code: 100 + index, title: `Movimento ${index}` }));
  await mockApi(page, withConsultations({ available: true, consultations: [
    { source: 'datajud', status: 'done', consultedAt: '2026-12-06T15:00:00.000Z', news: false, notice: 'x', entries: many },
  ] }));
  const block = await openTask(page);
  const items = block.locator('.consult__rows li');
  await expect(items).toHaveCount(5);
  await expect(block.getByRole('heading', { name: '01/12/2026' })).toBeVisible();
  await expect(items.nth(0)).toContainText(/\d{2}:00\s*Movimento 6$/);
  await expect(items.nth(0).locator('.consult__title')).toHaveAttribute('data-tip', 'DataJud, código 106');
  await block.getByRole('button', { name: 'Ver todos os 7 registros' }).click();
  await expect(items).toHaveCount(7);
});

test('never presents an empty answer as the absence of movements or publications', async ({ page }) => {
  await mockApi(page, withConsultations({ available: true, consultations: [{
    source: 'djen', status: 'done', consultedAt: '2026-12-07T12:02:00.000Z', news: false, entries: [],
    notice: 'A consulta não retornou resultado. Isso não significa que não existam movimentações ou publicações.',
  }] }));
  const block = await openTask(page);
  await expect(block).toContainText('DJEN');
  await expect(block).toContainText('Isso não significa que não existam movimentações ou publicações.');
  await expect(block.getByText('Novidade')).toHaveCount(0);
});

test('asks for the lookup, which runs in the background, and offers no request where it is unavailable', async ({ page }) => {
  const calls = await mockApi(page, {
    ...withConsultations({ available: true, consultations: [] }),
    [`POST ${consultationsPath}`]: { status: 202 },
  });
  const block = await openTask(page);
  await expect(block).toContainText('A ausência de consulta não indica que não haja movimentações ou publicações.');
  await block.getByRole('button', { name: 'Consultar agora' }).click();
  await expect(block.getByText('Consulta pedida. Ela roda em segundo plano e o resultado aparece aqui.')).toBeVisible();
  expect(calls.some((call) => call.key === `POST ${consultationsPath}`)).toBe(true);
});

test('does not offer the lookup when no source is configured', async ({ page }) => {
  await mockApi(page, withConsultations({ available: false, consultations: [] }));
  const block = await openTask(page);
  await expect(block).toContainText('A consulta externa não está disponível');
  await expect(block.getByRole('button', { name: 'Consultar agora' })).toHaveCount(0);
});

test('shows the periodic refresh policy on the consultations block (REI-861)', async ({ page }) => {
  await mockApi(page, withConsultations({
    available: true,
    consultations: [{
      source: 'datajud', status: 'done', consultedAt: '2026-12-06T15:00:00.000Z', news: false, entries: [],
      notice: 'A consulta não retornou resultado. Isso não significa que não existam movimentações ou publicações.',
    }],
  }));
  const block = await openTask(page);
  await expect(block.getByTestId('consultation-refresh-policy')).toContainText(/Consulta automática devida|Próxima consulta automática|mais de 24 horas/);
});

test('suggests the link between a movement and a finished task, and confirms it', async ({ page }) => {
  const entry = { date: '2026-12-03', at: '2026-12-03T14:20:00.000Z', code: 51, title: 'Conclusão sintética' };
  const key = '51:2026-12-03T14:20:00.000Z';
  const done = { id: 'done-1', title: 'Conclusão ao juiz', typeName: 'Conclusão', stage: 'Concluída', assigneeName: 'Servidora Sintética',
    completedAt: '2026-12-03T14:05:00.000Z', dueAt: null };
  const suggestion = { movementKey: key, code: 51, at: entry.at, task: done };
  const calls = await mockApi(page, {
    ...withConsultations({ available: true, consultations: [{ source: 'datajud', status: 'done', consultedAt: '2026-12-06T15:00:00.000Z',
      news: false, notice: 'x', entries: [entry] }] }),
    [`GET /processes/${cnj}/movement-links`]: { status: 200, body: { links: [], suggestions: [suggestion], candidates: [done] } },
    [`POST /processes/${cnj}/movement-links`]: { status: 204 },
  });
  const block = await openTask(page);
  const prompt = block.getByRole('group', { name: 'Sugestão de vínculo' });
  await expect(prompt).toContainText('Conclusão ao juiz');
  await expect(prompt).toContainText('Servidora Sintética');
  await prompt.getByRole('button', { name: 'Vincular' }).click();
  await expect.poll(() => calls.some((call) => call.key === `POST /processes/${cnj}/movement-links`)).toBe(true);
});

test('ignoring a suggestion only hides it on the screen', async ({ page }) => {
  const entry = { date: '2026-12-03', at: '2026-12-03T14:20:00.000Z', code: 51, title: 'Conclusão sintética' };
  const done = { id: 'done-1', title: 'Conclusão ao juiz', typeName: 'Conclusão', stage: 'Concluída', assigneeName: null, completedAt: '2026-12-03T14:05:00.000Z', dueAt: null };
  const calls = await mockApi(page, {
    ...withConsultations({ available: true, consultations: [{ source: 'datajud', status: 'done', consultedAt: '2026-12-06T15:00:00.000Z',
      news: false, notice: 'x', entries: [entry] }] }),
    [`GET /processes/${cnj}/movement-links`]: { status: 200, body: { links: [], suggestions: [{ movementKey: '51:2026-12-03T14:20:00.000Z', code: 51, at: entry.at, task: done }], candidates: [done] } },
  });
  const block = await openTask(page);
  await block.getByRole('button', { name: 'Ignorar' }).click();
  await expect(block.getByRole('group', { name: 'Sugestão de vínculo' })).toHaveCount(0);
  expect(calls.filter((call) => call.key.startsWith('POST') && call.key.includes('movement-links'))).toHaveLength(0);
});
