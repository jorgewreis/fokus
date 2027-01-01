import { expect, test, type Page } from '@playwright/test';
import { installRgb, worstContrast } from './contrast';
import { mockApi, signedIn, type Replies } from './support';

// Da decisão ao cumprimento (01/01/2027): cartão dos Relatórios de Expedições. Dados fictícios.
const fulfilment = {
  from: '2026-10-04', to: '2027-01-01', generatedAt: '2027-01-01T12:00:00.000Z', minimumGroupSize: 3,
  overall: { completed: 42, measured: 30, total: 12, opening: 4, execution: 7.5 },
  groups: [
    { id: 'a', name: 'Carta precatória', completed: 12, measured: 10, total: 58, opening: 6, execution: 51 },
    { id: 'b', name: 'Mandado de intimação com oficial de justiça', completed: 28, measured: 20, total: 9, opening: 3, execution: 6 },
    { id: null, name: 'Sem modelo', completed: 2, measured: 0, total: null, opening: null, execution: null },
  ],
  waiting: { count: 6, median: 21 }, unfulfilled: 0,
};
const replies = (report: object = fulfilment): Replies => ({
  ...signedIn,
  'GET /workspaces/space/analytics/report': { status: 200, body: { dimension: 'stage', period: { createdFrom: null, createdTo: null }, generatedAt: '2026-12-13T12:00:00.000Z', dueSoonDays: 3, minimumGroupSize: 3, totals: { total: 0, open: 0, overdue: 0, dueSoon: 0 }, groups: [] } },
  'GET /workspaces/space/analytics/fulfilment': (url) => ({ status: 200, body: url.searchParams.get('days') === '30' ? { ...fulfilment, overall: { ...fulfilment.overall, total: 8 } } : report }),
  'GET /workspaces/space/central/deadlines': { status: 200, body: { spaceId: 'space', from: '2026-12-13', to: '2026-12-13', days: [{ day: '2026-12-13', due: 0, open: 0 }] } },
  'GET /me/view-preferences/analytics': { status: 200, body: { dimension: 'stage', widgets: ['indicators', 'breakdown', 'share', 'trend', 'table'].map((id) => ({ id, visible: false })) } },
});
const card = (page: Page) => page.getByRole('region', { name: 'Da decisão ao cumprimento' });
async function open(page: Page, width = 1280, report?: object) {
  await page.setViewportSize({ width, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await mockApi(page, replies(report));
  await page.goto('/expedicoes/relatorios');
  await expect(card(page)).toBeVisible();
}

test('mostra o total, as duas partes do caminho, os modelos e o que ficou fora da conta', async ({ page }) => {
  await open(page);
  await expect(card(page).locator('dl')).toContainText('12 dias');
  await expect(card(page).locator('dl')).toContainText('7,5 dias');
  await expect(card(page).getByRole('row', { name: /Carta precatória/ })).toContainText('58 dias');
  await expect(card(page).getByRole('row', { name: /Sem modelo/ })).toContainText('poucos casos');
  await expect(card(page)).toContainText('12 expedições sem movimentação do DataJud ligada');
  await expect(card(page)).toContainText('6 expedições com data da decisão ainda em andamento, há 21 dias (mediana).');
  await expect(card(page).getByRole('link', { name: 'Exportar CSV auditado' })).toHaveAttribute('href', /\/analytics\/fulfilment\.csv\?days=90$/);
});

test('a troca de período refaz a conta e muda a planilha', async ({ page }) => {
  await open(page);
  await card(page).getByRole('button', { name: '30 dias' }).click();
  await expect(card(page).locator('dl')).toContainText('8 dias');
  await expect(card(page).getByRole('link', { name: 'Exportar CSV auditado' })).toHaveAttribute('href', /days=30$/);
});

test('sem expedição cumprida nem em andamento, diz isso', async ({ page }) => {
  await open(page, 1280, { ...fulfilment, overall: { completed: 0, measured: 0, total: null, opening: null, execution: null }, groups: [], waiting: { count: 0, median: null } });
  await expect(card(page)).toContainText('Nenhuma expedição cumprida no período.');
});

for (const width of [360, 768]) {
  test(`cabe em ${width} px`, async ({ page }) => {
    await open(page, width);
    await expect(card(page).locator('dl')).toContainText('12 dias');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    expect(await card(page).evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  });
}

for (const theme of ['light', 'dark'] as const) {
  test(`contraste do cartão no tema ${theme}`, async ({ page }) => {
    await installRgb(page);
    await page.addInitScript((value) => localStorage.setItem('fokus-law.theme', value), theme);
    await open(page);
    await expect(card(page).locator('dl')).toContainText('12 dias');
    await expect.poll(async () => (await worstContrast(page, card(page), '.analytics__card--fulfilment')).filter(({ ratio }) => ratio < 4.5)).toEqual([]);
  });
}
