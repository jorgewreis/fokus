import { expect, test } from '@playwright/test';
import { authorization, mockApi, preferences, signedIn, type Replies } from './support';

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

const dockDestinations = [
  { shortcut: 'Atalho: Central', heading: 'Central' },
  { shortcut: 'Atalho: Gestão de Expedições', heading: 'Gestão de Expedições' },
  { shortcut: 'Atalho: Processos', heading: 'Processos' },
  { shortcut: 'Atalho: Central analítica', heading: 'Central analítica' },
] as const;

test('desktop navigation groups are keyboard operable and dock identifies the current route', async ({ page }) => {
  await mockApi(page, signedIn);
  await page.goto('/tasks');
  await expect(page.getByRole('heading', { name: 'Gestão de Expedições' })).toBeVisible();
  const nav = page.getByRole('navigation', { name: 'Navegação principal' });
  const group = nav.locator('details').filter({ has: page.locator('summary', { hasText: 'Operação' }) });
  const summary = group.locator('summary');
  await summary.focus();
  await page.keyboard.press('Enter');
  await expect(group).not.toHaveAttribute('open', '');
  await page.keyboard.press('Enter');
  await expect(group).toHaveAttribute('open', '');
  await expect(nav.getByRole('link', { name: 'Gestão de Expedições' })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('navigation', { name: 'Atalhos de navegação' }).getByRole('link', { name: 'Atalho: Gestão de Expedições' })).toHaveAttribute('aria-current', 'page');
});

test('dock demo destinations navigate, keep selection identifiable and stay clickable during liquid animation', async ({ page }) => {
  await mockApi(page, dockReplies);
  await page.goto('/tasks');
  const dock = page.getByRole('navigation', { name: 'Atalhos de navegação' });
  await expect(dock.getByRole('link')).toHaveCount(dockDestinations.length);

  // A barra não aparece na própria Central, então o percurso de ida e volta passa pelos demais destinos.
  for (const destination of dockDestinations.filter((item) => item.heading !== 'Central')) {
    const link = dock.getByRole('link', { name: destination.shortcut, exact: true });
    await link.click();
    await expect(page.getByRole('heading', { name: destination.heading, exact: true })).toBeVisible();
    await expect(link).toHaveAttribute('aria-current', 'page');
    await expect(link).toHaveClass(/is-active/);
  }

  const active = dock.getByRole('link', { name: 'Atalho: Central analítica', exact: true });
  expect(await active.evaluate((element) => getComputedStyle(element, '::before').animationName)).toBe('dock-liquid');
  await dock.getByRole('link', { name: 'Atalho: Central', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Central', exact: true })).toBeVisible();
  await expect(dock).toHaveCount(0);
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
});

test('dock selection honors reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await mockApi(page, signedIn);
  await page.goto('/tasks');
  const active = page.getByRole('navigation', { name: 'Atalhos de navegação' }).getByRole('link', { name: 'Atalho: Gestão de Expedições' });
  await expect(active).toHaveCSS('animation-name', 'none');
  expect(await active.evaluate((element) => getComputedStyle(element, '::before').animationName)).toBe('none');
});


for (const theme of ['light', 'dark'] as const) {
  test(`group headings and indicators contrast on the ${theme} sidebar and mobile menu`, async ({ page }) => {
    await mockApi(page, { ...signedIn, 'GET /me/view-preferences/tasks': { status: 200, body: { ...preferences, theme } } });
    await page.goto('/tasks');
    await expect(page.locator('html')).toHaveAttribute('data-law-theme', theme);

    async function contrast(selector: string, surface: string): Promise<number[]> {
      return page.locator(selector).evaluateAll((headings, backgroundSelector) => {
        const rgb = (value: string) => {
          const parts = value.match(/[\d.]+/g)?.map(Number) ?? [];
          if (parts.length < 3 || (parts.length > 3 && parts[3] !== 1)) throw new Error(`Expected opaque RGB color: ${value}`);
          return parts.slice(0, 3);
        };
        const luminance = (color: number[]) => color.map((value) => {
          const channel = value / 255;
          return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
        }).reduce((sum, channel, index) => sum + channel * [0.2126, 0.7152, 0.0722][index]!, 0);
        const surface = document.querySelector(backgroundSelector);
        if (!surface) throw new Error('Navigation background missing');
        const background = luminance(rgb(getComputedStyle(surface).backgroundColor));
        return headings.flatMap((heading) => {
          const indicator = heading.querySelector('span, .chevron');
          if (!indicator) throw new Error('Group indicator missing');
          return [heading, indicator].map((element) => {
            const foreground = luminance(rgb(getComputedStyle(element).color));
            return (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05);
          });
        });
      }, surface);
    }

    const sidebar = await contrast('.app-sidebar .app-navigation__group summary', '.app-sidebar');
    expect(sidebar).toHaveLength(4);
    sidebar.forEach((ratio) => expect(ratio).toBeGreaterThanOrEqual(4.5));

    await page.setViewportSize({ width: 375, height: 800 });
    await page.getByRole('button', { name: 'Abrir menu de navegação' }).click();
    const mobile = await contrast('.app-mobile-menu .app-navigation__group summary', '.app-mobile-menu');
    expect(mobile).toHaveLength(4);
    mobile.forEach((ratio) => expect(ratio).toBeGreaterThanOrEqual(4.5));
  });
}


test('embedded mobile navigation remains vertical and clear of the host header', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockApi(page, {
    ...signedIn,
    'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: [...authorization.permissions, 'work.catalog.manage', 'audit.read'] } },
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
  const dock = pilot.getByRole('navigation', { name: 'Atalhos de navegação' });
  await expect(dock).toBeVisible();
  expect(await dock.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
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
  await expect(dialog.locator('.app-navigation__link')).toHaveCount(10);
  for (const list of await dialog.locator('.app-navigation__list').all()) {
    await expect(list).toHaveCSS('display', 'grid');
    expect(await list.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    const links = list.locator('a');
    for (let i = 0; i < await links.count(); i++) {
      await links.nth(i).scrollIntoViewIfNeeded();
      await expect(links.nth(i)).toBeVisible();
    }
  }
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
  await expect(dialog.locator('.app-navigation__list').first()).toHaveCSS('display', 'grid');
  const dock = page.getByRole('navigation', { name: 'Atalhos de navegação' });
  expect(await dock.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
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
      await expect(pilot.getByRole('heading', { name: 'Gestão de Expedições' })).toBeVisible();
    } else {
      await expect(pilot.locator('.app-topbar')).toBeHidden();
      await expect(pilot.getByRole('heading', { name: 'Gestão de Expedições' })).toBeVisible();
      const sidebar = await pilot.locator('.app-sidebar').boundingBox();
      expect(sidebar!.y).toBeGreaterThanOrEqual(bar!.y + bar!.height);
    }

    await page.goto('/tasks');
    await expect(page.locator('.law-app-shell')).toHaveAttribute('data-legacy-host', 'false');
    const standaloneBar = await page.locator('.app-topbar').boundingBox();
    expect(standaloneBar!.y).toBe(0);
  });
}
