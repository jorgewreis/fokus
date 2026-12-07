import { expect, test } from '@playwright/test';
import { mockApi, preferences, signedIn } from './support';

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
          const indicator = heading.querySelector('span');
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
