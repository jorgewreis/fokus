import { expect, test, type Page } from '@playwright/test';
import { installRgb, worstContrast } from './contrast';
import { authorization, list, mockApi, signedIn, type Replies } from './support';

// O menu lateral só existe em tela larga: o mesmo computador em qualquer combinação do test:e2e:cross (REI-883).
test.use({ viewport: { width: 1440, height: 900 }, isMobile: false, hasTouch: false });

// REI-897: o selo de Expedições conta os prazos de hoje ou, sem nenhum, os dos próximos 5 dias.
const counts = { today: 0, soon: 0 };
const replies: Replies = {
  ...signedIn,
  'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: [...authorization.permissions, 'process.read'] } },
  'GET /workspaces/all/tasks': () => ({ status: 200, body: { ...list, total: counts.soon, quickCounts: { ...list.quickCounts, dueToday: counts.today } } }),
};
const item = (page: Page) => page.getByRole('navigation', { name: 'Navegação principal' }).getByRole('button', { name: 'Expedições' });
const badge = (page: Page) => item(page).locator('.law-navigation__badge');

test('shows the deadlines of today, explains them and asks for the same numbers as the home card', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-22T14:00:00Z'));
  Object.assign(counts, { today: 3, soon: 8 });
  const calls = await mockApi(page, replies);
  await page.goto('/processos');
  await expect(badge(page)).toHaveText('3');
  await expect(item(page)).toHaveAccessibleName('Expedições');
  await expect(item(page)).toHaveAccessibleDescription('3 prazos vencem hoje');
  await item(page).hover();
  await expect(page.getByRole('tooltip')).toHaveText('3 prazos vencem hoje');
  // A dica abre ao lado do menu, sem cobrir os itens vizinhos.
  const panel = (await page.getByRole('navigation', { name: 'Navegação principal' }).boundingBox())!;
  await expect.poll(async () => (await page.getByRole('tooltip').boundingBox())!.x).toBeGreaterThanOrEqual(panel.x + panel.width);
  expect(calls.filter((call) => call.key === 'GET /workspaces/all/tasks').map((call) => call.query)).toEqual(['?open=true&dueFrom=2026-12-22&dueTo=2026-12-27&pageSize=1']);
});

test('falls back to the next days, caps the number and hides zero', async ({ page }) => {
  Object.assign(counts, { today: 0, soon: 5 });
  await mockApi(page, replies);
  await page.goto('/processos');
  await expect(badge(page)).toHaveText('5');
  await expect(badge(page)).toHaveClass(/--soon/);
  await expect(item(page)).toHaveAccessibleDescription('5 prazos vencem nos próximos 5 dias');
  counts.soon = 140;
  await page.reload();
  await expect(badge(page)).toHaveText('99+');
  counts.soon = 0;
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(badge(page)).toHaveCount(0);
});

test('pulses once when the number grows, not when it falls', async ({ page }) => {
  await page.clock.install();
  Object.assign(counts, { today: 2, soon: 2 });
  await mockApi(page, replies);
  await page.goto('/processos');
  await expect(badge(page)).toHaveText('2');
  const ring = badge(page).locator('.law-navigation__ring');
  await expect(ring).toHaveCount(0);
  counts.today = 4;
  await page.clock.runFor(61_000);
  await expect(badge(page)).toContainText('4');
  await expect(ring).toHaveCount(1);
  await ring.evaluate((element) => { element.dataset.first = 'yes'; });
  counts.today = 1;
  await page.clock.runFor(61_000);
  await expect(badge(page)).toContainText('1');
  await expect(ring).toHaveAttribute('data-first', 'yes');
});

test('has no badge without the permission to read tasks, and none when the reading fails', async ({ page }) => {
  Object.assign(counts, { today: 3, soon: 3 });
  const calls = await mockApi(page, { ...replies, 'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: ['process.read', 'person.read'] } } });
  await page.goto('/processos');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  expect(calls.some((call) => call.key === 'GET /workspaces/all/tasks')).toBe(false);
  await mockApi(page, { ...replies, 'GET /workspaces/all/tasks': { status: 403, body: { error: 'forbidden' } } });
  await page.reload();
  await expect(item(page)).toBeVisible();
  await expect(badge(page)).toHaveCount(0);
});

for (const theme of ['light', 'dark'] as const) {
  test(`keeps the badge readable, ${theme} theme`, async ({ page }) => {
    await installRgb(page);
    await page.addInitScript((value) => localStorage.setItem('fokus-law.theme', value), theme);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await mockApi(page, replies);
    for (const state of [{ today: 7, soon: 9 }, { today: 0, soon: 9 }]) {
      Object.assign(counts, state);
      for (const path of ['/processos', '/expedicoes/tarefas']) {
        await page.goto(path);
        await expect(badge(page)).toHaveText(String(state.today || state.soon));
        const results = await worstContrast(page, page.getByRole('navigation', { name: 'Navegação principal' }));
        expect(results.map((text) => text.text)).toContain(String(state.today || state.soon));
        expect(results.filter((text) => text.ratio < 4.5)).toEqual([]);
      }
    }
  });
}
