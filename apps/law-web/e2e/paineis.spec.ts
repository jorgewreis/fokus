import { expect, test } from '@playwright/test';
import { mockApi, signedIn } from './support';

// REI-864: Sistema › Painéis da ficha lista o registro e a permissão de cada aba.
const reader = {
  role: 'lead' as const,
  moduleEnabled: true,
  substitute: false,
  permissions: ['work.read', 'profiles.read'],
  policies: {},
};

test('lists registered process panels with their required permissions', async ({ page }) => {
  await mockApi(page, {
    ...signedIn,
    'GET /auth/authorization': { status: 200, body: reader },
  });
  await page.goto('/sistema/paineis');

  await expect(page.getByRole('heading', { name: 'Painéis da ficha', exact: true })).toBeVisible();
  await expect(page.getByRole('navigation').getByRole('link', { name: 'Painéis da ficha' })).toBeVisible();
  const table = page.getByRole('table');
  await expect(table.getByRole('row').filter({ hasText: 'Dados' })).toContainText('Nenhuma (visível a quem abre a ficha)');
  await expect(table.getByRole('row').filter({ hasText: 'Histórico' })).toContainText('process.read');
  await expect(table.getByRole('row').filter({ hasText: 'Expedições' })).toContainText('work.read');
  await expect(table.getByRole('row').filter({ hasText: 'Expedições' })).toContainText('work.read');
});

test('hides the panels screen without profiles.read', async ({ page }) => {
  await mockApi(page, {
    ...signedIn,
    'GET /auth/authorization': {
      status: 200,
      body: { ...reader, permissions: ['work.read'] },
    },
  });
  await page.goto('/sistema/paineis');
  await expect(page.getByText('Só quem lê os perfis da unidade vê esta lista.')).toBeVisible();
  await expect(page.getByRole('navigation').getByRole('link', { name: 'Painéis da ficha' })).toHaveCount(0);
});
