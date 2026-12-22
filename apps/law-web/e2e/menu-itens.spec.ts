import { expect, test, type Locator, type Page } from '@playwright/test';
import { installRgb, worstContrast } from './contrast';
import { authorization, mockApi, signedIn, type Replies } from './support';

// O menu lateral só existe em tela larga: o mesmo computador em qualquer combinação do test:e2e:cross (REI-883).
test.use({ viewport: { width: 1440, height: 900 }, isMobile: false, hasTouch: false });

// REI-879: estados dos itens do menu.
const replies: Replies = {
  ...signedIn,
  'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: [...authorization.permissions, 'process.read', 'person.read'] } },
};
const menu = (page: Page) => page.getByRole('navigation', { name: 'Navegação principal' });
const gap = async (pill: Locator, item: Locator) => Math.abs((await pill.boundingBox())!.y - (await item.boundingBox())!.y);

test('marks the current module with one pill and two lights at the same height', async ({ page }) => {
  await mockApi(page, replies);
  await page.goto('/expedicoes/tarefas');
  const nav = menu(page);
  const pill = nav.locator('.law-navigation__pill');
  await expect(pill).toHaveCount(1);
  await expect(nav.getByRole('button', { name: 'Expedições' }).locator('.law-navigation__pill')).toBeVisible();
  const lights = await pill.evaluate((element) => ['::before', '::after'].map((part) => {
    const style = getComputedStyle(element, part);
    return { top: style.top, width: style.width, x: element.getBoundingClientRect().x + 1 + parseFloat(style.left) };
  }));
  expect(lights[0]!.top).toBe(lights[1]!.top);
  expect(lights.map((light) => light.width)).toEqual(['4px', '4px']);
  // O LED de fora fica sobre a borda esquerda do painel, e a rolagem não o corta.
  const panel = (await nav.boundingBox())!;
  expect(Math.abs(lights[0]!.x + 2 - panel.x)).toBeLessThanOrEqual(3);
  expect((await nav.locator('.law-navigation__scroll').boundingBox())!.x).toBeLessThan(panel.x);
});

for (const motion of ['no-preference', 'reduce'] as const) {
  test(`takes the pill to the module of the new page, motion: ${motion}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: motion });
    await mockApi(page, replies);
    await page.goto('/expedicoes/tarefas');
    const nav = menu(page);
    const pill = nav.locator('.law-navigation__pill');
    // Abrir outro módulo empurra os itens: a pílula acompanha o item dela, sem atraso.
    await nav.getByRole('button', { name: 'Início' }).click();
    expect(await gap(pill, nav.getByRole('button', { name: 'Expedições' }))).toBeLessThan(1);
    await nav.getByRole('button', { name: 'Processos' }).click();
    await page.evaluate(() => {
      const seen: number[] = [];
      Object.assign(window, { pillTops: seen });
      const read = () => {
        const top = document.querySelector('.app-sidebar .law-navigation__pill')?.getBoundingClientRect().top;
        if (top !== undefined) seen.push(Math.round(top));
        requestAnimationFrame(read);
      };
      read();
    });
    await nav.getByRole('link', { name: 'Acervo' }).click();
    await expect(page).toHaveURL(/\/processos\/acervo$/);
    const target = nav.getByRole('button', { name: 'Processos' });
    await expect(target.locator('.law-navigation__pill')).toHaveCount(1);
    await expect.poll(() => gap(pill, target)).toBeLessThan(1);
    const between = async () => {
      const tops = await page.evaluate(() => (window as unknown as { pillTops: number[] }).pillTops);
      const [from, to] = [tops[0]!, tops.at(-1)!];
      return new Set(tops.filter((top) => top > Math.min(from, to) + 1 && top < Math.max(from, to) - 1)).size;
    };
    if (motion === 'reduce') expect(await between()).toBe(0);
    else await expect.poll(between).toBeGreaterThan(0);
  });
}

test('moves the light of an item with the pointer', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await mockApi(page, replies);
  await page.goto('/expedicoes/tarefas');
  const item = menu(page).getByRole('button', { name: 'Início' });
  const box = (await item.boundingBox())!;
  const beam = () => item.evaluate((element) => getComputedStyle(element).getPropertyValue('--hx'));
  await page.mouse.move(box.x + 40, box.y + 20);
  expect(await item.evaluate((element) => element.getAnimations().map((animation) => (animation as CSSAnimation).animationName))).toEqual(['law-nav-sweep']);
  expect(await beam()).toBe('40px');
  await page.mouse.move(box.x + 180, box.y + 20);
  expect(await beam()).toBe('180px');
});

for (const theme of ['light', 'dark'] as const) {
  test(`keeps the item under the pointer readable, ${theme} theme`, async ({ page }) => {
    await installRgb(page);
    await page.addInitScript((value) => localStorage.setItem('fokus-law.theme', value), theme);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await mockApi(page, replies);
    await page.goto('/expedicoes/tarefas');
    const nav = menu(page);
    for (const item of [nav.getByRole('button', { name: 'Expedições' }), nav.getByRole('button', { name: 'Pessoas' }), nav.getByRole('link', { name: 'Tarefas e expedições' }), nav.getByRole('link', { name: 'Quadro' })]) {
      await item.hover({ position: { x: 90, y: 20 } });
      const results = await worstContrast(page, nav);
      expect(results.map((text) => text.text)).toContain((await item.innerText()).trim().split('\n')[0]);
      expect(results.filter((text) => text.ratio < 4.5)).toEqual([]);
    }
  });
}

test('shows the keyboard focus and stops the lights when less motion is asked', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await mockApi(page, replies);
  await page.goto('/expedicoes/tarefas');
  const nav = menu(page);
  await nav.getByRole('button', { name: 'Início' }).focus();
  await page.keyboard.press('Tab');
  const item = nav.getByRole('button', { name: 'Expedições' });
  await expect(item).toBeFocused();
  await expect(item).toHaveCSS('outline-width', '2px');
  await expect(item).toHaveCSS('outline-style', 'solid');
  await nav.getByRole('button', { name: 'Pessoas' }).hover();
  expect(await nav.evaluate((element) => element.getAnimations({ subtree: true }).filter((animation) => animation instanceof CSSAnimation).length)).toBe(0);
});
