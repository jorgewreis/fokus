import { expect, test } from '@playwright/test';
import { authorization, mockApi, signedIn } from './support';

const lead = {
  ...signedIn,
  'GET /auth/authorization': {
    status: 200,
    body: {
      ...authorization,
      role: 'lead',
      permissions: [...authorization.permissions, 'work.catalog.manage'],
    },
  },
};

test('distinguishes a suggestion from a confirmed allocation and allows cancelling', async ({ page }) => {
  await mockApi(page, lead);
  await page.goto('/distribution-preview');

  await expect(page.getByRole('heading', { name: 'Distribuição de tarefas' })).toBeVisible();
  await page.getByRole('button', { name: 'Simular distribuição' }).click();

  const outcome = page.locator('.distribution-preview__outcome');
  await expect(outcome.getByRole('strong')).toContainText('Sugestão:');
  await expect(page.getByRole('group', { name: 'Ações da sugestão' })).toBeVisible();

  await page.getByRole('button', { name: 'Confirmar nesta prévia' }).click();
  await expect(outcome.getByRole('strong')).toHaveText('Confirmação simulada');
  await expect(page.getByRole('group', { name: 'Ações da sugestão' })).toHaveCount(0);
  await expect(outcome.getByRole('strong')).not.toContainText('Sugestão:');

  await page.getByRole('button', { name: 'Simular distribuição' }).click();
  await expect(outcome.getByRole('strong')).toContainText('Sugestão:');
  await page.getByRole('button', { name: 'Cancelar prévia' }).click();
  await expect(outcome.getByRole('strong')).toHaveText('Prévia cancelada');
  await expect(page.getByRole('group', { name: 'Ações da sugestão' })).toHaveCount(0);
});

test('keeps conflict, empty and invalidation states of the synthetic preview', async ({ page }) => {
  await mockApi(page, lead);
  await page.goto('/distribution-preview');

  await page.getByRole('button', { name: 'Simular distribuição' }).click();
  await page.getByRole('button', { name: 'Simular conflito' }).click();
  await expect(page.locator('.distribution-preview__outcome strong')).toHaveText('A distribuição mudou');

  for (const name of [/Ana \(exemplo\)/, /Bruno \(exemplo\)/, /Carla \(exemplo\)/]) {
    await page.getByRole('checkbox', { name }).uncheck();
  }
  await page.getByRole('button', { name: 'Simular distribuição' }).click();
  await expect(page.locator('.distribution-preview__outcome strong')).toHaveText('Nenhuma pessoa habilitada');

  await page.getByRole('checkbox', { name: /Bruno \(exemplo\)/ }).check();
  await page.getByRole('button', { name: 'Simular distribuição' }).click();
  await expect(page.locator('.distribution-preview__outcome strong')).toContainText('Sugestão:');
  await page.getByLabel('Limite de pendências').fill('3');
  await expect(page.locator('.distribution-preview__outcome strong')).toHaveText('Critérios alterados');
  await expect(page.getByRole('group', { name: 'Ações da sugestão' })).toHaveCount(0);
});
