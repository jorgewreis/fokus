import { expect, test } from '@playwright/test';
import { authorization, mockApi, signedIn } from './support';

// Faz as rotas de opções se comportarem como o servidor: guardam a lista e devolvem o catálogo inteiro.
const stored = { origins: [] as string[], determinations: [] as string[] };
function resetStored() {
  stored.origins = ['Despacho', 'Decisão', 'Audiência', 'Petição', 'Ofício', 'Interno da unidade'];
  stored.determinations = ['Intimar', 'Citar', 'Juntar documento', 'Expedir', 'Cumprir', 'Arquivar'];
}

const manager = {
  ...signedIn,
  'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: [...authorization.permissions, 'work.catalog.manage', 'work.create', 'process.read'] } },
  'GET /workspaces/space/expedition-templates': { status: 200, body: [
    { id: 'template', name: 'Modelo sintético', status: 'active', currentVersion: 1, versions: [
      { number: 1, publishedAt: '2026-12-01T12:00:00.000Z', tasks: [{ title: 'Minutar', dueInDays: 2, position: 1 }] },
    ] },
  ] },
  'GET /workspaces/space/expedition-options': () => ({ status: 200, body: { ...stored } }),
  'PUT /workspaces/space/expedition-options/origin': (_url: URL, body: unknown) => {
    stored.origins = (body as { options: string[] }).options;
    return { status: 200, body: { ...stored } };
  },
  'PUT /workspaces/space/expedition-options/determination': (_url: URL, body: unknown) => {
    stored.determinations = (body as { options: string[] }).options;
    return { status: 200, body: { ...stored } };
  },
  'POST /workspaces/space/expeditions/from-template': { status: 201, body: { id: 'expedition' } },
};

test('configures origin and determination options and uses them in expedition creation', async ({ page }) => {
  resetStored();
  const calls = await mockApi(page, manager);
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

  await page.getByLabel('Nova origem').fill('Portaria sintética');
  await page.getByRole('region', { name: 'Origem' }).getByRole('button', { name: 'Incluir' }).click();
  await expect(origins).toContainText('Portaria sintética');

  await page.getByLabel('Ações de Portaria sintética').click();
  await page.getByRole('dialog', { name: 'Ações de Portaria sintética' }).getByRole('button', { name: 'Alterar' }).click();
  await page.getByLabel('Novo texto de Portaria sintética').fill('Portaria da unidade');
  await page.getByRole('button', { name: 'Salvar' }).click();
  await expect(origins).toContainText('Portaria da unidade');
  await expect(origins.getByText('Portaria sintética')).toHaveCount(0);

  await page.getByRole('tab', { name: 'Determinações' }).click();
  await page.getByLabel('Ações de Arquivar').click();
  await page.getByRole('dialog', { name: 'Ações de Arquivar' }).getByRole('button', { name: 'Excluir' }).click();
  await expect(determinations.getByText('Arquivar')).toHaveCount(0);

  // Cada alteração foi gravada no servidor, não só na tela.
  expect(calls.filter((call) => call.key.startsWith('PUT /workspaces/space/expedition-options/')).length).toBe(3);
  expect(stored.origins).toContain('Portaria da unidade');
  expect(stored.determinations).not.toContain('Arquivar');

  await page.getByRole('navigation', { name: 'Navegação principal' }).getByRole('link', { name: 'Gestão de Expedições' }).click();
  await page.getByRole('button', { name: 'Nova', exact: true }).click();
  await page.getByRole('button', { name: 'Nova expedição' }).click();
  const panel = page.getByRole('dialog', { name: 'Nova expedição' });
  await expect(panel.getByRole('combobox', { name: /^Origem/ }).locator('option', { hasText: 'Portaria da unidade' })).toHaveCount(1);
  await expect(panel.getByLabel('Determinação').locator('option', { hasText: 'Arquivar' })).toHaveCount(0);
  await panel.getByRole('combobox', { name: /^Origem/ }).selectOption('Portaria da unidade');
  await panel.getByLabel('Determinação').selectOption('Expedir');
});

test('hides the settings area without catalog permission', async ({ page }) => {
  await mockApi(page, signedIn);
  await page.goto('/settings/expedition-options');
  await expect(page.getByRole('heading', { name: 'Sem permissão para configurar as opções' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Navegação principal' }).getByRole('link', { name: 'Origem e determinação' })).toHaveCount(0);
});
