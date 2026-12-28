import { expect, test, type Page } from '@playwright/test';
import { installRgb, worstContrast } from './contrast';
import { authorization, mockApi, signedIn, type Replies } from './support';

// Leis penais acompanhadas (28/12/2026): proposta da pena nova, confirmação única e quem só lê. Textos fictícios.
const change = (more: object = {}) => ({
  id: 'm1', law: 'Código Penal', url: 'https://www.planalto.gov.br/', article: '155', kind: 'penalty', before: 'Art. 155 - Texto fictício.\nPena - reclusão, de um a seis anos.',
  after: 'Art. 155 - Texto fictício.\nPena - reclusão, de dois a sete anos. (Redação dada pela Lei nº 15.900, de 2027)', detectedAt: '2026-12-28T08:10:00.000Z', decision: null,
  provisions: [{ code: 'cp-155', name: 'Furto simples', device: 'art. 155, caput', currentMinDays: 360, currentMaxDays: 2160, minDays: 720, maxDays: 2520, read: true },
    { code: 'cp-155-p-1', name: 'Furto durante o repouso noturno', device: 'art. 155, § 1º', currentMinDays: 540, currentMaxDays: 3240, minDays: 540, maxDays: 3240, read: false }], ...more,
});
const watch = (changes: object[], canDecide = true, failing = false) => ({ canDecide, changes, sources: [{ code: 'cp', name: 'Código Penal', url: 'https://www.planalto.gov.br/', checkedAt: '2026-12-28T08:10:00.000Z', failing }] });
const replies = (body: object, more: Replies = {}): Replies => ({
  ...signedIn, 'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: [...authorization.permissions, 'process.read', 'process.alerts.manage'] } },
  'GET /unit/summary': { status: 200, body: { synced: false, syncedAt: null, portalUrl: null } }, 'GET /unit/policies': { status: 200, body: { policies: [], canManage: false } }, 'GET /penal-watch': { status: 200, body }, ...more,
});
async function open(page: Page, answers: Replies, width = 1280) {
  await page.setViewportSize({ width, height: 900 }); await page.emulateMedia({ reducedMotion: 'reduce' });
  const calls = await mockApi(page, answers);
  await page.goto('/sistema/unidade');
  return calls;
}
const card = (page: Page) => page.getByRole('region', { name: 'Leis penais acompanhadas' });

test('a pena nova vem preenchida e vale com uma confirmação', async ({ page }) => {
  let state = watch([change()]);
  const calls = await open(page, { ...replies({}), 'GET /penal-watch': () => ({ status: 200, body: state }), 'PUT /penal-watch/m1/decision': () => { state = watch([change({ decision: 'applied' })]); return { status: 200, body: state }; } });
  const form = card(page).getByRole('form', { name: 'Confirmar a mudança: Código Penal, art. 155' });
  await expect(form.getByLabel('Lei que mudou o artigo')).toHaveValue('Lei nº 15.900/2027');
  await expect(form.getByRole('checkbox', { name: 'Furto simples, art. 155, caput' })).toBeChecked();
  await expect(form.getByRole('checkbox', { name: 'Furto durante o repouso noturno, art. 155, § 1º' })).not.toBeChecked();
  await expect(form.getByRole('group', { name: 'Pena máxima' }).getByLabel('Anos')).toHaveValue('7');
  await form.getByRole('button', { name: 'Confirmar pena nova' }).click();
  await expect(form.getByRole('alert')).toContainText('data em que ela entrou em vigor');
  await form.getByLabel('Em vigor desde').fill('2026-12-20');
  await form.getByRole('button', { name: 'Confirmar pena nova' }).click();
  await expect(card(page).getByRole('status')).toContainText('Pena nova em uso');
  expect(calls.find((call) => call.key.startsWith('PUT'))?.body).toEqual({ decision: 'applied', effectiveOn: '2026-12-20', by: 'Lei nº 15.900/2027', versions: [{ code: 'cp-155', name: 'Furto simples', minDays: 720, maxDays: 2520 }] });
  await expect(card(page)).toContainText('Nenhuma mudança à espera de confirmação');
});

test('quem não é chefia nem magistrada vê a mudança sem poder decidir, e a falta de leitura é avisada', async ({ page }) => {
  await open(page, replies(watch([change()], false, true)));
  await expect(card(page)).toContainText('A pena mudou');
  await expect(card(page)).toContainText('Sem leitura há mais de três dias: Código Penal');
  await expect(card(page).getByRole('button')).toHaveCount(0);
});

test('mudança em regra do cálculo pede atualização do sistema, e não pena', async ({ page }) => {
  await open(page, replies(watch([change({ article: '109', kind: 'rule', provisions: [] })])));
  await expect(card(page)).toContainText('o sistema precisa ser atualizado');
  await expect(card(page).getByRole('button', { name: 'Confirmar pena nova' })).toHaveCount(0);
  await expect(card(page).getByRole('button', { name: 'Estou ciente' })).toBeVisible();
});

test('cabe em 360 px', async ({ page }) => {
  await open(page, replies(watch([change()])), 360);
  await expect(card(page).getByRole('button', { name: 'Confirmar pena nova' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});

for (const theme of ['light', 'dark'] as const) {
  test(`contraste no tema ${theme}`, async ({ page }) => {
    await installRgb(page);
    await page.addInitScript((value) => localStorage.setItem('fokus-law.theme', value), theme);
    await open(page, replies(watch([change()], true, true)));
    await expect(card(page)).toContainText('A pena mudou');
    await expect.poll(async () => (await worstContrast(page, card(page), 'section[aria-labelledby="un-laws-title"]')).filter(({ ratio }) => ratio < 4.5)).toEqual([]);
  });
}
