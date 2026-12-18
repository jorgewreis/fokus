import { expect, test } from '@playwright/test';
import { mockApi, signedIn } from './support';

// O build do CI aponta o site antigo para http://127.0.0.1:3499 (NEXT_PUBLIC_LAW_LEGACY_SITE_ORIGIN).
const SITE = 'http://127.0.0.1:3499';

test.describe('telas do site antigo no círculo Antigo', () => {
  test('groups the old pages by their old sections and opens one in the content area', async ({ page }) => {
    await mockApi(page, signedIn);
    await page.route(`${SITE}/**`, (route) => route.fulfill({ contentType: 'text/html', body: '<p>Tela do site</p>' }));
    await page.goto('/expedicoes');
    await page.getByRole('button', { name: 'Antigo', exact: true }).click();
    const panel = page.getByRole('navigation', { name: 'Navegação principal' });
    for (const section of ['Cartório', 'Gabinete', 'Sala de Audiências', 'Estudantes']) {
      await expect(panel.getByText(section, { exact: true })).toBeVisible();
    }
    await panel.getByRole('link', { name: 'Cartas Expedidas' }).click();
    await expect(page).toHaveURL(/\/legado\/cartasexpedidas$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Cartas Expedidas' })).toBeVisible();
    await expect(page.locator('iframe[title="Cartas Expedidas (site da Vara)"]')).toHaveAttribute('src', `${SITE}/frame.php?page=cartasexpedidas`);
    await expect(page.getByRole('button', { name: 'Antigo', exact: true })).toHaveAttribute('aria-expanded', 'true');
  });

  test('shows a notice sent by the old site and ignores other origins', async ({ page }) => {
    await mockApi(page, signedIn);
    await page.route(`${SITE}/**`, (route) => route.fulfill({ contentType: 'text/html', body: '<p>Tela do site</p>' }));
    await page.goto('/legado/guias');
    await expect(page.locator('iframe')).toBeVisible();
    await page.evaluate(() => window.postMessage({ type: 'APP_TOAST', payload: { type: 'success', message: 'de outra origem' } }, '*'));
    await expect(page.getByText('de outra origem')).toHaveCount(0);
    const frame = page.frames().find((candidate) => candidate.url().startsWith(SITE))!;
    await frame.evaluate(() => window.parent.postMessage({ type: 'APP_TOAST', payload: { type: 'success', message: 'Guia salva' } }, '*'));
    await expect(page.getByRole('status').filter({ hasText: 'Guia salva' })).toBeVisible();
  });

  test('answers 404 for a key outside the closed list', async ({ page }) => {
    await mockApi(page, signedIn);
    const response = await page.goto('/legado/naoexiste');
    expect(response?.status()).toBe(404);
    await expect(page.getByRole('heading', { name: 'Tela não encontrada' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Voltar ao início' })).toHaveAttribute('href', '/');
  });
});
