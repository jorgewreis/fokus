import { expect, test, type Page } from '@playwright/test';
import { authorization, mockApi, signedIn, type Replies } from './support';

// O menu lateral só existe em tela larga: o mesmo computador em qualquer combinação do test:e2e:cross (REI-883).
test.use({ viewport: { width: 1440, height: 900 }, isMobile: false, hasTouch: false });

// REI-878: inclinação pela distância do ponteiro e luz viva, só no tema escuro.
const replies: Replies = {
  ...signedIn,
  'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: [...authorization.permissions, 'process.read', 'person.read'] } },
};
const menu = (page: Page) => page.getByRole('navigation', { name: 'Navegação principal' });

async function open(page: Page, theme: 'light' | 'dark', motion: 'reduce' | 'no-preference' = 'no-preference') {
  await page.emulateMedia({ reducedMotion: motion });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript((value) => localStorage.setItem('fokus-law.theme', value), theme);
  await mockApi(page, replies);
  await page.goto('/expedicoes/tarefas');
  await expect(menu(page).getByRole('button', { name: 'Expedições' })).toBeVisible();
}

/** Ângulos escritos pelo motor; zero quando não há transformação. */
const tilt = (page: Page) => menu(page).evaluate((element) => {
  const [x, y] = ['rotateX', 'rotateY'].map((name) => Number(new RegExp(`${name}\\((-?[\\d.]+)deg\\)`).exec(element.style.transform)?.[1] ?? 0));
  return { x: x!, y: y! };
});
const light = (page: Page) => menu(page).evaluate((element) => [
  element.querySelector<HTMLElement>('.law-navigation__shine span')!.style.transform,
  element.querySelector<HTMLElement>('.law-navigation__rim')!.style.getPropertyValue('--nav-angle'),
].join(' '));

test('leans away from a far pointer, with the left edge in front, and flattens as it comes near', async ({ page }) => {
  await open(page, 'dark');
  await page.mouse.move(1430, 20);
  await expect.poll(async () => (await tilt(page)).y, { timeout: 15_000 }).toBeCloseTo(16, 1);
  await expect.poll(async () => (await tilt(page)).x).toBeCloseTo(3, 1);
  // A borda direita recua para 91% a 95% da altura da esquerda, e o painel não invade o conteúdo.
  const shape = await menu(page).evaluate((element) => {
    const matrix = new DOMMatrix(getComputedStyle(element).transform);
    const { offsetWidth: width, offsetHeight: height } = element as HTMLElement;
    // A origem é o meio da borda esquerda (transform-origin: 0 50%).
    const at = (x: number, y: number) => { const point = matrix.transformPoint(new DOMPoint(x, y)); return { x: point.x / point.w, y: point.y / point.w }; };
    const side = (x: number) => at(x, height / 2).y - at(x, -height / 2).y;
    return { ratio: side(width) / side(0), right: Math.max(at(width, height / 2).x, at(width, -height / 2).x), width };
  });
  expect(shape.ratio).toBeGreaterThan(0.91);
  expect(shape.ratio).toBeLessThan(0.95);
  expect(shape.right).toBeLessThan(shape.width);

  let previous = 16.1;
  for (const x of [700, 560, 460]) {
    await page.mouse.move(x, 450);
    await expect.poll(async () => { const a = (await tilt(page)).y; await page.waitForTimeout(120); return Math.abs(a - (await tilt(page)).y); }).toBeLessThan(0.02);
    const { y } = await tilt(page);
    expect(y).toBeLessThan(previous);
    expect(y).toBeGreaterThan(0);
    previous = y;
  }
  await page.mouse.move(380, 450);
  await expect.poll(() => menu(page).evaluate((element) => getComputedStyle(element).transform)).toBe('none');
});

test('stays flat while the keyboard is in the menu or the account list is open', async ({ page }) => {
  await open(page, 'dark');
  await page.mouse.move(1430, 450);
  await expect.poll(async () => (await tilt(page)).y).toBeGreaterThan(15);
  await menu(page).getByRole('link', { name: 'Início', exact: true }).focus();
  await page.keyboard.press('Tab');
  await expect.poll(() => tilt(page)).toEqual({ x: 0, y: 0 });
  await page.getByRole('main').focus();
  await expect.poll(async () => (await tilt(page)).y).toBeGreaterThan(15);
  await menu(page).getByRole('button', { name: 'Menu da sua conta' }).evaluate((element: HTMLElement) => element.click());
  await expect.poll(() => tilt(page)).toEqual({ x: 0, y: 0 });
});

test('keeps the light moving by itself and brings it under the pointer', async ({ page }) => {
  await open(page, 'dark');
  const first = await light(page);
  await expect.poll(() => light(page)).not.toBe(first);
  const box = (await menu(page).boundingBox())!;
  await page.mouse.move(box.x + 200, box.y + 600);
  await expect.poll(() => menu(page).locator('.law-navigation__shine span').evaluate((element) => {
    const [x, y] = /translate\(([\d.]+)px, ([\d.]+)px\)/.exec((element as HTMLElement).style.transform)!.slice(1).map(Number);
    return Math.hypot(x! - 200, y! - 600);
  })).toBeLessThan(12);
});

test('is flat and still on the light theme, and leans again on the dark one without a reload', async ({ page }) => {
  await open(page, 'light');
  await page.mouse.move(1430, 450);
  // A luz termina de ir até o ponteiro e para: dois momentos seguidos iguais.
  await expect.poll(async () => { const before = await light(page); await page.waitForTimeout(400); return (await light(page)) === before; }).toBe(true);
  expect(await tilt(page)).toEqual({ x: 0, y: 0 });
  await page.getByRole('button', { name: 'Mudar para o tema escuro' }).click();
  await page.mouse.move(1430, 450);
  await expect.poll(async () => (await tilt(page)).y).toBeGreaterThan(15);
  await page.getByRole('button', { name: 'Mudar para o tema claro' }).click();
  await expect.poll(() => tilt(page)).toEqual({ x: 0, y: 0 });
});

test('neither leans nor drifts when less motion is asked, but the light still answers the pointer', async ({ page }) => {
  await open(page, 'dark', 'reduce');
  await page.mouse.move(1430, 450);
  await expect.poll(() => light(page)).toContain('deg');
  const far = await light(page);
  await page.waitForTimeout(500);
  expect(await light(page)).toBe(far);
  expect(await tilt(page)).toEqual({ x: 0, y: 0 });
  await page.mouse.move(200, 500);
  await expect.poll(() => light(page)).not.toBe(far);
});

test('measures the panel only when it changes, never per frame', async ({ page }) => {
  await open(page, 'dark');
  await page.mouse.move(900, 450);
  await page.waitForTimeout(1000);
  const reads = await menu(page).evaluate(async (element) => {
    let count = 0;
    const original = element.getBoundingClientRect.bind(element);
    element.getBoundingClientRect = () => { count += 1; return original(); };
    await new Promise((resolve) => { setTimeout(resolve, 800); });
    return count;
  });
  expect(reads).toBe(0);
});
