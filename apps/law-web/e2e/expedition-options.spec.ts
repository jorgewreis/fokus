import { expect, test } from '@playwright/test';
import { authorization, mockApi, signedIn } from './support';

const manager = {
  ...signedIn,
  'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: [...authorization.permissions, 'work.catalog.manage', 'work.create', 'process.read'] } },
  'GET /workspaces/space/expedition-templates': { status: 200, body: [
    { id: 'template', name: 'Modelo sintético', status: 'active', currentVersion: 1, versions: [
      { number: 1, publishedAt: '2026-12-01T12:00:00.000Z', tasks: [{ title: 'Minutar', dueInDays: 2, position: 1 }] },
    ] },
  ] },
  'POST /workspaces/space/expeditions/from-template': { status: 201, body: { id: 'expedition' } },
};

test('configures origin and determination options and uses them in expedition creation', async ({ page }) => {
  await mockApi(page, manager);
  await page.goto('/settings/expedition-options');
  await expect(page.getByRole('heading', { name: 'Origem e determinação' })).toBeVisible();
  const origins = page.getByRole('list', { name: 'Opções de origem' });
  const determinations = page.getByRole('list', { name: 'Opções de determinação' });
  for (const label of ['Despacho', 'Decisão', 'Audiência', 'Petição', 'Ofício', 'Interno da unidade']) {
    await expect(origins).toContainText(label);
  }
  await page.getByRole('tab', { name: 'Determinações' }).click();
  for (const label of ['Intimar', 'Citar', 'Juntar documento', 'Expedir', 'Cumprir', 'Arquivar']) {
    await expect(determinations).toContainText(label);
  }
  await page.getByRole('tab', { name: 'Atos de origem' }).click();

  await page.getByLabel('Nova origem').fill('Mandado sintético');
  await page.getByRole('region', { name: 'Origem' }).getByRole('button', { name: 'Incluir' }).click();
  await expect(origins).toContainText('Mandado sintético');

  await page.getByLabel('Ações de Mandado sintético').click();
  await origins.getByRole('listitem').filter({ hasText: 'Mandado sintético' }).getByRole('button', { name: 'Alterar' }).click();
  await page.getByLabel('Novo texto de Mandado sintético').fill('Mandado da unidade');
  await page.getByRole('button', { name: 'Salvar' }).click();
  await expect(origins).toContainText('Mandado da unidade');
  await expect(origins.getByText('Mandado sintético')).toHaveCount(0);

  await page.getByRole('tab', { name: 'Determinações' }).click();
  await page.getByLabel('Ações de Arquivar').click();
  await determinations.getByRole('listitem').filter({ hasText: 'Arquivar' }).getByRole('button', { name: 'Excluir' }).click();
  await expect(determinations.getByText('Arquivar')).toHaveCount(0);

  await page.getByRole('navigation', { name: 'Navegação principal' }).getByRole('link', { name: 'Gestão de Expedições' }).click();
  await page.getByRole('button', { name: 'Nova', exact: true }).click();
  await page.getByRole('button', { name: 'Nova expedição' }).click();
  const panel = page.getByRole('dialog', { name: 'Nova expedição' });
  await expect(panel.getByRole('combobox', { name: /^Origem/ }).locator('option', { hasText: 'Mandado da unidade' })).toHaveCount(1);
  await expect(panel.getByLabel('Determinação').locator('option', { hasText: 'Arquivar' })).toHaveCount(0);
  await panel.getByRole('combobox', { name: /^Origem/ }).selectOption('Mandado da unidade');
  await panel.getByLabel('Determinação').selectOption('Expedir');
});

test('hides the settings area without catalog permission', async ({ page }) => {
  await mockApi(page, signedIn);
  await page.goto('/settings/expedition-options');
  await expect(page.getByRole('heading', { name: 'Sem permissão para configurar as opções' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Navegação principal' }).getByRole('link', { name: 'Origem e determinação' })).toHaveCount(0);
});
