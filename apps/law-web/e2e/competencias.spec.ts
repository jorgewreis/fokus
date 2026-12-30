import { expect, test, type Page } from '@playwright/test';
import { installRgb, worstContrast } from './contrast';
import { authorization, mockApi, signedIn, type Replies } from './support';

// Competências da unidade (29/12/2026): importar e remover com prévia, sem mexer no que já existe. Dados fictícios.
const competence = (code: string, label: string, stage: string, status: string, since: string | null = null) => ({ code, label, stage, status, since });
const view = (status: 'active' | 'removed', prescription: 'offered' | 'kept' | 'none', canManage = true) => ({ canManage, prescription, competences: [
  competence('criminal', 'Vara Criminal', 'available', status, '2026-12-29T15:00:00.000Z'), competence('juizado_criminal', 'Juizado Especial Criminal', 'soon', 'never'), competence('civel', 'Vara Cível', 'soon', 'never')] });
const removal = { code: 'criminal', action: 'remove', prescription: 'kept', chargedProcesses: 3, lists: ['Bens apreendidos', 'Réus presos'], offeredLists: ['Réus presos', 'Monitoramento eletrônico', 'Medidas protetivas'], suggestedTemplates: [] };
const replies = (body: object, more: Replies = {}): Replies => ({
  ...signedIn, 'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: [...authorization.permissions, 'process.read'] } },
  'GET /unit/summary': { status: 200, body: { synced: false, syncedAt: null, portalUrl: null } }, 'GET /unit/policies': { status: 200, body: { policies: [], canManage: false } },
  'GET /penal-watch': { status: 200, body: { canDecide: false, changes: [], sources: [] } }, 'GET /unit/competences': { status: 200, body }, 'GET /unit/competences/criminal/impact': { status: 200, body: removal }, ...more,
});
async function open(page: Page, answers: Replies, width = 1280) {
  await page.setViewportSize({ width, height: 900 }); await page.emulateMedia({ reducedMotion: 'reduce' });
  const calls = await mockApi(page, answers);
  await page.goto('/sistema/unidade');
  return calls;
}
const card = (page: Page) => page.getByRole('region', { name: 'Competências da unidade' });
const removeButton = (page: Page) => card(page).getByRole('button', { name: 'Remover Vara Criminal' });

test('a prévia diz o que muda e o que fica, cancelar não grava, e a remoção pode ser desfeita', async ({ page }) => {
  const calls = await open(page, replies(view('active', 'offered'), {
    'POST /unit/competences/criminal/remove': { status: 200, body: view('removed', 'kept') }, 'POST /unit/competences/criminal/import': { status: 200, body: view('active', 'offered') } }));
  await expect(card(page)).toContainText('Em uso desde 29/12/2026');
  await expect(card(page).locator('li', { hasText: 'Juizado Especial Criminal' })).toContainText('Em preparação');
  await expect(card(page).getByRole('button')).toHaveCount(1);
  await removeButton(page).click();
  const dialog = page.getByRole('dialog', { name: 'Remover Vara Criminal?' });
  await expect(dialog).toContainText('Os 3 processos com imputação registrada continuam acompanhados');
  await expect(dialog).toContainText('continuam em uso, com registros e revisões: Bens apreendidos e Réus presos');
  await expect(dialog).toContainText('Documentos, expedições, numeração e histórico ficam como estão');
  await expect(dialog.getByRole('button', { name: 'Cancelar' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(removeButton(page)).toBeFocused();
  expect(calls.filter((call) => call.key.startsWith('POST /unit'))).toEqual([]);
  await removeButton(page).click();
  await dialog.getByRole('button', { name: 'Remover competência' }).click();
  await expect(card(page).getByRole('status')).toContainText('Vara Criminal: competência removida');
  await expect(card(page)).toContainText('Removida em 29/12/2026');
  await expect(card(page)).toContainText('Nenhuma competência importada');
  await expect(card(page).getByRole('button', { name: 'Importar Vara Criminal' })).toBeFocused();
});

test('quem não gerencia vê a situação sem botão, e a recusa do servidor aparece na janela', async ({ page }) => {
  await open(page, replies(view('active', 'offered', false)));
  await expect(card(page)).toContainText('Somente a administração, a chefia ou a magistrada pode mudar');
  await expect(card(page).getByRole('button')).toHaveCount(0);
  await open(page, replies(view('active', 'offered'), { 'POST /unit/competences/criminal/remove': { status: 403, body: { error: 'permission_denied' } } }));
  await removeButton(page).click();
  await page.getByRole('button', { name: 'Remover competência' }).click();
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('Somente a administração');
});

test('sem a competência nem imputação, as leis penais saem da tela; com imputação, ficam', async ({ page }) => {
  const laws = page.getByRole('region', { name: 'Leis penais acompanhadas' });
  await open(page, replies(view('removed', 'kept')));
  await expect(laws).toBeVisible();
  await open(page, replies(view('removed', 'none')));
  await expect(card(page)).toContainText('Removida em');
  await expect(laws).toHaveCount(0);
});

for (const width of [360, 768]) {
  test(`cabe em ${width} px, com a prévia aberta`, async ({ page }) => {
    await open(page, replies(view('active', 'offered')), width);
    await removeButton(page).click();
    const box = (await page.getByRole('dialog').boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  });
}

for (const theme of ['light', 'dark'] as const) {
  test(`contraste no tema ${theme}`, async ({ page }) => {
    await installRgb(page);
    await page.addInitScript((value) => localStorage.setItem('fokus-law.theme', value), theme);
    await open(page, replies(view('active', 'offered')));
    await expect(removeButton(page)).toBeVisible();
    await expect.poll(async () => (await worstContrast(page, card(page), 'section[aria-labelledby="un-competences-title"]')).filter(({ ratio }) => ratio < 4.5)).toEqual([]);
    if (process.env.SHOTS) { await removeButton(page).click(); await page.waitForTimeout(600); await page.screenshot({ path: `${process.env.SHOTS}/competencias-${theme}.png` }); }
  });
}

test('importar o Juizado Criminal ao lado da vara diz o que ele traz, sem repetir o que a unidade já tem', async ({ page }) => {
  const both = { ...view('active', 'offered'), competences: view('active', 'offered').competences.map((item) => (item.code === 'juizado_criminal' ? { ...item, stage: 'available' } : item)) };
  await open(page, replies(both, { 'GET /unit/competences/juizado_criminal/impact': { status: 200, body: { code: 'juizado_criminal', action: 'import', prescription: 'offered', chargedProcesses: 3, lists: [], offeredLists: [],
    suggestedTemplates: ['Intimação para audiência preliminar', 'Acompanhamento de transação penal'] } } }), 360);
  await card(page).getByRole('button', { name: 'Importar Juizado Especial Criminal' }).click();
  const dialog = page.getByRole('dialog', { name: 'Importar Juizado Especial Criminal?' });
  await expect(dialog).toContainText('Intimação para audiência preliminar e Acompanhamento de transação penal. Cada um só vale depois de conferido e publicado.');
  await expect(dialog).not.toContainText('prescrição');
});
