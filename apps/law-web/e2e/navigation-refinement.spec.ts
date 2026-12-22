import { expect, test } from '@playwright/test';
import { authorization, mockApi, preferences, session, signedIn, type Replies } from './support';
import { installRgb } from './contrast';

const dockReplies: Replies = {
  ...signedIn,
  'GET /auth/authorization': {
    status: 200,
    body: { ...authorization, permissions: [...authorization.permissions, 'process.read'] },
  },
  'GET /me/view-preferences/central': {
    status: 200,
    body: {
      version: 2,
      widgets: [
        { id: 'mine', visible: true, x: 0, y: 0, w: 3, h: 2 },
        { id: 'overdue', visible: true, x: 3, y: 0, w: 3, h: 2 },
        { id: 'dueToday', visible: true, x: 6, y: 0, w: 3, h: 2 },
        { id: 'pendingConfirmation', visible: true, x: 9, y: 0, w: 3, h: 2 },
        { id: 'deadlines', visible: true, x: 0, y: 2, w: 8, h: 6 },
        { id: 'pendencies', visible: true, x: 8, y: 2, w: 4, h: 4 },
        { id: 'expeditions', visible: true, x: 8, y: 6, w: 4, h: 2 },
      ],
    },
  },
  'PUT /me/view-preferences/central': { status: 204 },
  'GET /processes': { status: 200, body: { processes: [] } },
  'GET /workspaces/space/analytics/report': {
    status: 200,
    body: {
      dimension: 'stage',
      period: { createdFrom: null, createdTo: null },
      generatedAt: '2026-12-08T12:00:00.000Z',
      dueSoonDays: 3,
      minimumGroupSize: 3,
      totals: null,
      groups: [],
    },
  },
  'GET /me/view-preferences/analytics': {
    status: 200,
    body: {
      dimension: 'stage',
      widgets: [
        { id: 'indicators', visible: true },
        { id: 'breakdown', visible: true },
        { id: 'share', visible: true },
        { id: 'trend', visible: true },
        { id: 'table', visible: true },
      ],
    },
  },
  'PUT /me/view-preferences/analytics': { status: 204 },
};


test('the menu opens one module by keyboard and marks the current page', async ({ page }) => {
  await mockApi(page, dockReplies);
  await page.goto('/tasks');
  await expect(page).toHaveURL(/\/expedicoes\/tarefas$/);
  await expect(page.getByRole('heading', { name: 'Gestão de Expedições' })).toBeVisible();
  const nav = page.getByRole('navigation', { name: 'Navegação principal' });
  await expect(nav).toContainText('Expedições');
  await expect(nav.getByRole('link', { name: 'Tarefas e expedições' })).toHaveAttribute('aria-current', 'page');
  await expect(nav.getByRole('link', { name: 'Painel' })).not.toHaveAttribute('aria-current', 'page');

  await nav.getByRole('button', { name: 'Processos' }).focus();
  await page.keyboard.press('Enter');
  await expect(nav.getByRole('button', { name: 'Expedições' })).toHaveAttribute('aria-expanded', 'false');
  await expect(nav.getByRole('button', { name: 'Processos' })).toHaveAttribute('aria-expanded', 'true');
  await nav.getByRole('link', { name: 'Painel', exact: true }).click();
  await expect(page).toHaveURL(/\/processos$/);
  await expect(nav).toContainText('Processos');
  await expect(nav.getByRole('link', { name: 'Painel' })).toHaveAttribute('aria-current', 'page');
  await expect(nav.getByRole('button', { name: 'Processos' })).toHaveClass(/is-active/);
});

test('keeps the active page visible when sidebar animations are disabled', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await mockApi(page, dockReplies);
  await page.goto('/tasks');
  const nav = page.getByRole('navigation', { name: 'Navegação principal' });
  const current = nav.getByRole('link', { name: 'Tarefas e expedições' });
  await expect(current).toHaveAttribute('aria-current', 'page');
  const animations = () => nav.evaluate((element) => element.getAnimations({ subtree: true })
    .filter((item): item is CSSAnimation => item instanceof CSSAnimation)
    .map((item) => item.animationName));
  expect(await animations()).toEqual(expect.arrayContaining(['law-menu-light', 'law-menu-glint']));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect.poll(animations).toEqual([]);
  await expect(current).toHaveAttribute('aria-current', 'page');
  await expect(current).toHaveCSS('background-image', /^linear-gradient/);
});

