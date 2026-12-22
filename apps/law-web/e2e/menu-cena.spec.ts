import { expect, test, type Page } from '@playwright/test';
import { installRgb, worstContrast } from './contrast';
import { list, mockApi, signedIn, type Replies } from './support';

// O menu lateral só existe em tela larga: o mesmo computador em qualquer combinação do test:e2e:cross (REI-883).
test.use({ viewport: { width: 1440, height: 900 }, isMobile: false, hasTouch: false });

// REI-881: fumaça, partículas, brilho sob o painel e o divisor com LEDs, só no tema escuro.
const replies: Replies = { ...signedIn, 'GET /workspaces/all/tasks': { status: 200, body: list } };
const scene = (page: Page) => page.locator('.nav-scene');

async function open(page: Page, theme: 'light' | 'dark', motion: 'reduce' | 'no-preference' = 'no-preference', path = '/expedicoes/tarefas') {
  await page.addInitScript((value) => localStorage.setItem('fokus-law.theme', value), theme);
  await page.emulateMedia({ reducedMotion: motion });
  await mockApi(page, replies);
  await page.goto(path);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
}
/** Quantos pontos de luz há em cada margem do painel, e o retrato deles. */
const dust = (page: Page) => scene(page).locator('canvas').evaluateAll((canvases) => (canvases as HTMLCanvasElement[]).map((canvas) => {
  const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
  let lit = 0;
  let mark = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i]! > 20) { lit += 1; mark = (mark * 31 + i) % 1_000_003; }
  return { lit, mark };
}));
const poses = (page: Page) => page.evaluate(() => ['.nav-scene__smoke span', '.nav-scene__smoke', '.nav-scene__floor'].map((name) => getComputedStyle(document.querySelector(name)!).transform)
  .concat(getComputedStyle(document.querySelector('.app-sidebar .law-navigation__footer')!, '::before').transform));

test('surrounds the menu with moving smoke, dust and light in the dark, out of reach of the pointer and of screen readers', async ({ page }) => {
  await open(page, 'dark');
  await expect(scene(page)).toBeVisible();
  await expect(scene(page)).toHaveAttribute('aria-hidden', 'true');
  await expect(scene(page)).toHaveCSS('pointer-events', 'none');
  await expect(scene(page).locator('a, button, [tabindex]')).toHaveCount(0);
  await expect.poll(async () => (await dust(page)).every(({ lit }) => lit > 0)).toBe(true);
  const [before, sparks] = [await poses(page), await dust(page)];
  await expect.poll(async () => { const now = await poses(page); return now.every((pose, index) => pose !== before[index]); }).toBe(true);
  expect(await dust(page)).not.toEqual(sparks);
});

test('has no scene in the light theme and brings it back with the dark one', async ({ page }) => {
  await open(page, 'light');
  await expect(scene(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Mudar para o tema escuro' }).click();
  await expect(scene(page)).toBeVisible();
  await page.getByRole('button', { name: 'Mudar para o tema claro' }).click();
  await expect(scene(page)).toHaveCount(0);
});

test('keeps the smoke still, the dust away and the divider light in the middle when less motion is asked', async ({ page }) => {
  await open(page, 'dark', 'reduce');
  await expect(scene(page)).toBeVisible();
  const before = await poses(page);
  await page.mouse.move(1200, 500);
  await page.waitForTimeout(500);
  expect(await poses(page)).toEqual(before);
  expect(before[3]).toBe('none');
  expect((await dust(page)).every(({ lit }) => lit === 0)).toBe(true);
});

test('follows the rail and leaves with the menu on a narrow screen', async ({ page }) => {
  await open(page, 'dark');
  const right = scene(page).locator('canvas').last();
  await expect.poll(async () => (await right.boundingBox())?.x).toBe(316);
  await page.getByRole('button', { name: 'Recolher menu' }).click();
  await expect.poll(async () => (await right.boundingBox())?.x).toBe(108);
  await page.setViewportSize({ width: 600, height: 800 });
  await expect(scene(page)).toBeHidden();
});

test('takes no contrast from the content beside the menu', async ({ page }) => {
  await installRgb(page);
  await open(page, 'dark', 'reduce', '/');
  await page.waitForLoadState('networkidle');
  const main = page.locator('.app-column');
  const poor = async () => (await worstContrast(page, main, '.app-column')).filter(({ ratio }) => ratio < 4.5).map(({ text }) => text);
  const hide = await page.addStyleTag({ content: '.nav-scene { visibility: hidden; }' });
  await expect.poll(poor, 'a tela sem a cena já é legível').toEqual([]);
  await hide.evaluate((element) => (element as HTMLStyleElement).remove());
  expect(await poor()).toEqual([]);
  // O rodapé fica ao lado do brilho sob o painel: as páginas altas o levam para o fim da rolagem.
  await page.locator('.app-footer').scrollIntoViewIfNeeded();
  expect(await poor()).toEqual([]);
});
