import { expect, test } from '@playwright/test';
import { authorization, mockApi, signedIn } from './support';

const act = (name: string, more: object = {}) => ({ act: name, enabled: true, sectorId: null, sectorArchived: false, templateId: null, movements: [], uses: 0, ...more });
const sectors = [{ id: 's-cartorio', name: 'Cartório' }, { id: 's-gabinete', name: 'Gabinete' }];
const template = '11111111-1111-4111-8111-111111111111';
const manager = () => {
  let acts = [
    act('Despacho', { sectorId: 's-cartorio', templateId: template, movements: [{ code: 11009, name: 'Despacho' }], uses: 14 }),
    act('Auto de prisão', { sectorArchived: true }), act('Petição'),
  ];
  return {
    ...signedIn,
    'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: [...authorization.permissions, 'work.catalog.manage'] } },
    'GET /sector-move-acts': () => ({ status: 200, body: { acts, sectors, entrySectorId: 's-cartorio' } }),
    'PUT /sector-move-acts': (_url: URL, body: unknown) => {
      const sent = (body as { acts: Array<{ act: string; movements: number[] }> }).acts;
      if (sent.some((item) => item.act === 'Conclusos')) return { status: 422, body: { error: 'act_is_state' } };
      acts = sent.map((item) => act(item.act, { ...item, uses: item.act === 'Despacho' ? 14 : 0, movements: item.movements.map((code) => ({ code, name: `Movimento ${code}` })) }));
      return { status: 200, body: { acts } };
    },
    'GET /workspaces/space/expedition-templates': { status: 200, body: [{ id: template, name: 'Expedição de ofício', status: 'active', currentVersion: 1, versions: [{ number: 1, publishedAt: '2026-12-01T12:00:00Z', tasks: [], questions: [] }] }] },
    'GET /cnj-tables/movement/search': { status: 200, body: { items: [{ code: 3, name: 'Decisão' }, { code: 11009, name: 'Despacho' }] } },
  };
};

test('edits an act with its sector, model and CNJ movements in one screen', async ({ page }) => {
  const calls = await mockApi(page, manager());
  await page.goto('/expedicoes/configuracao/origem');
  await expect(page).toHaveURL(/configuracao\/atos$/);
  const rows = page.getByRole('list', { name: 'Atos da unidade' }).locator('.acts-row');
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toContainText('Expedição de ofício');
  await expect(rows.nth(1)).toContainText('Setor arquivado');
  await expect(rows.nth(2)).toContainText('Não move');

  await page.getByLabel('Ações de Petição').click();
  await page.getByRole('dialog', { name: 'Ações de Petição' }).getByRole('button', { name: 'Editar' }).click();
  const form = page.getByRole('form', { name: 'Editar Petição' });
  await expect(form.getByLabel('Nome do ato')).toBeFocused();
  await form.getByLabel('Leva o processo para').selectOption({ label: 'Gabinete' });
  await form.getByLabel('Modelo sugerido').selectOption({ label: 'Expedição de ofício' });
  await form.getByLabel('Buscar movimento do CNJ').fill('de');
  // Um movimento vale por um ato só.
  await expect(form.getByRole('button', { name: /11009 · Despacho/ })).toBeDisabled();
  await form.getByRole('button', { name: /3 · Decisão/ }).first().click();
  await form.getByRole('button', { name: 'Salvar' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Ato Petição salvo.' })).toBeVisible();
  await expect(rows.nth(2)).toContainText('Gabinete');
  expect((calls.findLast((call) => call.key === 'PUT /sector-move-acts')?.body as { acts: unknown[] }).acts).toEqual([
    { act: 'Despacho', enabled: true, sectorId: 's-cartorio', templateId: template, movements: [11009] },
    { act: 'Auto de prisão', enabled: true, sectorId: null, templateId: null, movements: [] },
    { act: 'Petição', enabled: true, sectorId: 's-gabinete', templateId: template, movements: [3] },
  ]);
});

test('creates and removes an act, and explains why a state is not one', async ({ page }) => {
  await mockApi(page, manager());
  await page.goto('/expedicoes/configuracao/atos');
  const list = page.getByRole('list', { name: 'Atos da unidade' });
  await page.getByRole('button', { name: 'Novo ato' }).click();
  const form = page.getByRole('form', { name: 'Novo ato' });
  await form.getByLabel('Nome do ato').fill('Conclusos');
  await form.getByRole('button', { name: 'Salvar' }).click();
  await expect(form.getByRole('alert')).toContainText('O ato é "Conclusão"');
  await form.getByLabel('Nome do ato').fill('Alvará');
  await form.getByRole('button', { name: 'Salvar' }).click();
  await expect(list.locator('.acts-row')).toHaveCount(4);

  await page.getByLabel('Ações de Despacho').click();
  await page.getByRole('dialog', { name: 'Ações de Despacho' }).getByRole('button', { name: 'Excluir' }).click();
  await expect(page.getByRole('alertdialog').or(page.getByRole('dialog', { name: /Excluir o ato/ }))).toContainText('(14) continuam como estão');
  await page.getByRole('button', { name: 'Excluir', exact: true }).last().click();
  await expect(list.locator('.acts-row')).toHaveCount(3);
  await expect(list).not.toContainText('Despacho');
});

test('fits the phone, with the form in the place of the act', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockApi(page, manager());
  await page.goto('/expedicoes/configuracao/atos');
  await page.getByLabel('Ações de Auto de prisão').click();
  await page.getByRole('dialog', { name: 'Ações de Auto de prisão' }).getByRole('button', { name: 'Editar' }).click();
  await expect(page.getByRole('form', { name: 'Editar Auto de prisão' })).toContainText('O setor deste ato foi arquivado');
  await expect(page.locator('.acts-row', { hasText: 'Auto de prisão' })).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test('hides the acts screen without catalog permission', async ({ page }) => {
  await mockApi(page, signedIn);
  await page.goto('/expedicoes/configuracao/atos');
  await expect(page.getByRole('heading', { name: 'Sem permissão para configurar os atos' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Navegação principal' }).getByRole('link', { name: 'Atos' })).toHaveCount(0);
});