test('old addresses move permanently to the module routes and keep the query', async ({ page }) => {
  await mockApi(page, dockReplies);
  for (const [from, to] of [['/central', '/expedicoes'], ['/analytics', '/expedicoes/relatorios'], ['/processes?cnj=1', '/processos/acervo?cnj=1'], ['/processos/lista?cnj=1', '/processos/acervo?cnj=1'], ['/settings/permissions', '/sistema/usuarios'], ['/audit', '/sistema/auditoria']] as const) {
    const response = await page.request.get(from, { maxRedirects: 0 });
    expect(response.status()).toBe(308);
    expect(response.headers().location).toBe(to);
  }
  // Gestão do Sistema não tem Painel (REI-712): o endereço do módulo leva a Usuários, sem ser permanente.
  const moduleRoute = await page.request.get('/sistema', { maxRedirects: 0 });
  expect(moduleRoute.status()).toBe(307);
  expect(moduleRoute.headers().location).toBe('/sistema/usuarios');
});

test('the bottom shortcut bar is absent on every screen', async ({ page }) => {
  await mockApi(page, dockReplies);
  for (const path of ['/tasks', '/central']) {
    await page.goto(path);
    await expect(page.getByRole('navigation', { name: 'Navegação principal' })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Atalhos de navegação' })).toHaveCount(0);
  }
});

test('mobile menu closes on Escape, returns focus and does not overflow the viewport', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await mockApi(page, signedIn);
  await page.goto('/tasks');
  const open = page.getByRole('button', { name: 'Abrir menu de navegação' });
  await open.click();
  const dialog = page.getByRole('dialog', { name: 'Navegação' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Fechar' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();
  await expect(open).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);

  await open.click();
  const account = dialog.getByRole('button', { name: 'Menu da sua conta' });
  await account.click();
  await expect(dialog.getByRole('link', { name: 'Minhas sessões' })).toBeInViewport();
  await dialog.getByRole('link', { name: 'Minhas sessões' }).click();
  await expect(dialog).not.toBeVisible();
  await expect(page).toHaveURL(/\/minhas-sessoes$/);
});

for (const theme of ['light', 'dark'] as const) {
  test(`module menu text contrast on the ${theme} theme`, async ({ page }) => {
    await mockApi(page, {
      ...signedIn,
      'GET /auth/session': () => ({ status: 200, body: session, hold: new Promise((resolve) => setTimeout(resolve, theme === 'light' ? 600 : 150)) }),
      'GET /me/view-preferences/tasks': { status: 200, body: preferences },
    });
    await installRgb(page);
    await page.addInitScript((choice) => localStorage.setItem('fokus-law.theme', choice), theme);
    await page.goto('/tasks');
    await expect(page.locator('html')).toHaveAttribute('data-law-theme', theme);

    function ratio(foreground: string, background: string): number {
      const rgb = (value: string) => {
        const parts = value.match(/[\d.]+/g)?.map(Number) ?? [];
        if (parts.length < 3 || (parts.length > 3 && parts[3] !== 1)) throw new Error(`Expected opaque RGB color: ${value}`);
        return parts.slice(0, 3);
      };
      const luminance = (color: number[]) => color.map((value) => {
        const channel = value / 255;
        return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
      }).reduce((sum, channel, index) => sum + channel * [0.2126, 0.7152, 0.0722][index]!, 0);
      const [a, b] = [luminance(rgb(foreground)), luminance(rgb(background))];
      return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    }

    // Brand and module labels must remain legible on the sidebar in both themes.
    const labels = page.locator('.law-navigation__brand, .law-navigation__module:not([aria-disabled=true])');
    await expect(labels.nth(1)).toBeVisible();
    const colors = await labels.evaluateAll((items) => items.map((item) => window.lawRgb(getComputedStyle(item).color)));
    colors.forEach((fg) => expect(ratio(fg, 'rgb(40, 19, 51)')).toBeGreaterThanOrEqual(4.5));

    await page.setViewportSize({ width: 375, height: 800 });
    await page.getByRole('button', { name: 'Abrir menu de navegação' }).click();
    await expect(page.getByRole('dialog', { name: 'Navegação' }).locator('.module-panel__link').first()).toBeVisible();
    const mobile = await page.getByRole('navigation', { name: 'Navegação móvel' }).locator('.law-navigation__brand, .law-navigation__module:not([aria-disabled=true])').evaluateAll((items) => items.map((item) => window.lawRgb(getComputedStyle(item).color)));
    expect(mobile.length).toBeGreaterThan(4);
    mobile.forEach((fg) => expect(ratio(fg, 'rgb(40, 19, 51)')).toBeGreaterThanOrEqual(4.5));
  });
}


test('embedded mobile navigation remains vertical and clear of the host header', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockApi(page, {
    ...signedIn,
    'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: [...authorization.permissions, 'work.catalog.manage', 'process.catalog.manage', 'audit.read'] } },
  });
  await page.route('http://127.0.0.1:3400/__host-fixture', (route) => route.fulfill({
    status: 200, contentType: 'text/html; charset=utf-8', body: `<!doctype html><html lang="pt-BR"><body style="margin:0">
      <div data-testid="host-bar" style="position:fixed;z-index:10;top:8px;left:8px;right:8px;height:56px;background:#222">Barra do site</div>
      <iframe title="Piloto sintético" referrerpolicy="no-referrer" src="http://127.0.0.1:3400/tasks" style="position:fixed;inset:0;border:0;width:100%;height:100%"></iframe>
      </body></html>`,
  }));
  await page.goto('http://127.0.0.1:3400/__host-fixture');
  const pilot = page.frameLocator('iframe[title="Piloto sintético"]');
  await expect(pilot.getByRole('heading', { name: 'Gestão de Expedições' })).toBeVisible();
  const open = pilot.getByRole('button', { name: 'Abrir menu de navegação' });
  const hostBar = await page.getByTestId('host-bar').boundingBox();
  const trigger = await open.boundingBox();
  expect(trigger!.y).toBeGreaterThanOrEqual(hostBar!.y + hostBar!.height);
  await open.click();
  const dialog = pilot.getByRole('dialog', { name: 'Navegação' });
  await expect(dialog).toHaveAttribute('data-embedded', 'true');
  const close = dialog.getByRole('button', { name: 'Fechar' });
  await expect(close).toBeVisible();
  const barBox = await page.getByTestId('host-bar').boundingBox();
  const closeBox = await close.boundingBox();
  expect(barBox).not.toBeNull();
  expect(closeBox).not.toBeNull();
  expect(closeBox!.y).toBeGreaterThanOrEqual(barBox!.y + barBox!.height);
  // Cada módulo abre separadamente; todos os destinos continuam acessíveis no diálogo.
  let linksSeen = 0;
  for (const trigger of await dialog.locator('.law-navigation__module').all()) {
    if (await trigger.getAttribute('aria-expanded') !== 'true') await trigger.click();
    linksSeen += await dialog.locator('.module-panel__link').count();
    for (const list of await dialog.locator('.module-panel__list').all()) {
      await expect(list).toHaveCSS('display', 'grid');
      expect(await list.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      const links = list.locator('a');
      for (let i = 0; i < await links.count(); i++) {
        await links.nth(i).scrollIntoViewIfNeeded();
        await expect(links.nth(i)).toBeVisible();
      }
    }
  }
  expect(linksSeen).toBe(30);
  await expect(close).toBeInViewport();
  await close.click();
  await expect(dialog).not.toBeVisible();
  await expect(open).toBeFocused();
  await open.click();
  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();
  await expect(open).toBeFocused();
});

test('standalone mobile menu does not reserve the embedded header offset', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockApi(page, signedIn);
  await page.goto('/tasks');
  await page.getByRole('button', { name: 'Abrir menu de navegação' }).click();
  const dialog = page.getByRole('dialog', { name: 'Navegação' });
  await expect(dialog).toHaveAttribute('data-embedded', 'false');
  const box = await dialog.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.y).toBeLessThan(64);
  await expect(dialog.locator('.module-panel__list').first()).toHaveCSS('display', 'grid');
});

