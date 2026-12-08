import { expect, test } from '@playwright/test';
import { authorization, mockApi, signedIn } from './support';

const report = {
  dimension: 'stage',
  period: { createdFrom: null, createdTo: null },
  generatedAt: '2026-12-06T12:00:00.000Z',
  dueSoonDays: 3,
  minimumGroupSize: 3,
  totals: null,
  groups: [
    { key: 'open', label: 'Aberta', suppressed: false, counts: { total: 6, open: 6, overdue: 2, dueSoon: 1 } },
    { key: 'doing', label: 'Em andamento', suppressed: false, counts: { total: 1, open: 1, overdue: 0, dueSoon: 0 } },
    { key: 'done', label: 'Concluída', suppressed: true, counts: null },
  ],
};

const reads = {
  ...signedIn,
  'GET /workspaces/space/analytics/report': { status: 200, body: report },
  'GET /me/view-preferences/analytics': { status: 200, body: { dimension: 'stage', widgets: [
    { id: 'indicators', visible: true }, { id: 'breakdown', visible: true }, { id: 'table', visible: true }] } },
  'PUT /me/view-preferences/analytics': { status: 204 },
};

test('hides the analytics screen from users without work read permission', async ({ page }) => {
  const calls = await mockApi(page, { ...signedIn, 'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: [] } } });
  await page.goto('/analytics');
  await expect(page.getByRole('heading', { name: 'Sem permissão para consultar a central analítica' })).toBeVisible();
  expect(calls.some((call) => call.key.includes('/analytics/'))).toBe(false);
});

test('shows indicators, a breakdown that hides small groups and an equivalent table', async ({ page }) => {
  const calls = await mockApi(page, reads);
  await page.goto('/analytics');
  const indicators = page.getByRole('region', { name: 'Indicadores' });
  await expect(indicators).toContainText('Totais ocultos');
  await expect(indicators.locator('dd')).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Distribuição por etapa' })).toContainText('Menos de 3 tarefas (oculto)');
  const table = page.getByRole('table');
  await expect(table.getByRole('row', { name: /^Aberta / })).toContainText('6');
  await expect(table.getByRole('row', { name: 'Total' })).toContainText('Oculto por tamanho de grupo');
  expect(calls.some((call) => call.key === 'GET /workspaces/space/analytics/report' && call.query.includes('dimension=stage'))).toBe(true);
});

test('hides a widget from the Display menu and saves the layout through the API', async ({ page }) => {
  const calls = await mockApi(page, reads);
  await page.goto('/analytics');
  await page.getByRole('button', { name: 'Exibir' }).click();
  await page.getByRole('checkbox', { name: 'Tabela' }).uncheck();
  await expect(page.getByRole('table')).toHaveCount(0);
  await expect.poll(() => calls.some((call) => call.key === 'PUT /me/view-preferences/analytics'
    && (call.body as { widgets: { id: string; visible: boolean }[] }).widgets.find((w) => w.id === 'table')?.visible === false)).toBe(true);
});

test('does not show old counts when a new query fails, and retries the same query', async ({ page }) => {
  let attempts = 0;
  await mockApi(page, {
    ...reads,
    'GET /workspaces/space/analytics/report': () => {
      attempts += 1;
      return attempts === 1 ? { status: 200, body: report } : attempts === 2 ? { status: 500, body: { error: 'boom' } } : { status: 200, body: report };
    },
  });
  await page.goto('/analytics');
  await expect(page.getByRole('region', { name: 'Indicadores' })).toBeVisible();
  await page.getByRole('button', { name: 'Por tipo de tarefa' }).click();
  await expect(page.getByRole('heading', { name: 'Não foi possível atualizar esta consulta' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Indicadores' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Tentar novamente' }).click();
  await expect(page.getByRole('region', { name: 'Indicadores' })).toBeVisible();
});

test('reads the report again on its own and moves the changed number to the new value', async ({ page }) => {
  let calls = 0;
  const grown = { ...report, generatedAt: '2026-12-06T12:00:30.000Z', groups: [
    { ...report.groups[0], counts: { total: 9, open: 9, overdue: 2, dueSoon: 1 } }, report.groups[1], report.groups[2]] };
  await page.clock.install();
  await mockApi(page, { ...reads, 'GET /workspaces/space/analytics/report': () => { calls += 1; return { status: 200, body: calls === 1 ? report : grown }; } });
  await page.goto('/analytics');
  const table = page.getByRole('table');
  await expect(table.getByRole('row', { name: /^Aberta / })).toContainText('6');
  await page.clock.fastForward(31_000);
  await expect(table.getByRole('row', { name: /^Aberta / })).toContainText('9');
  expect(calls).toBeGreaterThan(1);
});
