import { expect, test } from '@playwright/test';
import { mockApi, signedIn } from './support';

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
