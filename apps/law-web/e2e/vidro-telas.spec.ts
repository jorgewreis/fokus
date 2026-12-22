import { expect, test, type Page } from '@playwright/test';
import { installRgb, worstContrast } from './contrast';
import { authorization, list, mockApi, signedIn, type Replies } from './support';

test.use({ viewport: { width: 1440, height: 1000 }, isMobile: false, hasTouch: false });

// O vidro e o neon do menu na barra superior, no painel e nos cartões, alinhados com ele e sobre um fundo só (pedido de 22/12/2026).
const replies: Replies = {
  ...signedIn,
  'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: [...authorization.permissions, 'process.read', 'person.read', 'audit.read', 'work.catalog.manage'] } },
  'GET /processes/summary': { status: 200, body: { total: 1300, withNews: 3, noSituation: 1, restricted: 2, recent: 12, situations: [{ label: 'Em andamento', value: 610 }, { label: 'Suspenso', value: 148 }], classes: [{ label: 'Ação Penal', value: 700 }], generatedAt: '2026-12-10T12:00:00.000Z' } },
  'GET /people/summary': { status: 200, body: { total: 4, natural: 3, legal: 1, recent: 2, generatedAt: '2026-12-10T12:00:00.000Z' } },
  'GET /workspaces/all/tasks': { status: 200, body: { ...list } },
};
const ROUTES = ['/', '/processos', '/pessoas', '/expedicoes', '/expedicoes/tarefas', '/expedicoes/relatorios', '/sistema/auditoria'];

async function open(page: Page, path: string, theme: 'light' | 'dark') {
  await page.addInitScript((value) => localStorage.setItem('fokus-law.theme', value), theme);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await mockApi(page, replies);
  await page.goto(path);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.waitForLoadState('networkidle');
}

for (const theme of ['light', 'dark'] as const) {
  test(`starts and ends on the lines of the menu, over a single background, ${theme} theme`, async ({ page }) => {
    const backgrounds = new Set<string>();
    for (const path of ROUTES) {
      await open(page, path, theme);
      const box = async (selector: string) => (await page.locator(selector).boundingBox())!;
      const [menu, bar, main] = [await box('.app-sidebar .law-navigation'), await box('.app-topbar'), await box('.app-main')];
      expect(bar.y, `${path}: topo`).toBeCloseTo(menu.y, 0);
      // Página que cabe na tela: a mesma base do menu. Página longa: a margem de baixo é a mesma, no fim da rolagem.
      const end = await page.evaluate(() => document.documentElement.scrollHeight);
      expect(Math.abs(end - (main.y + main.height) - (1000 - (menu.y + menu.height))), `${path}: base`).toBeLessThanOrEqual(1);
      backgrounds.add(await page.locator('.law-app-shell').evaluate((shell) => getComputedStyle(shell).backgroundImage));
      expect(await page.locator('.app-main').evaluate((element) => getComputedStyle(element).backgroundColor)).toBe('rgba(0, 0, 0, 0)');
    }
    expect(backgrounds.size).toBe(1);
  });

  for (const path of ROUTES) {
    test(`keeps the text over the glass readable on ${path}, ${theme} theme`, async ({ page }) => {
      await installRgb(page);
      await open(page, path, theme);
      const results = await worstContrast(page, page.locator('.app-column'), '.app-column');
      expect(results.length).toBeGreaterThan(5);
      expect(results.filter(({ ratio }) => ratio < 4.5)).toEqual([]);
    });
  }
}

test('gives the bar, the page panel and every card the neon outline', async ({ page }) => {
  await open(page, '/processos', 'light');
  const surfaces = page.locator('.app-column .law-glass');
  expect(await surfaces.count()).toBeGreaterThan(6);
  for (const surface of await surfaces.all()) {
    expect(await surface.evaluate((element) => getComputedStyle(element, '::after').backgroundImage)).toContain('gradient');
  }
});
