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
const source = (more: object = {}) => ({ code: 'cp', name: 'Código Penal', url: 'https://www.planalto.gov.br/', checkedAt: '2026-12-28T08:10:00.000Z', attemptedAt: '2026-12-28T08:10:00.000Z', failure: null, failing: false, ...more });
const watch = (changes: object[], canDecide = true, failing = false, sources: object[] = [source({ failing })]) => ({ canDecide, changes, sources });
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
  await expect(card(page).locator('.permissions-live-notice')).toContainText('Pena nova em uso');
  expect(calls.find((call) => call.key.startsWith('PUT'))?.body).toEqual({ decision: 'applied', effectiveOn: '2026-12-20', by: 'Lei nº 15.900/2027', versions: [{ code: 'cp-155', name: 'Furto simples', minDays: 720, maxDays: 2520 }] });
  await expect(card(page)).toContainText('Nenhuma mudança à espera de confirmação');
});

test('quem não é chefia nem magistrada vê a mudança sem poder decidir, e a falta de leitura é avisada', async ({ page }) => {
  await open(page, replies(watch([change()], false, true)));
  await expect(card(page)).toContainText('A pena mudou');
  await expect(card(page)).toContainText('Sem leitura há mais de três dias: Código Penal');
  await expect(card(page).getByRole('button')).toHaveCount(0);
});

test('a falha da última tentativa aparece com hora e motivo, sem esperar os três dias', async ({ page }) => {
  const maria = source({ code: 'mpenha', name: 'Lei Maria da Penha', attemptedAt: '2026-12-29T09:30:00.000Z', failure: 'o Planalto recusou o acesso deste servidor (403)' });
  await open(page, replies(watch([], true, false, [source(), maria, source({ code: 'ctb', name: 'Código de Trânsito', checkedAt: null, attemptedAt: null })])));
  const list = card(page).locator('details', { hasText: 'Última leitura de cada lei' });
  await expect(list.locator('summary')).toContainText('1 com falha');
  await expect(list).toContainText('Lei Maria da Penha: lida em 28/12/2026');
  await expect(list).toContainText('falhou: o Planalto recusou o acesso deste servidor (403)');
  await expect(list).toContainText('Código de Trânsito: ainda não lida');
  await expect(list.locator('li', { hasText: 'Código Penal' })).not.toContainText('falhou');
});

test('Verificar agora pede a leitura, acompanha lei a lei e diz o resultado; pedido repetido é explicado', async ({ page }) => {
  let sources = [source(), source({ code: 'drogas', name: 'Lei de Drogas' })];
  let refuse = false;
  const calls = await open(page, { ...replies({}), 'GET /penal-watch': () => ({ status: 200, body: watch([], true, false, sources) }),
    'POST /penal-watch/check': () => {
      if (refuse) return { status: 429, body: { error: 'penal_watch_recent' } };
      // A primeira lei termina logo; a segunda, na leitura seguinte da tela, e com falha.
      sources = [source({ checkedAt: '2026-12-29T12:00:01.000Z', attemptedAt: '2026-12-29T12:00:01.000Z' }), sources[1]!];
      setTimeout(() => { sources = [sources[0]!, source({ code: 'drogas', name: 'Lei de Drogas', attemptedAt: '2026-12-29T12:00:03.000Z', failure: 'o Planalto não respondeu a tempo' })]; }, 1500);
      return { status: 202, body: { requestedAt: '2026-12-29T12:00:00.000Z' } };
    } });
  const check = card(page).locator('.un-law-check');
  await check.getByRole('button', { name: 'Verificar agora' }).click();
  await expect(check.getByRole('button', { name: 'Verificando…' })).toBeDisabled();
  await expect(check.getByRole('status')).toContainText('Lendo as leis no Planalto, uma a uma: 1 de 2.');
  await expect(check.getByRole('status')).toContainText('Leitura concluída com falha em 1 lei de 2.', { timeout: 15_000 });
  await expect(card(page)).toContainText('falhou: o Planalto não respondeu a tempo');
  refuse = true;
  await check.getByRole('button', { name: 'Verificar agora' }).click();
  await expect(check.getByRole('alert')).toContainText('há menos de cinco minutos');
  expect(calls.filter((call) => call.key === 'POST /penal-watch/check')).toHaveLength(2);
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