test('the mobile drawer keeps its close button and profile in view while the module list scrolls', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await mockApi(page, dockReplies);
  await page.goto('/tasks');
  const open = page.getByRole('button', { name: 'Abrir menu de navegação' });
  await open.click();
  const dialog = page.getByRole('dialog', { name: 'Navegação' });
  const profile = dialog.getByRole('group', { name: 'Sua sessão' });
  const close = dialog.getByRole('button', { name: 'Fechar' });

  expect(await dialog.boundingBox()).toMatchObject({ x: 12, width: 296 });
  await expect(profile).toBeInViewport({ ratio: 1 });
  const before = await profile.boundingBox();
  await dialog.getByRole('button', { name: 'Antigo', exact: true }).click();
  const lastLink = dialog.locator('.module-panel__link').last();
  await lastLink.scrollIntoViewIfNeeded();
  await expect(lastLink).toBeInViewport({ ratio: 1 });
  expect(await profile.boundingBox()).toEqual(before);
  await expect(close).toBeInViewport({ ratio: 1 });

  await page.mouse.click(4, 4);
  await expect(dialog).not.toBeVisible();
  await expect(open).toBeFocused();
  await page.setViewportSize({ width: 767, height: 568 });
  await open.click();
  await expect(dialog).toBeVisible();
  await page.setViewportSize({ width: 1024, height: 768 });
  await expect(dialog).not.toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Navegação principal' })).toBeVisible();
});


