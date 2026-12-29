import { expect, test, type Page } from '@playwright/test';
import { authorization, mockApi, signedIn, type Replies } from './support';

// O menu lateral só existe em tela larga: o mesmo computador em qualquer combinação do test:e2e:cross (REI-883).
test.use({ viewport: { width: 1440, height: 900 }, isMobile: false, hasTouch: false });

// REI-882: como o menu aparece, abre um módulo e vira gaveta no celular.
const replies: Replies = { ...signedIn, 'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: [...authorization.permissions, 'process.read', 'person.read'] } } };
type Started = { name: string; duration: number; target: string };
declare global { interface Window { started: Started[]; shifts: number } }

async function open(page: Page, theme: 'light' | 'dark', motion: 'reduce' | 'no-preference') {
  await page.addInitScript((value) => {
    localStorage.setItem('fokus-law.theme', value);
    window.started = [];
    window.shifts = 0;
    document.addEventListener('animationstart', (event) => {
      const target = event.target as Element;
      const animation = target.getAnimations().find((item) => (item as CSSAnimation).animationName === event.animationName);
      window.started.push({ name: event.animationName, duration: Number(animation?.effect?.getComputedTiming().duration ?? 0), target: target.className });
    }, true);
    try {
      new PerformanceObserver((list) => { for (const entry of list.getEntries()) { const shift = entry as unknown as { value: number; hadRecentInput: boolean }; if (!shift.hadRecentInput) window.shifts += shift.value; } }).observe({ type: 'layout-shift', buffered: true });
    } catch { /* só o Chromium mede */ }
  }, theme);
  await page.emulateMedia({ reducedMotion: motion });
  await mockApi(page, replies, true);
  await page.goto('/expedicoes/tarefas');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
}
const entries = (page: Page) => page.evaluate(() => window.started.filter(({ name }) => ['law-nav-enter', 'law-nav-item', 'law-nav-fade'].includes(name)));

for (const theme of ['light', 'dark'] as const) {
  test(`enters once in the session, the items one after the other, ${theme} theme`, async ({ page }) => {
    await open(page, theme, 'no-preference');
    await expect.poll(async () => (await entries(page)).filter(({ name }) => name === 'law-nav-item').length).toBeGreaterThan(3);
    const seen = await entries(page);
    expect(seen.filter(({ name }) => name === 'law-nav-enter')).toHaveLength(1);
    // O contorno acende junto, nos dois temas.
    expect(seen.filter(({ name }) => name === 'law-nav-fade')).toHaveLength(1);
    await expect(page.locator('html')).not.toHaveAttribute('data-nav-enter');
    const total = (await entries(page)).length;
    const nav = page.getByRole('navigation', { name: 'Navegação principal' });
    await nav.getByRole('button', { name: 'Processos' }).click();
    // A lista para de se mover antes do clique.
    await page.waitForTimeout(500);
    await nav.getByRole('link', { name: 'Acervo' }).click();
    await expect(page).toHaveURL(/\/processos\/acervo$/);
    expect(await entries(page)).toHaveLength(total);
    await page.reload();
    await expect(nav).toBeVisible();
    expect(await entries(page)).toEqual([]);
  });
}

test('only fades in, for up to 150 ms, when less motion is asked', async ({ page }) => {
  await open(page, 'dark', 'reduce');
  await expect.poll(async () => (await entries(page)).length).toBe(1);
  const [fade] = await entries(page);
  expect(fade).toMatchObject({ name: 'law-nav-fade', target: 'law-navigation' });
  expect(fade!.duration).toBeLessThanOrEqual(150);
});

test('opens and closes a module little by little, without moving the page', async ({ page }) => {
  await open(page, 'light', 'no-preference');
  await expect(page.locator('html')).not.toHaveAttribute('data-nav-enter');
  // O motor de animação chega depois da página (LazyMotion): clicar antes abre o módulo de uma vez, sem altura no meio.
  // Era a falha intermitente do Safari no CI, onde esse pedaço demora mais a carregar.
  await expect(page.locator('html')).toHaveAttribute('data-motion', 'ready');
  await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
  const nav = page.getByRole('navigation', { name: 'Navegação principal' });
  const processes = nav.getByRole('button', { name: 'Processos' });
  const place = async () => { const { x, y, width } = (await page.locator('#main-content').boundingBox())!; return { x, y, width }; };
  const main = await place();
  const heights = await page.evaluateHandle(() => {
    const seen: number[] = [];
    const read = () => { seen.push(document.querySelectorAll('.app-sidebar .law-navigation__pages').length ? Math.round([...document.querySelectorAll<HTMLElement>('.app-sidebar .law-navigation__pages')].at(-1)!.offsetHeight) : 0); requestAnimationFrame(read); };
    read();
    return seen;
  });
  await page.evaluate(() => { window.shifts = 0; });
  await processes.click();
  await expect(nav.getByRole('link', { name: 'Acervo' })).toBeVisible();
  await page.waitForTimeout(500);
  // Fechada, aberta e ao menos uma altura no meio, mesmo com poucos quadros.
  expect(new Set(await heights.jsonValue()).size).toBeGreaterThan(2);
  expect(await place()).toEqual(main);
  // O que conta para o CLS: deslocamento sem gesto da pessoa.
  expect(await page.evaluate(() => window.shifts)).toBe(0);
  await processes.click();
  await expect(nav.getByRole('link', { name: 'Acervo' })).toHaveCount(0);
});

test.describe('gaveta', () => {
  test.use({ viewport: { width: 390, height: 844 } });
  const drawer = (page: Page) => page.locator('#mobile-navigation');
  const trigger = (page: Page) => page.getByRole('button', { name: 'Abrir menu de navegação' });

  for (const motion of ['no-preference', 'reduce'] as const) {
    test(`leaves by the way it came before the dialog closes, motion: ${motion}`, async ({ page }) => {
      await open(page, 'dark', motion);
      const ways: Array<() => Promise<void>> = [
        () => page.getByRole('button', { name: 'Fechar', exact: true }).click(),
        () => page.keyboard.press('Escape'),
        () => page.mouse.click(385, 838),
      ];
      for (const leave of ways) {
        await trigger(page).click();
        await expect(page.getByRole('button', { name: 'Fechar', exact: true })).toBeFocused();
        await page.waitForTimeout(400);
        await page.evaluate(() => {
          window.started = [];
          const dialog = document.querySelector<HTMLDialogElement>('#mobile-navigation')!;
          // Em que ponto estava a saída quando o dialog fechou.
          dialog.dataset.log = '';
          dialog.close = () => { dialog.dataset.log = dialog.getAnimations()[0]?.playState ?? 'sem saída'; HTMLDialogElement.prototype.close.call(dialog); };
        });
        await leave();
        await expect(drawer(page)).toBeHidden();
        await expect(trigger(page)).toBeFocused();
        await expect(drawer(page)).toHaveAttribute('data-log', 'finished');
        const out = await page.evaluate(() => window.started.filter(({ name }) => name.startsWith('nav-drawer')));
        expect(out.map(({ name }) => name)).toEqual([motion === 'reduce' ? 'nav-drawer-out-fade' : 'nav-drawer-out']);
        if (motion === 'reduce') expect(out[0]!.duration).toBeLessThanOrEqual(150);
      }
    });
  }

  test('keeps the glass and the light under the finger, flat, and closes on the way to another page', async ({ page }) => {
    await open(page, 'dark', 'no-preference');
    await trigger(page).click();
    const nav = page.getByRole('navigation', { name: 'Navegação móvel' });
    await expect(nav.locator('.law-navigation__rim')).toBeVisible();
    await expect(nav.locator('.law-navigation__orb')).toHaveCount(0);
    await page.waitForTimeout(500);
    const spot = () => nav.locator('.law-navigation__shine span').evaluate((element) => new DOMMatrix(getComputedStyle(element).transform).m41);
    await page.mouse.move(60, 400);
    await expect.poll(spot).toBeLessThan(130);
    await page.mouse.move(340, 400);
    await expect.poll(spot).toBeGreaterThan(240);
    await expect(nav).toHaveCSS('transform', 'none');
    await nav.getByRole('button', { name: 'Processos' }).click();
    // A lista para de se mover antes do clique.
    await page.waitForTimeout(500);
    await nav.getByRole('link', { name: 'Acervo' }).click();
    await expect(page).toHaveURL(/\/processos\/acervo$/);
    await expect(drawer(page)).toBeHidden();
  });

  test('Escape closes the account list first, then the drawer', async ({ page }) => {
    await open(page, 'light', 'no-preference');
    await trigger(page).click();
    const account = drawer(page).getByRole('button', { name: 'Menu da sua conta' });
    await account.click();
    await expect(account).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('Escape');
    await expect(account).toHaveAttribute('aria-expanded', 'false');
    await page.waitForTimeout(400);
    await expect(drawer(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(drawer(page)).toBeHidden();
    await expect(trigger(page)).toBeFocused();
  });

  test('Escape closes a dialog opened over the drawer and leaves the drawer', async ({ page }) => {
    await open(page, 'light', 'no-preference');
    await trigger(page).click();
    await expect(page.getByRole('button', { name: 'Fechar', exact: true })).toBeFocused();
    const search = page.locator('dialog[open]:not(#mobile-navigation)');
    await page.keyboard.press('Control+k');
    await expect(search).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(search).toHaveCount(0);
    await page.waitForTimeout(400);
    await expect(drawer(page)).toBeVisible();
  });
});
