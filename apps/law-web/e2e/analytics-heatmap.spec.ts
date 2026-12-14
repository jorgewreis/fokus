import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { mockApi, signedIn } from './support';

const report = {
  dimension: 'stage',
  period: { createdFrom: null, createdTo: null },
  generatedAt: '2026-12-13T12:00:00.000Z',
  dueSoonDays: 3,
  minimumGroupSize: 3,
  totals: { total: 12, open: 9, overdue: 3, dueSoon: 2 },
  groups: [
    { key: 'open', label: 'Aberta', suppressed: false, counts: { total: 8, open: 8, overdue: 3, dueSoon: 2 } },
    { key: 'done', label: 'Concluída', suppressed: false, counts: { total: 4, open: 1, overdue: 0, dueSoon: 0 } },
  ],
};

// 31 dias até 13/12/2026 (domingo). O dia 01/12 passou com tarefa aberta; hoje tem prazo aberto, mas ainda não venceu.
const days = Array.from({ length: 31 }, (_, index) => {
  const date = new Date(Date.UTC(2026, 10, 13 + index)).toISOString().slice(0, 10);
  const due = date === '2026-12-01' ? 6 : date === '2026-12-13' ? 2 : index % 5;
  const open = date === '2026-12-01' ? 2 : date === '2026-12-13' ? 2 : 0;
  return { day: date, due, open };
});

const reads = {
  ...signedIn,
  'GET /workspaces/space/analytics/report': { status: 200, body: report },
  'GET /workspaces/space/central/deadlines': { status: 200, body: { spaceId: 'space', from: days[0]!.day, to: days[30]!.day, days } },
  'GET /me/view-preferences/analytics': { status: 200, body: { dimension: 'stage', widgets: [
    { id: 'indicators', visible: true }, { id: 'breakdown', visible: true }, { id: 'share', visible: true },
    { id: 'trend', visible: false }, { id: 'table', visible: true }] } },
  'PUT /me/view-preferences/analytics': { status: 204 },
};

const mapCard = (page: Page) => page.getByRole('region', { name: 'Mapa de prazos' });

test('draws one focusable day per cell, marks late days and offers the same numbers as a table', async ({ page }) => {
  const calls = await mockApi(page, reads);
  await page.goto('/analytics');
  const card = mapCard(page);
  const cells = card.locator('.heatmap__cell');
  await expect(cells).toHaveCount(31);
  expect(calls.some((call) => call.key === 'GET /workspaces/space/central/deadlines' && call.query.includes('days=31'))).toBe(true);

  // Só o dia que passou com tarefa aberta leva o ponto; hoje ainda não venceu.
  await expect(card.locator('.heatmap__late')).toHaveCount(1);
  await expect(card.getByRole('img', { name: 'ter, 01/12: 6 prazos, 2 ainda abertas (prazo passou)' })).toHaveCount(1);
  await expect(card.getByRole('img', { name: 'dom, 13/12: 2 prazos, 2 abertas' })).toHaveCount(1);
  await expect(card).toContainText('1 dia passou com tarefa ainda aberta');

  await card.getByRole('img', { name: /^ter, 01\/12/ }).focus();
  await expect(card.locator('.heatmap__readout')).toHaveText('ter, 01/12: 6 prazos, 2 ainda abertas (prazo passou)');

  await card.getByRole('button', { name: 'Ver em tabela' }).click();
  const table = card.getByRole('table', { name: 'Prazos por dia' });
  await expect(table.locator('tbody tr')).toHaveCount(31);
  await expect(table.getByRole('row', { name: /^ter, 01\/12/ }).getByRole('cell')).toHaveText(['6', '2']);
});

test('downloads the share chart as SVG with its title and named legend, and as PNG', async ({ page }) => {
  await mockApi(page, reads);
  await page.goto('/analytics');
  const share = page.getByRole('region', { name: 'Situação do prazo' });

  await share.getByRole('button', { name: 'Baixar o gráfico Situação do prazo' }).click();
  const svgDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Baixar SVG' }).click();
  const svg = await svgDownload;
  expect(svg.suggestedFilename()).toMatch(/^situacao-do-prazo-\d{4}-\d{2}-\d{2}\.svg$/);
  const markup = await readFile((await svg.path())!, 'utf8');
  // O arquivo precisa ser XML válido: é isso que permite abrir em editor e desenhar o PNG.
  expect(await page.evaluate((text) => new DOMParser().parseFromString(text, 'image/svg+xml').querySelector('parsererror')?.textContent ?? null, markup)).toBeNull();
  expect(markup).toContain('<title>Situação do prazo</title>');
  expect(markup).toContain('Vencidas');
  // As cores saem resolvidas: o arquivo não depende da folha de estilo da página.
  expect(markup).not.toContain('var(--');
  // E em sRGB: o navegador calcula os tokens oklch do tema em lab(), que nem todo editor de SVG lê.
  expect(markup).not.toMatch(/\b(?:ok)?la?b\(|\b(?:ok)?lch\(|light-dark|lightningcss/);
  expect(markup).toMatch(/<rect width="100%" height="100%" fill="rgb\(255, 255, 255\)"\/>/);
  await expect(page.getByText('Situação do prazo: SVG baixado.')).toBeVisible();

  await share.getByRole('button', { name: 'Baixar o gráfico Situação do prazo' }).click();
  const pngDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Baixar PNG' }).click();
  const png = await pngDownload;
  expect(png.suggestedFilename()).toMatch(/^situacao-do-prazo-\d{4}-\d{2}-\d{2}\.png$/);
  const bytes = await readFile((await png.path())!);
  expect(bytes.subarray(1, 4).toString('ascii')).toBe('PNG');
});

test('keeps the report when the deadline map cannot be read', async ({ page }) => {
  await mockApi(page, { ...reads, 'GET /workspaces/space/central/deadlines': { status: 500, body: {} } });
  await page.goto('/analytics');
  await expect(mapCard(page).getByRole('alert')).toHaveText('Não foi possível carregar o mapa de prazos.');
  await expect(page.getByRole('region', { name: 'Distribuição por etapa' })).toBeVisible();
  await expect(mapCard(page).getByRole('button', { name: /Baixar/ })).toHaveCount(0);
});
