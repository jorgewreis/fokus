import { expect, test, type Page } from '@playwright/test';
import { mockApi, signedIn } from './support';

const report = {
  dimension: 'stage', period: { createdFrom: null, createdTo: null }, generatedAt: '2026-12-06T12:00:00.000Z', dueSoonDays: 3, minimumGroupSize: 3,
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
const analytics = {
  ...signedIn,
  'GET /workspaces/space/analytics/report': { status: 200, body: report },
  'GET /workspaces/space/central/history': { status: 200, body: history },
  'GET /me/view-preferences/analytics': { status: 200, body: { dimension: 'stage', widgets: [
    { id: 'indicators', visible: true }, { id: 'breakdown', visible: true }, { id: 'share', visible: true },
    { id: 'trend', visible: true }, { id: 'table', visible: true }] } },
  'PUT /me/view-preferences/analytics': { status: 204 },
};

/** Registra o que o GSAP fez na página: títulos revelados, traços desenhados e itens movidos pelo Flip. */
async function watchMotion(page: Page) {
  await page.evaluate(() => {
    const seen = { reveal: [] as string[], drawn: [] as string[], flipped: [] as string[] };
    (window as unknown as { motionSeen: typeof seen }).motionSeen = seen;
    new MutationObserver((records) => {
      for (const record of records) {
        const element = record.target as Element;
        if (record.attributeName === 'data-reveal') seen.reveal.push(element.getAttribute('data-reveal') ?? '');
        const style = element.getAttribute('style') ?? '';
        if (record.attributeName === 'style' && style.includes('stroke-dasharray')) seen.drawn.push(element.getAttribute('class') ?? '');
        if (record.attributeName === 'style' && element.hasAttribute('data-flip-id') && /translate|matrix/.test(style)) seen.flipped.push(element.getAttribute('data-flip-id') ?? '');
      }
    }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['style', 'data-reveal'] });
  });
}
const motionSeen = (page: Page) => page.evaluate(() => (window as unknown as { motionSeen: { reveal: string[]; drawn: string[]; flipped: string[] } }).motionSeen);

/** Desliga e liga blocos no menu Exibir: eles montam de novo, agora com o GSAP já carregado. */
async function remount(page: Page, ...widgets: string[]) {
  await page.getByRole('button', { name: 'Exibir' }).click();
  for (const widget of widgets) {
    await page.getByRole('checkbox', { name: widget }).uncheck();
    await page.getByRole('checkbox', { name: widget }).check();
  }
  // Este menu fecha pelo próprio botão (o Escape ainda não o fecha).
  await page.getByRole('button', { name: 'Exibir' }).click();
}

test('reveals panel titles word by word and gives the plain title back', async ({ page }) => {
  await mockApi(page, analytics);
  await page.goto('/analytics');
  await expect(page.locator('html')).toHaveAttribute('data-gsap', 'ready');
  await watchMotion(page);
  await remount(page, 'Evolução');
  const title = page.getByRole('heading', { name: 'Evolução das vencidas' });
  await expect(title).toBeVisible();
  await expect(title).toHaveAttribute('data-reveal', 'done');
  expect((await motionSeen(page)).reveal).toContain('running');
  // Depois da revelação o título volta a ser só texto, sem as palavras divididas e sem o aria-label provisório.
  expect(await title.evaluate((element) => ({ children: element.children.length, label: element.getAttribute('aria-label'), text: element.textContent })))
    .toEqual({ children: 0, label: null, text: 'Evolução das vencidas' });
  await expect(page.getByRole('region', { name: 'Evolução das vencidas' })).toBeVisible();
});

test('draws the trend line again when the period changes and hands the stroke back to the chart', async ({ page }) => {
  await mockApi(page, analytics);
  await page.goto('/analytics');
  await expect(page.locator('html')).toHaveAttribute('data-gsap', 'ready');
  const trend = page.getByRole('region', { name: 'Evolução das vencidas' });
  await expect(trend.locator('.analytics__line').first()).toBeVisible();
  await watchMotion(page);
  await trend.getByRole('button', { name: '14 dias' }).click();
  await expect.poll(async () => (await motionSeen(page)).drawn).toContain('analytics__line');
  const line = trend.locator('.analytics__line:not(.analytics__line--prev)');
  await expect.poll(() => line.evaluate((element) => element.getAttribute('style') ?? '')).not.toContain('stroke-dasharray');
});