test('iframe from another identified host does not reserve the host bar offset', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockApi(page, signedIn);
  await page.route('http://127.0.0.1:3400/__other-host', (route) => route.fulfill({
    status: 200, contentType: 'text/html; charset=utf-8', body: '<iframe title="Outro host" src="/tasks" style="position:fixed;inset:0;border:0;width:100%;height:100%"></iframe>',
  }));
  await page.goto('http://127.0.0.1:3400/__other-host');
  const pilot = page.frameLocator('iframe[title="Outro host"]');
  const open = pilot.getByRole('button', { name: 'Abrir menu de navegação' });
  await expect(open).toBeVisible();
  await expect(pilot.locator('.law-app-shell')).toHaveAttribute('data-legacy-host', 'false');
  const box = await open.boundingBox();
  expect(box!.y).toBeLessThan(64);
  await open.click();
  const dialog = pilot.getByRole('dialog', { name: 'Navegação' });
  await expect(dialog).toHaveAttribute('data-embedded', 'false');
  expect((await dialog.boundingBox())!.y).toBeLessThan(64);
});


for (const { width, top, height } of [{ width: 767, top: 8, height: 56 }, { width: 1280, top: 16, height: 64 }]) {
  test(`embedded shell clears the host header at ${width}px, standalone stays in place`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await mockApi(page, signedIn);
    await page.route('http://127.0.0.1:3400/__size-host', (route) => route.fulfill({
      status: 200, contentType: 'text/html; charset=utf-8', body: `<!doctype html><html><body style="margin:0">
        <div data-testid="host-bar" style="position:fixed;z-index:10;top:${top}px;left:8px;right:8px;height:${height}px;background:#222">Barra do site</div>
        <iframe title="Piloto" referrerpolicy="no-referrer" src="/tasks" style="position:fixed;inset:0;border:0;width:100%;height:100%"></iframe>
      </body></html>`,
    }));
    await page.goto('http://127.0.0.1:3400/__size-host');
    const pilot = page.frameLocator('iframe[title="Piloto"]');
    await expect(pilot.locator('.law-app-shell')).toHaveAttribute('data-legacy-host', 'true');
    const bar = await page.getByTestId('host-bar').boundingBox();
    if (width < 768) {
      const brand = pilot.getByRole('link', { name: 'Fokus Law, início' });
      await expect(brand).toBeVisible();
      const brandBox = await brand.boundingBox();
      expect(brandBox!.y).toBeGreaterThanOrEqual(bar!.y + bar!.height);
      await brand.click();
      await expect(pilot.getByRole('heading', { name: /^(Bom dia|Boa tarde|Boa noite)/, level: 1 })).toBeVisible();
    } else {
      await expect(pilot.locator('.app-topbar')).toBeHidden();
      const session = pilot.locator('.app-topbar').getByRole('group', { name: 'Sua sessão' });
      await expect(session).toBeVisible();
      const sessionBox = await session.boundingBox();
      expect(sessionBox!.y).toBeGreaterThanOrEqual(bar!.y + bar!.height);
      await expect(pilot.getByRole('heading', { name: 'Gestão de Expedições' })).toBeVisible();
      const sidebar = await pilot.locator('.app-sidebar').boundingBox();
      expect(sidebar!.y).toBeGreaterThanOrEqual(bar!.y + bar!.height);
    }

    await page.goto('/tasks');
    await expect(page.locator('.law-app-shell')).toHaveAttribute('data-legacy-host', 'false');
    const standaloneBar = await page.locator('.app-topbar').boundingBox();
    expect(standaloneBar!.y).toBeLessThan(16);
  });
}
