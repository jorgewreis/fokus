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
    { id: 'indicators', visible: true }, { id: 'breakdown', visible: true }, { id: 'share', visible: true },
    { id: 'trend', visible: true }, { id: 'table', visible: true }] } },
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

test('closes the Display menu with Escape, giving focus back, and with a press outside it', async ({ page }) => {
  await mockApi(page, reads);
  await page.goto('/analytics');
  const button = page.getByRole('button', { name: 'Exibir' });
  await button.click();
  await page.getByRole('checkbox', { name: 'Tabela' }).focus();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('checkbox', { name: 'Tabela' })).toHaveCount(0);
  await expect(button).toBeFocused();
  await expect(button).toHaveAttribute('aria-expanded', 'false');

  // Mexer nos campos não fecha o menu; clicar fora dele, sim.
  await button.click();
  await page.getByRole('checkbox', { name: 'Tabela' }).uncheck();
  await expect(page.getByRole('checkbox', { name: 'Tabela' })).toBeVisible();
  await page.getByRole('heading', { name: 'Central analítica' }).click();
  await expect(page.getByRole('checkbox', { name: 'Tabela' })).toHaveCount(0);
});

test('does not show old counts when a new query fails, and retries the same query', async ({ page }) => {
  let attempts = 0;
  await mockApi(page, {
    ...reads,
    'GET /workspaces/space/analytics/report': () => {
      attempts += 1;
      // A consulta nova falha na leitura e nas duas repetições automáticas (Etapa 3b); a quinta resposta é o "Tentar novamente".
      return attempts === 1 || attempts > 4 ? { status: 200, body: report } : { status: 500, body: { error: 'boom' } };
    },
  });
  await page.goto('/analytics');
  await expect(page.getByRole('region', { name: 'Indicadores' })).toBeVisible();
  await page.getByRole('button', { name: 'Por tipo de tarefa' }).click();
  // Enquanto as repetições correm, a tela espera: os números da consulta anterior não ficam à mostra.
  await expect(page.getByRole('region', { name: 'Indicadores' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Não foi possível atualizar esta consulta' })).toBeVisible({ timeout: 10_000 });
  expect(attempts).toBe(4);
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

const fullReport = {
  ...report,
  totals: { total: 42, open: 30, overdue: 6, dueSoon: 9 },
  groups: [
    { key: 'open', label: 'Aberta', suppressed: false, counts: { total: 18, open: 18, overdue: 4, dueSoon: 5 } },
    { key: 'doing', label: 'Em andamento', suppressed: false, counts: { total: 12, open: 12, overdue: 2, dueSoon: 4 } },
  ],
};
const history = {
  spaceId: 'space', from: '2026-11-01', to: '2026-12-08',
  days: Array.from({ length: 70 }, (_, i) => ({
    day: new Date(Date.UTC(2026, 11, 8) - (69 - i) * 86_400_000).toISOString().slice(0, 10),
    unit: { overdue: 3 + (i % 5), dueToday: 1, pendingConfirmation: 0 }, person: null,
  })),
};
const richReads = {
  ...reads,
  'GET /workspaces/space/analytics/report': { status: 200, body: fullReport },
  'GET /workspaces/space/central/history': { status: 200, body: history },
};

test('shows numbers with unit and context, a computed insight and the proportion by deadline status', async ({ page }) => {
  await mockApi(page, richReads);
  await page.goto('/analytics');
  const indicators = page.getByRole('region', { name: 'Indicadores' });
  await expect(indicators).toContainText('20% das abertas');
  await expect(indicators.getByRole('note')).toContainText('6 das 30 tarefas abertas estão vencidas (20%)');
  await expect(indicators.getByRole('note')).toContainText('A maior concentração está em Aberta (4 vencidas)');
  const share = page.getByRole('region', { name: 'Situação do prazo' });
  await expect(share).toContainText('50%');
  await expect(share.getByRole('img')).toHaveAccessibleName(/Vencidas 20%, Em até 3 dias 30%, No prazo 50%/);
  await share.getByRole('button', { name: 'Todas' }).click();
  await expect(share.getByRole('img')).toHaveAccessibleName(/Concluídas 29%/);
});

test('stacks each group by deadline status and shows a tooltip on focus', async ({ page }) => {
  await mockApi(page, richReads);
  await page.goto('/analytics');
  const breakdown = page.getByRole('region', { name: 'Distribuição por etapa' });
  await expect(breakdown).toContainText('Vencidas');
  const column = breakdown.getByRole('listitem', { name: /^Aberta: Vencidas 4/ });
  await column.focus();
  await expect(page.getByRole('tooltip')).toContainText('No prazo');
  await breakdown.getByRole('button', { name: 'Abertas' }).click();
  await expect(breakdown).not.toContainText('Concluídas');
});

test('draws the daily history with the previous period and reads a day by keyboard', async ({ page }) => {
  const calls = await mockApi(page, richReads);
  await page.goto('/analytics');
  const trend = page.getByRole('region', { name: 'Evolução das vencidas' });
  await expect(trend).toContainText('Período anterior');
  await trend.getByRole('img').focus();
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByRole('tooltip')).toContainText('Vencidas');
  await trend.getByRole('button', { name: '14 dias' }).click();
  await expect(trend).toContainText('últimos 14 dias');
  expect(calls.some((call) => call.key === 'GET /workspaces/space/central/history')).toBe(true);
});

test('keeps the screen working when the daily history is unavailable', async ({ page }) => {
  await mockApi(page, { ...richReads, 'GET /workspaces/space/central/history': { status: 500, body: { error: 'boom' } } });
  await page.goto('/analytics');
  await expect(page.getByRole('region', { name: 'Evolução das vencidas' })).toContainText('Histórico diário indisponível');
  await expect(page.getByRole('region', { name: 'Indicadores' })).toBeVisible();
});

test('filters the detail table to groups with overdue tasks from the card menu', async ({ page }) => {
  await mockApi(page, { ...richReads, 'GET /workspaces/space/analytics/report': { status: 200, body: { ...fullReport, groups: [
    ...fullReport.groups, { key: 'calm', label: 'Calma', suppressed: false, counts: { total: 3, open: 3, overdue: 0, dueSoon: 0 } }] } } });
  await page.goto('/analytics');
  const table = page.getByRole('table');
  await expect(table.getByRole('row', { name: /^Calma / })).toBeVisible();
  await page.getByRole('button', { name: 'Mais opções da tabela' }).click();
  await page.getByRole('checkbox', { name: 'Só grupos com vencidas' }).check();
  await expect(table.getByRole('row', { name: /^Calma / })).toHaveCount(0);
});

test('no celular os agrupamentos ficam em uma linha e o aviso não encosta na borda', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockApi(page, reads);
  await page.goto('/analytics');
  const tabs = page.getByRole('group', { name: 'Agrupar por' }).getByRole('button');
  await expect(tabs).toHaveCount(3);
  const heights = await tabs.evaluateAll((items) => items.map((item) => item.getBoundingClientRect().height));
  expect(Math.max(...heights)).toBeLessThanOrEqual(40);
  const card = await page.locator('.analytics__card--indicators').evaluate((item) => {
    const range = document.createRange(); range.selectNodeContents(item.querySelector('.analytics__note')!);
    return range.getBoundingClientRect().left - item.getBoundingClientRect().left;
  });
  expect(card).toBeGreaterThanOrEqual(12);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});
