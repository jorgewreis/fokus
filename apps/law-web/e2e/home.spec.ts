import { expect, test } from '@playwright/test';

test('renders the synthetic Fokus Law pilot shell', async ({ page }) => {
  await page.goto('/');

  await expect(page).toHaveTitle('Fokus Law | Vara');
  await expect(page.getByRole('heading', { name: 'Visão geral' })).toBeVisible();
  await expect(page.getByRole('note')).toContainText('Demonstração com dados fictícios.');
  await expect(page.getByRole('navigation', { name: 'Navegação principal' })).toBeVisible();
  await expect(page.getByText('Vara Criminal · Ambiente de demonstração')).toBeVisible();
});

test('provides the expedition list, detail panel and confidentiality context', async ({ page }) => {
  await page.goto('/expeditions');

  await expect(page.getByRole('heading', { name: 'Lista de expedições' })).toBeVisible();
  await expect(page.getByRole('heading', { name: /processo sintético 01/ })).toBeVisible();
  await expect(page.getByText('Aguardando confirmação da chefia.')).toBeVisible();
  await expect(page.getByLabel('Grau de sigilo 3: Sigiloso').first()).toBeVisible();
  const second = page.getByRole('button', { name: /processo sintético 02/ });
  await second.click();
  await expect(second).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('heading', { name: /processo sintético 02/ })).toBeVisible();
});

test('keeps the registration prototype usable by keyboard and displays save state', async ({ page }) => {
  await page.goto('/expeditions/new');
  await expect(page.getByRole('heading', { name: 'Nova expedição' })).toBeVisible();

  const title = page.getByLabel('Título');
  await title.fill('Expedição de demonstração');
  await page.getByRole('button', { name: 'Adicionar tarefa' }).click();
  await expect(page.getByLabel('Descrição')).toHaveCount(2);
  await page.getByRole('button', { name: 'Revisar expedição' }).click();
  await expect(page.getByRole('status')).toContainText('Nenhum dado foi enviado ou armazenado.');
});

test('offers a visible skip link and focusable navigation', async ({ page }) => {
  await page.goto('/');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Pular para o conteúdo' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#main-content')).toBeFocused();
});
