import { expect, test, type Page } from '@playwright/test';
import { installRgb, worstContrast } from './contrast';
import { authorization, mockApi, signedIn, type Replies } from './support';

// REI-924: o Acervo tem páginas numeradas, com o mesmo controle no computador e no celular.
const TOTAL = 120;
const cnjOf = (n: number) => `${String(n).padStart(7, '0')}-00.2026.8.05.0001`;
const item = (n: number) => ({
  id: `p${n}`, cnj: cnjOf(n), className: 'Classe sintética', confidentialityLevel: 0, lastConsultedAt: null, lastConsultedSource: null,
  hasNews: n % 50 === 1, situationEditable: true, situation: null, subjects: ['Assunto sintético'], createdAt: '2026-12-01T12:00:00.000Z',
  sector: { id: 's1', name: 'Cartório', since: null, origin: null, act: null },
});
const all = Array.from({ length: TOTAL }, (_, n) => item(n + 1));
const replies: Replies = {
  ...signedIn,
  'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: [...authorization.permissions, 'process.read', 'process.create'] } },
  // Como a API: filtra, conta e responde a última página quando a pedida passou do fim.
  'GET /processes': (url) => {
    const q = url.searchParams.get('q') ?? '';
    const found = all.filter((process) => process.cnj.startsWith(q)).slice(0, url.searchParams.has('sector') ? 60 : TOTAL);
    const page = Math.min(Number(url.searchParams.get('page') ?? 1), Math.max(Math.ceil(found.length / 50), 1));
    return { status: 200, body: { processes: found.slice((page - 1) * 50, page * 50), total: found.length, page, pageSize: 50 } };
  },
  'GET /process-sectors': { status: 200, body: { sectors: [{ id: 's1', name: 'Cartório' }] } },
};
async function open(page: Page, width: number, path = '/processos/acervo') {
  await page.setViewportSize({ width, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const calls = await mockApi(page, replies);
  await page.goto(path);
  await expect(page.locator('.processes-table tbody tr').first()).toBeVisible();
  return calls;
}
const pager = (page: Page) => page.getByRole('navigation', { name: 'Paginação' });
const process = (page: Page, n: number) => page.getByRole('button', { name: cnjOf(n), exact: true });

for (const width of [320, 440, 1280]) {
  test(`anda pelas páginas e escolhe uma direto, em ${width} px`, async ({ page }) => {
    await open(page, width);
    const nav = pager(page);
    const footer = page.locator('.processes-pages');
    await expect(footer).toContainText('1–50 de 120 processos');
    await expect(nav.getByRole('button', { name: 'Anterior' })).toBeDisabled();
    await nav.getByRole('button', { name: 'Próxima' }).click();
    await expect(page).toHaveURL(/pagina=2/);
    await expect(process(page, 51)).toBeVisible();
    await expect(process(page, 1)).toHaveCount(0);
    await expect(footer).toContainText('51–100 de 120 processos');
    // A troca leva ao começo da lista, com o foco nela e sem a barra superior por cima.
    const list = page.getByRole('region', { name: 'Lista de processos' });
    await expect(list).toBeFocused();
    await expect(process(page, 51)).toBeInViewport();
    const bar = (await page.getByRole('banner').first().boundingBox())!;
    expect((await list.boundingBox())!.y).toBeGreaterThanOrEqual(bar.y + bar.height - 1);
    await nav.getByLabel('Página').selectOption('3');
    await expect(footer).toContainText('101–120 de 120 processos');
    await expect(nav.getByRole('button', { name: 'Próxima' })).toBeDisabled();
    await expect(nav).toContainText('de 3');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    if (width < 768) {
      for (const control of [nav.getByRole('button', { name: 'Anterior' }), nav.getByLabel('Página')]) expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
  });
}

test('abrir um processo e voltar mantém a página e a busca', async ({ page }) => {
  await open(page, 1280);
  const search = page.getByLabel('Buscar por CNJ ou nome da parte');
  await search.fill('0000');
  await pager(page).getByRole('button', { name: 'Próxima' }).click();
  await process(page, 60).click();
  await expect(page.getByRole('dialog', { name: 'Detalhe do processo' })).toBeVisible();
  await expect(page).toHaveURL(/pagina=2/);
  await page.goto('/processos/painel');
  await page.goBack();
  await expect(process(page, 51)).toBeVisible();
  await expect(search).toHaveValue('0000');
  await expect(page.locator('.processes-pages')).toContainText('51–100 de 120');
  const reopened = page.getByRole('dialog', { name: 'Detalhe do processo' });
  await expect(reopened).toBeVisible();
  // O card só ouve o Escape depois de receber o foco, um instante depois de aparecer.
  await expect(reopened.locator(':focus')).toHaveCount(1);
  // Trocar de página com o card aberto fecha o card, sem buscar pelo processo que ficou para trás.
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Detalhe do processo' })).toHaveCount(0);
  await expect(page).toHaveURL(/pagina=2/);
  await pager(page).getByRole('button', { name: 'Próxima' }).click();
  await expect(process(page, 101)).toBeVisible();
  await expect(search).toHaveValue('0000');
});

test('nova busca ou filtro volta à primeira página, e uma página só dispensa o controle', async ({ page }) => {
  const calls = await open(page, 1280, '/processos/acervo?pagina=3');
  await expect(process(page, 101)).toBeVisible();
  await page.getByLabel('Filtrar por setor', { exact: true }).selectOption('s1');
  await expect(page.locator('.processes-pages')).toContainText('1–50 de 60');
  await expect(page).not.toHaveURL(/pagina=/);
  await pager(page).getByRole('button', { name: 'Próxima' }).click();
  await expect(process(page, 51)).toBeVisible();
  await page.getByLabel('Buscar por CNJ ou nome da parte').fill('0000005');
  await expect(process(page, 5)).toBeVisible();
  await expect(pager(page)).toHaveCount(0);
  expect(calls.some((call) => call.key === 'GET /processes' && call.query.includes('q=0000005') && call.query.includes('page='))).toBe(false);
});

test('endereço com página além do fim mostra a última; página inválida, a primeira', async ({ page }) => {
  await open(page, 1280, '/processos/acervo?pagina=99');
  await expect(page.locator('.processes-pages')).toContainText('101–120 de 120');
  await page.goto('/processos/acervo?pagina=abc');
  await expect(page.locator('.processes-pages')).toContainText('1–50 de 120');
});

test('a seleção em lote não atravessa páginas', async ({ page }) => {
  await open(page, 1280);
  await page.getByRole('checkbox', { name: `Selecionar processo ${cnjOf(1)}` }).check({ force: true });
  await expect(page.getByRole('region', { name: 'Ações em lote' })).toBeVisible();
  await pager(page).getByRole('button', { name: 'Próxima' }).click();
  await expect(process(page, 51)).toBeVisible();
  await expect(page.getByRole('region', { name: 'Ações em lote' })).toHaveCount(0);
});

for (const theme of ['light', 'dark']) {
  test(`controle legível, tema ${theme === 'light' ? 'claro' : 'escuro'}`, async ({ page }) => {
    await installRgb(page);
    await page.addInitScript((value) => localStorage.setItem('fokus-law.theme', value), theme);
    await open(page, 440, '/processos/acervo?pagina=2');
    await expect.poll(async () => (await worstContrast(page, page.locator('.processes-pages'), '.processes-pages')).filter(({ ratio }) => ratio < 4.5)).toEqual([]);
  });
}
