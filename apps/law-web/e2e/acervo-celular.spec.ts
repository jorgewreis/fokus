import { expect, test, type Page } from '@playwright/test';
import { installRgb, worstContrast } from './contrast';
import { authorization, mockApi, signedIn, type Replies } from './support';

// REI-923: no celular, o Acervo é uma lista de cartões, e os filtros ficam num painel que sobe da base.
const item = (n: number, more: object = {}) => ({
  id: `p${n}`, cnj: `000000${n}-00.2026.8.05.0001`, className: 'Medidas Protetivas de Urgência (Lei Maria da Penha) - Criminal', confidentialityLevel: 0,
  lastConsultedAt: null, lastConsultedSource: null, hasNews: false, situationEditable: true, situation: { text: 'Em andamento', movement: null, date: null, origin: 'manual' },
  subjects: ['Associação para a Produção e Tráfico e Condutas Afins', 'Ameaça'], createdAt: '2026-12-01T12:00:00.000Z',
  sector: { id: 's1', name: 'Cartório', since: null, origin: null, act: null }, ...more,
});
const items = [item(1, { hasNews: true }), item(2, { hasNews: true, situation: null, confidentialityLevel: 3 }), item(3), item(4, { className: null, subjects: [], sector: null })];
const replies: Replies = {
  ...signedIn,
  'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: [...authorization.permissions, 'process.read', 'process.create'] } },
  'GET /processes': { status: 200, body: { processes: items } },
  'GET /process-sectors': { status: 200, body: { sectors: [{ id: 's1', name: 'Cartório' }, { id: 's2', name: 'Gabinete' }] } },
  'GET /processes/summary': { status: 200, body: { total: 1300, withNews: 2, noSituation: 1, restricted: 1, recent: 0, situations: [], classes: [{ label: 'Ação Penal', value: 700 }], generatedAt: '2026-12-10T12:00:00.000Z' } },
};
async function open(page: Page, width = 440, path = '/processos/acervo') {
  await page.setViewportSize({ width, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const calls = await mockApi(page, replies);
  await page.goto(path);
  await expect(page.getByRole('button', { name: items[0]!.cnj, exact: true })).toBeVisible();
  return calls;
}
const card = (page: Page, n: number) => page.locator('.processes-table tbody tr').nth(n);

for (const width of [320, 440, 767]) {
  test(`cartões sem número quebrado nem rolagem lateral, em ${width} px`, async ({ page }) => {
    await open(page, width);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    for (let n = 0; n < items.length; n += 1) {
      const number = card(page, n).getByRole('button', { name: items[n]!.cnj, exact: true });
      expect((await number.boundingBox())!.height).toBeLessThanOrEqual(22);
      const box = (await card(page, n).boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
      expect(box.height).toBeLessThan(width === 320 ? 165 : 150);
    }
    await expect(page.getByRole('combobox')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Exibir' })).toBeHidden();
  });
}

test('o cartão mostra novidade, situação e sigilo, e abre o processo em qualquer ponto', async ({ page }) => {
  await open(page);
  await expect(page.getByRole('heading', { level: 1, name: 'Acervo' })).toBeVisible();
  await expect(page.locator('.phone-list__heading')).toContainText('4 processos');
  await expect(page.getByRole('link', { name: 'Novo processo' })).toHaveAttribute('href', '/processos/novo');
  await expect(card(page, 0).getByText('Novo', { exact: true })).toBeVisible();
  await expect(card(page, 1).getByText('Sem situação')).toBeVisible();
  await expect(card(page, 1).getByText('Sigilo médio')).toBeVisible();
  await expect(card(page, 0).getByText('Público')).toBeHidden();
  const box = (await card(page, 2).boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height - 8);
  await expect(page).toHaveURL(new RegExp(`cnj=${items[2]!.cnj}`));
  await expect(page.getByRole('dialog', { name: 'Detalhe do processo' })).toBeVisible();
});

test('os filtros abrem no painel, valem na hora e viram etiquetas removíveis', async ({ page }) => {
  const calls = await open(page);
  const trigger = page.getByRole('button', { name: /^Filtros/ });
  await trigger.click();
  const panel = page.getByRole('dialog', { name: 'Filtros' });
  await expect(panel.getByRole('combobox')).toHaveCount(7);
  await panel.getByLabel('Filtrar por setor', { exact: true }).selectOption('s1');
  await expect(page).toHaveURL(/setor=s1/);
  await panel.getByLabel('Filtrar por situação').selectOption('Em andamento');
  await expect.poll(() => calls.some((call) => call.key === 'GET /processes' && call.query.includes('sector=s1') && call.query.includes('situation='))).toBe(true);
  await panel.getByRole('button', { name: 'Ver 4 processos' }).click();
  await expect(panel).toBeHidden();
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveAccessibleName('Filtros, 2 ativos');
  const chips = page.getByRole('group', { name: 'Filtros ativos' });
  await chips.getByRole('button', { name: 'Remover Setor: Cartório' }).click();
  await expect(page).not.toHaveURL(/setor=/);
  await expect(trigger).toHaveAccessibleName('Filtros, 1 ativo');
  await chips.getByRole('button', { name: 'Limpar' }).click();
  await expect(page).toHaveURL(/\/processos\/acervo$/);
  await expect(chips).toHaveCount(0);
  await trigger.click();
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(trigger).toBeFocused();
});

test('marca novidades em lote pelos cartões', async ({ page }) => {
  await open(page);
  await page.getByRole('checkbox', { name: `Selecionar processo ${items[0]!.cnj}` }).check({ force: true });
  const batch = page.getByRole('region', { name: 'Ações em lote' });
  await expect(batch).toContainText('1 com novidade selecionado');
  await batch.getByRole('button', { name: 'Selecionar todos com novidade' }).click();
  await expect(batch).toContainText('2 com novidade selecionados');
  await expect(page.getByRole('dialog', { name: 'Detalhe do processo' })).toHaveCount(0);
});

for (const theme of ['light', 'dark']) {
  test(`texto legível nos cartões e no painel, tema ${theme === 'light' ? 'claro' : 'escuro'}`, async ({ page }) => {
    await installRgb(page);
    await page.addInitScript((value) => localStorage.setItem('fokus-law.theme', value), theme);
    await open(page, 440, '/processos/acervo?setor=s1');
    const poor = async (root: string) => (await worstContrast(page, page.locator(root), root)).filter(({ ratio }) => ratio < 4.5);
    await expect.poll(() => poor('.app-main')).toEqual([]);
    await page.getByRole('button', { name: /^Filtros/ }).click();
    await expect(page.getByRole('dialog', { name: 'Filtros' })).toBeVisible();
    await expect.poll(() => poor('.acervo-filters')).toEqual([]);
  });
}

test.describe('com o dedo', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 560 } });
  // Relatado no iPhone em 31/12/2026: a ficha não rolava até o fim, a página de trás andava no lugar dela, e a dica do primeiro botão cobria as abas.
  test('a ficha do processo rola até o fim, a página de trás fica parada e nenhuma dica cobre as abas', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await mockApi(page, { ...replies, 'GET /processes': { status: 200, body: { processes: Array.from({ length: 12 }, (_, index) => item(index + 1)) } } });
    await page.goto('/processos/acervo');
    await page.getByRole('button', { name: items[0]!.cnj, exact: true }).tap();
    const dialog = page.getByRole('dialog', { name: 'Detalhe do processo' });
    await expect(dialog.getByText('Prazos no recesso').or(dialog.getByText('Situação', { exact: true })).first()).toBeAttached();
    const box = (await dialog.boundingBox())!;
    expect(box.y + box.height).toBeLessThanOrEqual(560);
    await expect(page.getByRole('tooltip')).toHaveCount(0);
    const before = await page.evaluate(() => window.scrollY);
    const client = await page.context().newCDPSession(page);
    const swipeUp = async () => {
      const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', y?: number) => client.send('Input.dispatchTouchEvent', { type, touchPoints: y === undefined ? [] : [{ x: 195, y }] });
      await touch('touchStart', 450);
      for (let y = 430; y >= 150; y -= 20) await touch('touchMove', y);
      await touch('touchEnd');
    };
    // O segundo gesto encontra a ficha já no fim: é nele que a página de trás andava.
    await swipeUp();
    const scroll = dialog.locator('.pd-scroll');
    await expect.poll(() => scroll.evaluate((element) => Math.round(element.scrollHeight - element.clientHeight - element.scrollTop))).toBeLessThanOrEqual(1);
    await swipeUp();
    expect(await page.evaluate(() => window.scrollY)).toBe(before);
    // Fechada a ficha, a lista volta a rolar.
    await dialog.getByRole('button', { name: 'Fechar' }).tap();
    await expect(dialog).toHaveCount(0);
    await swipeUp();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(before);
  });

  // Relatado por Jorge em 31/12/2026: nas linhas com lápis, o texto ficava no alto e o botão, mais baixo.
  for (const width of [360, 820]) {
    test(`nome, valor e lápis ficam na mesma altura em cada linha da ficha, com ${width} px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      const detail = { ...items[0], organizationId: 'org', unitId: 'unit', defendantName: null, legalPriorities: [{ code: 'elderly', weight: 1 }], competence: 'criminal' };
      await mockApi(page, { ...replies, [`GET /processes/${items[0]!.cnj}`]: { status: 200, body: detail } });
      await page.goto('/processos/acervo');
      await page.getByRole('button', { name: items[0]!.cnj, exact: true }).first().tap();
      const dialog = page.getByRole('dialog', { name: 'Detalhe do processo' });
      await expect(dialog.getByRole('button', { name: 'Editar classe' })).toBeVisible();
      const apart = await dialog.locator('.pd-row').evaluateAll((rows) => rows.map((row) => {
        const middles = [...row.querySelectorAll('dt, .pd-value, .pd-pencil')].map((part) => { const box = part.getBoundingClientRect(); return box.top + box.height / 2; });
        return Math.max(...middles) - Math.min(...middles);
      }));
      expect(apart.length).toBeGreaterThan(5);
      expect(Math.max(...apart)).toBeLessThanOrEqual(1);
      await dialog.screenshot({ path: `/tmp/ficha-alinhada-${width}.png` });
      // Em edição, o nome fica no alto, junto do campo.
      await dialog.getByRole('button', { name: 'Editar classe' }).tap();
      const editing = dialog.locator('.pd-row.is-editing');
      const [name, line] = [await editing.locator('dt').boundingBox(), await editing.boundingBox()];
      expect(name!.y - line!.y).toBeLessThanOrEqual(2);
    });
  }
});
