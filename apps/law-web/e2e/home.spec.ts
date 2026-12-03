import { expect, test } from '@playwright/test';

test('renders the synthetic Fokus Law pilot shell', async ({ page }) => {
  await page.goto('/');

  await expect(page).toHaveTitle('Fokus Law | Piloto');
  await expect(page.getByRole('heading', { name: 'Fundação do Fokus Law' })).toBeVisible();
  await expect(page.getByRole('note')).toContainText('Use somente dados sintéticos.');
});