test('draws the donut arcs and the table rings in sequence, then keeps the real values', async ({ page }) => {
  await mockApi(page, analytics);
  await page.goto('/analytics');
  await expect(page.locator('html')).toHaveAttribute('data-gsap', 'ready');
  await watchMotion(page);
  await remount(page, 'Proporção', 'Tabela');
  await expect.poll(async () => (await motionSeen(page)).drawn).toEqual(expect.arrayContaining([expect.stringContaining('analytics__arc'), 'analytics__ring-fill']));
  const arcs = page.getByRole('region', { name: 'Situação do prazo' }).locator('.analytics__arc');
  await expect(arcs).toHaveCount(3);
  // Terminado o desenho, sobra só o tracejado dos atributos: Vencidas ocupa 20% menos a fresta de 0,8%.
  await expect.poll(() => arcs.evaluateAll((list) => list.map((arc) => arc.getAttribute('style') ?? '').join('|'))).not.toContain('stroke-dasharray');
  const first = await arcs.first().evaluate((arc) => ({ dash: arc.getAttribute('stroke-dasharray'), start: arc.getAttribute('data-arc-start'), end: arc.getAttribute('data-arc-end') }));
  const whole = 2 * Math.PI * 54;
  expect(first.start).toBe('0');
  expect(Number(first.end)).toBeCloseTo(19.2, 5);
  expect(Number(first.dash?.split(' ')[0])).toBeCloseTo(whole * 0.192, 2);
});

const notice = (key: string, read: boolean, firstSeenAt: string, title: string) => ({
  key, type: 'overdue', workItemId: key, title, cnj: '0000001-00.2026.8.05.0001', confidentialityLevel: 1,
  dueAt: '2026-12-01T15:00:00.000Z', daysUntilDue: -3, read, firstSeenAt, assigneeName: 'Chefia Sintética',
});

test('slides the notices to their new places when the tab changes, without leaving transforms behind', async ({ page }) => {
  const items = [
    notice('overdue:new:2026-12-01', true, '2026-12-08T15:00:00.000Z', 'Aviso lido mais novo'),
    notice('overdue:mid:2026-12-01', false, '2026-12-08T13:00:00.000Z', 'Enviar intimação'),
    notice('overdue:old:2026-12-01', false, '2026-12-08T11:00:00.000Z', 'Juntar certidão'),
  ];
  await mockApi(page, { ...signedIn, 'GET /workspaces/space/notifications': { status: 200, body: { items, unread: 2 } } });
  await page.goto('/tasks');
  await expect(page.locator('html')).toHaveAttribute('data-gsap', 'ready');
  await page.getByRole('button', { name: 'Avisos (2)' }).click();
  await expect(page.getByRole('option')).toHaveCount(2);
  await watchMotion(page);
  await page.getByRole('button', { name: 'Todos · 3' }).click();
  await expect(page.getByRole('option')).toHaveCount(3);
  // O aviso lido entra no topo; os dois não lidos descem até o lugar novo.
  await expect.poll(async () => (await motionSeen(page)).flipped).toEqual(expect.arrayContaining(['overdue:mid:2026-12-01', 'overdue:old:2026-12-01']));
  const rows = page.locator('.inbox__rows li');
  await expect.poll(() => rows.evaluateAll((list) => list.map((row) => (row as HTMLElement).style.transform).join(''))).toBe('');
  await expect(page.getByRole('option').first()).toHaveAccessibleName(/Aviso lido mais novo, lido/);
  await page.getByRole('option').first().focus();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('option', { name: /Enviar intimação/ })).toBeFocused();
});

test.describe('with reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('does not load GSAP and shows titles and charts as they are', async ({ page }) => {
    await mockApi(page, analytics);
    await page.goto('/analytics');
    const title = page.getByRole('heading', { name: 'Evolução das vencidas' });
    await expect(title).toHaveAttribute('data-reveal', 'skip');
    await expect(page.locator('.analytics__line').first()).toBeVisible();
    await expect(page.locator('html')).not.toHaveAttribute('data-gsap', 'ready');
    expect(await page.locator('.analytics__line:not(.analytics__line--prev)').getAttribute('style')).toBeNull();
  });
});
