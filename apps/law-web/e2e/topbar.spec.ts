import { expect, test, type Page } from '@playwright/test';
import { contrastProblems, installRgb, worstContrast } from './contrast';
import { authorization, mockApi, session, signedIn, type Replies } from './support';

const reader: Replies = {
  ...signedIn,
  'GET /auth/session': { status: 200, body: { ...session, unitTimeZone: 'America/Manaus' } },
  'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: [...authorization.permissions, 'process.read', 'person.read'] } },
  'GET /notices': { status: 200, body: { notices: [], unread: 3, tasksUnread: null } },
};
const palette = (page: Page) => page.getByRole('dialog', { name: 'Paleta de comandos' });

test('shows the trail, the search, the date of the unit and the actions in the banner (REI-891)', async ({ page }) => {
  // 03:30 UTC de 22/12: em Salvador já é terça; em Manaus, o fuso desta unidade, ainda é segunda.
  await page.clock.setFixedTime(new Date('2026-12-22T03:30:00.000Z'));
  await page.setViewportSize({ width: 1440, height: 800 });
  await mockApi(page, reader);
  await page.goto('/expedicoes/relatorios');
  const bar = page.getByRole('banner');
  const trail = bar.getByRole('navigation', { name: 'Trilha de navegação' });
  await expect(trail.getByRole('listitem')).toHaveText(['Início', 'Expedições', 'Relatórios']);
  await expect(trail.locator('[aria-current=page]')).toHaveText('Relatórios');
  await expect(bar.getByRole('search', { name: 'Busca geral' }).getByRole('button')).toBeVisible();
  await expect(bar.getByText('Seg, 21 dez 2026')).toBeVisible();
  await expect(bar.locator('.notice-bell__badge')).toHaveText('3');
  await bar.getByRole('button', { name: 'Mudar para o tema escuro' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-law-theme', 'dark');
  await expect(bar.getByRole('button', { name: 'Mudar para o tema claro' })).toBeVisible();
  await trail.getByRole('link', { name: 'Expedições' }).click();
  await expect(page).toHaveURL(/\/expedicoes$/);
});

test('opens the search with "/", except while typing or when turned off in the help', async ({ page }) => {
  await mockApi(page, reader);
  await page.goto('/expedicoes/tarefas');
  const field = page.getByPlaceholder('Buscar por CNJ, título ou responsável');
  await field.click();
  await page.keyboard.type('12/2026');
  await expect(field).toHaveValue('12/2026');
  await expect(palette(page)).toBeHidden();
  await field.blur();
  await page.keyboard.press('/');
  await expect(palette(page).getByRole('combobox')).toBeFocused();
  await expect(palette(page).getByRole('combobox')).toHaveValue('');
  await page.keyboard.press('Escape');
  await expect(palette(page)).toBeHidden();

  await page.getByRole('button', { name: 'Ajuda' }).click();
  const help = page.getByRole('dialog', { name: 'Ajuda' });
  await help.getByRole('checkbox', { name: 'Abrir a busca com a tecla /' }).uncheck();
  await help.getByRole('button', { name: 'Fechar' }).click();
  await expect(help).toBeHidden();
  await page.reload();
  await expect(page.getByRole('button', { name: /Buscar processo, parte ou ato/ })).toHaveAttribute('aria-keyshortcuts', 'Control+K Meta+K');
  await page.keyboard.press('/');
  await expect(palette(page)).toBeHidden();
});

test('takes the text to the contacts and to the processes, which filter by permission', async ({ page }) => {
  const calls = await mockApi(page, reader);
  await page.goto('/expedicoes/tarefas');
  for (const [place, path, api] of [['nos contatos', '/pessoas/lista', 'GET /people'], ['nos processos', '/processos/acervo', null]] as const) {
    await page.getByRole('button', { name: /Buscar processo, parte ou ato/ }).click();
    await palette(page).getByRole('combobox').fill('Ana Sintética');
    // Um nome não casa com telas: as buscas pelo texto vêm logo, e a primeira já está destacada.
    await expect(palette(page).getByRole('option').first()).toHaveAccessibleName(/Buscar “Ana Sintética” nos processos/);
    await palette(page).getByRole('option', { name: new RegExp(`Buscar “Ana Sintética” ${place}`) }).click();
    await expect(page).toHaveURL(new RegExp(`${path}\\?q=Ana`));
    if (api) await expect.poll(() => calls.some((call) => call.key === api && new URLSearchParams(call.query).get('q') === 'Ana Sintética')).toBe(true);
  }
});

for (const path of ['/pessoas/lista', '/processos/acervo']) {
  test(`repeats a search and shows the whole list again when going back, in ${path}`, async ({ page }) => {
    await mockApi(page, { ...reader, 'GET /people': { status: 200, body: { items: [], nextCursor: null } }, 'GET /processes': { status: 200, body: { processes: [] } } });
    await page.goto(path);
    const field = page.locator('#main-content input[type=search]').first();
    const search = async () => {
      await page.getByRole('button', { name: /Buscar processo, parte ou ato/ }).click();
      await palette(page).getByRole('combobox').fill('Ana Sintética');
      await palette(page).getByRole('option', { name: path.startsWith('/pessoas') ? /nos contatos/ : /nos processos/ }).click();
      await expect(field).toHaveValue('Ana Sintética');
    };
    await search();
    // Repetir a mesma busca depois de mexer no campo a aplica de novo.
    await field.fill('Outra pessoa');
    await search();
    await page.goBack();
    await expect(page).toHaveURL(new RegExp(`${path}$`));
    await expect(field).toHaveValue('');
  });
}

test('does not overlap the search and the actions on a tablet', async ({ page }) => {
  await page.setViewportSize({ width: 820, height: 800 });
  await mockApi(page, reader);
  await page.goto('/expedicoes/tarefas');
  const bar = page.getByRole('banner');
  const search = (await bar.getByRole('button', { name: /Buscar processo, parte ou ato/ }).boundingBox())!;
  const next = (await bar.getByRole('button', { name: /Mudar para o tema/ }).boundingBox())!;
  expect(search.width).toBeGreaterThan(120);
  expect(search.x + search.width).toBeLessThanOrEqual(next.x);
});

test.describe('no celular (REI-922)', () => {
  for (const width of [320, 440, 767]) {
    test(`marca, avisos e conta numa linha e a busca aberta na outra, em ${width} px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await mockApi(page, reader);
      await page.goto('/expedicoes/tarefas');
      const bar = page.getByRole('banner');
      const box = async (name: RegExp | string, role: 'button' | 'link' = 'button') => (await bar.getByRole(role, { name }).boundingBox())!;
      await expect(bar.locator('.notice-bell__badge')).toHaveText('3');
      const [menu, bell, account] = [await box('Abrir menu de navegação'), await box(/Avisos|aviso/), await box(/Menu da sua conta/)];
      for (const button of [menu, bell, account]) {
        expect([button.width, button.height].map(Math.round)).toEqual([44, 44]);
        expect(Math.abs(button.y - menu.y)).toBeLessThan(1);
      }
      const search = await box(/Buscar processo, parte ou ato/);
      expect(search.y).toBeGreaterThan(menu.y + menu.height);
      expect(Math.abs(search.x - menu.x)).toBeLessThan(1);
      expect(Math.abs(search.x + search.width - (account.x + account.width))).toBeLessThan(1);
      // O nome da unidade cabe entre a marca e os avisos, sem cobrir o que está ao lado.
      const unit = (await bar.getByRole('group', { name: 'Contexto da unidade' }).locator('strong').boundingBox())!;
      expect(unit.width).toBeGreaterThan(90);
      expect(unit.x + unit.width).toBeLessThanOrEqual(bell.x);
      // O contador fica fora do desenho do sino, no meio do botão.
      const badge = (await bar.locator('.notice-bell__badge').boundingBox())!;
      expect(badge.x).toBeGreaterThan(bell.x + bell.width / 2);
      expect(badge.y + badge.height).toBeLessThanOrEqual(bell.y + 13);
      await expect(bar.getByRole('navigation', { name: 'Trilha de navegação' })).toBeHidden();
      await expect(bar.locator('time')).toBeHidden();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    });
  }

  test('a ajuda abre pelo menu da conta e devolve o foco a ele', async ({ page }) => {
    await page.setViewportSize({ width: 440, height: 800 });
    await mockApi(page, reader);
    await page.goto('/expedicoes/tarefas');
    const bar = page.getByRole('banner');
    await expect(bar.getByRole('button', { name: 'Ajuda' })).toBeHidden();
    const account = bar.getByRole('button', { name: /Menu da sua conta/ });
    await account.click();
    await bar.getByRole('button', { name: 'Ajuda' }).click();
    const help = page.getByRole('dialog', { name: 'Ajuda' });
    await help.getByRole('button', { name: 'Fechar' }).click();
    await expect(help).toBeHidden();
    await expect(account).toBeFocused();
  });

  for (const theme of ['light', 'dark']) {
    test(`texto legível na barra, tema ${theme === 'light' ? 'claro' : 'escuro'}`, async ({ page }) => {
      await installRgb(page);
      await page.addInitScript((value) => localStorage.setItem('fokus-law.theme', value), theme);
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.setViewportSize({ width: 440, height: 800 });
      await mockApi(page, reader);
      await page.goto('/expedicoes/tarefas');
      const bar = page.locator('.app-topbar');
      await expect(bar.locator('.notice-bell__badge')).toHaveText('3');
      const texts = await worstContrast(page, bar, '.app-topbar');
      expect(texts.map(({ text }) => text)).toEqual(expect.arrayContaining(['FOKUS LAW', '3', 'Buscar processo, parte ou ato…']));
      expect(texts.filter(({ ratio }) => ratio < 4.5)).toEqual([]);
    });
  }
});

for (const theme of ['light', 'dark']) {
  test(`keeps the bar readable, ${theme} theme`, async ({ page }) => {
    await page.addInitScript((value) => localStorage.setItem('fokus-law.theme', value), theme);
    await page.setViewportSize({ width: 1440, height: 800 });
    await mockApi(page, reader);
    await page.goto('/expedicoes/tarefas');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-law-theme', theme);
    // O menu lateral pinta texto branco sobre degradê, que esta medição não compõe; ele tem os próprios testes.
    await page.addStyleTag({ content: '.app-sidebar { display: none !important; }' });
    expect(await contrastProblems(page)).toEqual([]);
  });
}
