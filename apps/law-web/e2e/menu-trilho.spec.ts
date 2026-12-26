import { expect, test, type Page } from '@playwright/test';
import { installRgb, worstContrast } from './contrast';
import { authorization, list, mockApi, signedIn, type Replies } from './support';

// O menu lateral só existe em tela larga: o mesmo computador em qualquer combinação do test:e2e:cross (REI-883).
test.use({ viewport: { width: 1440, height: 900 }, isMobile: false, hasTouch: false });

// REI-880: recolher o menu num trilho de ícones pela esfera de vidro.
const replies: Replies = {
  ...signedIn,
  'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: [...authorization.permissions, 'process.read', 'person.read', 'profiles.read', 'audit.read', 'work.catalog.manage'] } },
  'GET /workspaces/all/tasks': { status: 200, body: { ...list, total: 3, quickCounts: { ...list.quickCounts, dueToday: 3 } } },
};
const menu = (page: Page) => page.getByRole('navigation', { name: 'Navegação principal' });
const width = async (page: Page) => Math.round((await menu(page).boundingBox())!.width);

async function open(page: Page, path = '/expedicoes/tarefas') {
  await page.setViewportSize({ width: 1280, height: 800 });
  await mockApi(page, replies);
  await page.goto(path);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
}

test('collapses, stays collapsed after a reload without a flash, and expands again', async ({ page }) => {
  await open(page);
  expect(await width(page)).toBe(296);
  const content = (await page.locator('#main-content').boundingBox())!.width;
  const collapse = page.getByRole('button', { name: 'Recolher menu' });
  await expect(collapse).toHaveAttribute('aria-expanded', 'true');
  await collapse.click();
  await expect.poll(() => width(page)).toBe(88);
  expect((await page.locator('#main-content').boundingBox())!.width).toBeCloseTo(content + 208, 0);
  const expand = page.getByRole('button', { name: 'Expandir menu' });
  await expect(expand).toHaveAttribute('aria-expanded', 'false');
  await expect(expand).toBeFocused();

  // O servidor já entrega o menu recolhido: nenhuma largura maior aparece ao recarregar.
  await page.addInitScript(() => {
    const seen: number[] = [];
    Object.assign(window, { navWidths: seen });
    const read = () => { const nav = document.querySelector('.app-sidebar .law-navigation'); if (nav) seen.push(nav.getBoundingClientRect().width); requestAnimationFrame(read); };
    read();
  });
  await page.reload();
  await expect(expand).toBeVisible();
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => Math.max(...(window as unknown as { navWidths: number[] }).navWidths))).toBeLessThanOrEqual(89);

  await expand.click();
  await expect.poll(() => width(page)).toBe(296);
  await expect(menu(page).getByRole('button', { name: 'Expedições' })).toHaveAttribute('aria-expanded', 'true');
  await page.reload();
  await expect(collapse).toBeVisible();
});

test('names every module of the rail and opens its pages beside it, by mouse and keyboard', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Recolher menu' }).click();
  await expect.poll(() => width(page)).toBe(88);
  const nav = menu(page);
  await expect(nav.getByRole('link', { name: 'Início', exact: true })).toBeInViewport({ ratio: 1 });
  for (const name of ['Expedições', 'Processos', 'Pessoas', 'Sistema']) await expect(nav.getByRole('button', { name, exact: true })).toBeInViewport({ ratio: 1 });
  await nav.getByRole('button', { name: 'Processos' }).hover();
  await expect(page.getByRole('tooltip')).toHaveText('Processos');
  await nav.getByRole('button', { name: 'Expedições' }).hover();
  await expect(page.getByRole('tooltip')).toHaveText('Expedições: 3 prazos vencem hoje');

  const processes = nav.getByRole('button', { name: 'Processos' });
  await processes.click();
  await expect(page.getByRole('tooltip')).toHaveCount(0);
  const link = nav.getByRole('link', { name: 'Acervo' });
  await expect(link).toBeInViewport({ ratio: 1 });
  const panel = (await nav.boundingBox())!;
  expect((await link.boundingBox())!.x).toBeGreaterThan(panel.x + panel.width);
  await page.getByRole('heading', { level: 1 }).click();
  await expect(link).toHaveCount(0);

  // Teclado: abre, Escape devolve o foco ao botão, e sair com Tab fecha.
  await processes.focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await expect(nav.getByRole('link', { name: 'Painel' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(link).toHaveCount(0);
  await expect(processes).toBeFocused();
  await page.keyboard.press('Enter');
  await nav.getByRole('link', { name: 'Acervo' }).focus();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(link).toHaveCount(0);

  await processes.click();
  await nav.getByRole('link', { name: 'Acervo' }).click();
  await expect(page).toHaveURL(/\/processos\/acervo$/);
  await expect(link).toHaveCount(0);
  await expect(processes.locator('.law-navigation__pill')).toBeVisible();
  expect(await width(page)).toBe(88);
});

test('keeps a tall list of pages and the account list inside the window', async ({ page }) => {
  await open(page);
  await page.setViewportSize({ width: 1280, height: 640 });
  await page.getByRole('button', { name: 'Recolher menu' }).click();
  await expect.poll(() => width(page)).toBe(88);
  const nav = menu(page);
  await nav.getByRole('button', { name: 'Sistema' }).click();
  const system = nav.locator('.law-navigation__panel:not([hidden])');
  await expect(system).toBeInViewport({ ratio: 1 });
  await expect(nav.getByRole('link', { name: 'Usuários' })).toBeInViewport({ ratio: 1 });
  await nav.getByRole('button', { name: 'Menu da sua conta' }).click();
  await expect(system).toHaveCount(0);
  await expect(nav.getByRole('link', { name: 'Minhas sessões' })).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('Escape');
  await expect(nav.getByRole('link', { name: 'Minhas sessões' })).toHaveCount(0);
});

test('never collapses the drawer of the phone', async ({ page }) => {
  await page.context().addCookies([{ name: 'law-nav', value: 'rail', url: 'http://127.0.0.1:3400' }]);
  await page.setViewportSize({ width: 390, height: 844 });
  await mockApi(page, replies);
  await page.goto('/expedicoes/tarefas');
  await page.getByRole('button', { name: 'Abrir menu de navegação' }).click();
  const drawer = page.getByRole('dialog', { name: 'Navegação' });
  await expect(drawer.getByRole('link', { name: 'Tarefas e expedições' })).toBeVisible();
  await expect(drawer.getByRole('button', { name: /menu$/ })).toHaveCount(0);
});

for (const theme of ['light', 'dark'] as const) {
  test(`keeps the panel beside the rail readable, ${theme} theme`, async ({ page }) => {
    await installRgb(page);
    await page.addInitScript((value) => localStorage.setItem('fokus-law.theme', value), theme);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.context().addCookies([{ name: 'law-nav', value: 'rail', url: 'http://127.0.0.1:3400' }]);
    await open(page);
    await menu(page).getByRole('button', { name: 'Expedições' }).click();
    const results = await worstContrast(page, menu(page).locator('.law-navigation__panel:not([hidden])'));
    expect(results.length).toBeGreaterThan(8);
    expect(results.filter((item) => item.ratio < 4.5)).toEqual([]);
  });
}
