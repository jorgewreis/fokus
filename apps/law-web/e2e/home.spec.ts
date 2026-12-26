import { expect, test } from '@playwright/test';
import { mockApi, mockLogin, preferences, session, signedIn, type Replies } from './support';

/** O Painel geral lê a própria disposição; sem ela o painel mostraria o aviso de falha. */
const withHome = (replies: Replies): Replies => ({
  ...replies,
  'GET /me/view-preferences/home': { status: 200, body: { version: 1, cards: [] } },
  'PUT /me/view-preferences/home': { status: 204 },
  'GET /home/settings': { status: 200, body: { locked: [], canManage: false } },
});

test.describe('touch controls for the general dashboard', () => {
  test.use({ hasTouch: true, viewport: { width: 375, height: 800 } });

  test('resizes a locked card with a tap while keeping the unit removal rule (REI-827)', async ({ page }) => {
    const locked = { id: 'exp.mine', x: 0, y: 0, w: 3, h: 2 };
    const store = { version: 1, cards: [locked, { id: 'exp.overdue', x: 3, y: 0, w: 3, h: 2 }] };
    const calls = await mockApi(page, {
      ...withHome(signedIn),
      'GET /home/settings': { status: 200, body: { locked: [locked.id], canManage: false } },
      'GET /me/view-preferences/home': { status: 200, body: store },
    });
    await page.goto('/');
    await expect(page.getByRole('img', { name: 'Cartão fixado pela chefia' })).toBeVisible();
    await page.getByText('Ajustar disposição', { exact: true }).tap();
    await page.getByRole('combobox', { name: 'Cartão' }).selectOption(locked.id);
    await page.getByRole('button', { name: 'Aumentar largura' }).tap();
    await expect(page.getByRole('status').filter({ hasText: '4 colunas e 3 linhas' })).toBeVisible();
    await expect.poll(() => calls.find((call) => call.key === 'PUT /me/view-preferences/home')?.body)
      .toMatchObject({ cards: expect.arrayContaining([expect.objectContaining({ ...locked, w: 4, h: 3 })]) });
    const fixedCard = page.getByRole('article').filter({ has: page.getByRole('img', { name: 'Cartão fixado pela chefia' }) });
    await expect(fixedCard.getByRole('button', { name: /Remover o cartão/ })).toHaveCount(0);
  });
});

test('shows the general dashboard during a settings failure and recovers it without saving (REI-827)', async ({ page }) => {
  const replies = withHome(signedIn);
  replies['GET /home/settings'] = { status: 503 };
  const calls = await mockApi(page, replies);
  await page.goto('/');
  await expect(page.getByText('Exibindo a disposição padrão temporariamente.', { exact: false })).toBeVisible();
  await expect(page.getByRole('article', { name: 'Minhas tarefas', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Adicionar cartão' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Renomear o cartão/ })).toHaveCount(0);
  replies['GET /home/settings'] = { status: 200, body: { locked: [], canManage: false } };
  await page.getByRole('button', { name: 'Tentar ler novamente' }).click();
  await expect(page.getByRole('heading', { name: 'Nenhum cartão no painel' })).toBeVisible();
  expect(calls.some((call) => call.key === 'PUT /me/view-preferences/home')).toBe(false);
});

test('shows the unit, the user and the access of the real session', async ({ page }) => {
  await mockApi(page, withHome(signedIn));
  await page.goto('/');

  await expect(page).toHaveTitle('Fokus Law | Vara');
  // A raiz é o Painel geral, com os cartões que a pessoa escolheu.
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('heading', { name: /^(Bom dia|Boa tarde|Boa noite), Chefia$/, level: 1 })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Contexto da unidade' })).toContainText('Unidade Sintética');
  // Só o primeiro nome no card do menu; o inteiro fica na dica (Jorge, 24/12/2026).
  const person = page.getByRole('group', { name: 'Sua sessão' }).locator('strong');
  await expect(person).toHaveText('Chefia');
  await expect(person).toHaveAttribute('title', 'Chefia Sintética');
  // A Agenda é de consulta para quem lê qualquer coisa, então Gestão do Sistema aparece no trilho (REI-716).
  await expect(page.getByRole('navigation', { name: 'Navegação principal' }).getByRole('button', { name: 'Sistema' })).toHaveCount(1);
  // O Início leva direto ao painel: não abre lista nem mostra subitem (Jorge, 26/12/2026).
  const menu = page.getByRole('navigation', { name: 'Navegação principal' });
  await expect(menu.locator('.module-panel__link')).toHaveCount(0);
  await expect(menu.getByRole('link', { name: 'Início', exact: true })).toHaveAttribute('aria-current', 'page');
});

test('names a user the Cloud has not named yet and explains a missing profile', async ({ page }) => {
  await mockApi(page, {
    ...signedIn,
    'GET /auth/session': { status: 200, body: { ...session, displayName: null } },
    'GET /auth/authorization': { status: 403, body: { error: 'profile_unavailable' } },
  });
  await page.goto('/');

  await expect(page.getByRole('group', { name: 'Sua sessão' })).toContainText('Sem nome cadastrado');
  await expect(page.getByRole('status').filter({ hasText: 'não tem perfil nesta unidade' })).toBeVisible();
});

test('sends an unauthenticated visitor to the login', async ({ page }) => {
  await mockLogin(page);
  await mockApi(page, { 'GET /auth/session': { status: 401, body: { error: 'unauthenticated' } } });
  await page.goto('/');

  await expect(page).toHaveURL(/\/auth\/login$/);
});

test('stops redirecting when the session is refused right after a login', async ({ page }) => {
  await mockLogin(page);
  await mockApi(page, { 'GET /auth/session': { status: 401, body: { error: 'unauthenticated' } } });
  await page.goto('/');
  await expect(page).toHaveURL(/\/auth\/login$/);
  await page.goto('/');

  await expect(page.getByRole('heading', { name: 'Entre para continuar' })).toBeVisible();
  await expect(page).toHaveURL(/3400\/$/);
});

test('signs out with the CSRF token and does not start a new login', async ({ page }) => {
  const calls = await mockApi(page, signedIn);
  await page.goto('/');
  await page.getByRole('button', { name: 'Menu da sua conta' }).click();
  await page.getByRole('button', { name: 'Sair' }).click();

  await expect(page).toHaveURL(/\/signed-out$/);
  await expect(page.getByRole('heading', { name: 'Você saiu do Fokus Law' })).toBeVisible();
  expect(calls.find((call) => call.key === 'POST /auth/logout')?.csrf).toBe('csrf-synthetic');
});

test('offers a retry when the service fails', async ({ page }) => {
  const replies: Replies = { ...withHome(signedIn), 'GET /auth/session': { status: 503, body: { error: 'authentication_unavailable' } } };
  await mockApi(page, replies);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Não foi possível carregar sua sessão' })).toBeVisible();

  replies['GET /auth/session'] = signedIn['GET /auth/session']!;
  await page.getByRole('button', { name: 'Tentar novamente' }).click();
  await expect(page.getByRole('heading', { name: /^(Bom dia|Boa tarde|Boa noite), Chefia$/, level: 1 })).toBeVisible();
});

test('offers a visible skip link and focusable navigation', async ({ page }) => {
  await mockApi(page, withHome(signedIn));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /^(Bom dia|Boa tarde|Boa noite), Chefia$/, level: 1 })).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Pular para o conteúdo' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#main-content')).toBeFocused();
});

test('keeps the light theme even when the saved preference says dark, and offers no theme button', async ({ page }) => {
  await mockApi(page, { ...signedIn, 'GET /me/view-preferences/tasks': { status: 200, body: { ...preferences, theme: 'dark' } } });
  await page.goto('/tasks');
  await expect(page.locator('html')).toHaveAttribute('data-law-theme', 'light');
  await page.getByRole('button', { name: 'Display' }).click();
  await expect(page.getByRole('button', { name: /^Tema/ })).toHaveCount(0);
});

for (const theme of ['light', 'dark']) {
  test(`shows the official symbol in the menu, mobile header and sign-in, ${theme} theme (REI-890)`, async ({ page }) => {
    await page.addInitScript((value) => localStorage.setItem('fokus-law.theme', value), theme);
    await mockApi(page, withHome(signedIn));
    // O desenho é o fundo do elemento, um por tema: confere que o arquivo carrega e tem definição para telas de alta densidade.
    const loaded = async (element: HTMLElement) => {
      const image = new Image();
      image.src = /url\("([^"]+)"\)/.exec(getComputedStyle(element).backgroundImage)![1]!;
      await image.decode();
      return `${/symbol-(\w+)\.webp/.exec(image.src)![1]} ${image.naturalWidth >= element.offsetWidth * 2}`;
    };
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('data-law-theme', theme);
    const brand = page.getByRole('link', { name: 'Fokus Law, início' });
    const menu = page.locator('.app-sidebar .law-navigation__brand');
    await expect(menu).toContainText('Gestão Jurídica • SaaS Penal');
    await expect.poll(() => menu.locator('.fokus-symbol').evaluate(loaded)).toBe(`${theme} true`);
    await expect(menu.locator('.fokus-symbol')).toHaveAttribute('aria-hidden', 'true');
    await page.setViewportSize({ width: 375, height: 800 });
    await expect(brand).toHaveText('FOKUS LAW');
    await expect.poll(() => brand.locator('.fokus-symbol').evaluate(loaded)).toBe(`${theme} true`);
    await page.goto('/signed-out');
    await expect.poll(() => page.getByRole('img', { name: 'Fokus', exact: true }).evaluate(loaded)).toBe(`${theme} true`);
  });
}

test('turns the symbol into the aurora while the pointer is over the brand', async ({ page }) => {
  await mockApi(page, signedIn);
  await page.goto('/expedicoes');
  const symbol = page.locator('.law-navigation__brand .fokus-symbol');
  const aurora = () => symbol.evaluate((element) => { const style = getComputedStyle(element, '::after'); return `${style.opacity} ${style.animationPlayState}`; });
  await expect(symbol).toBeVisible();
  await page.mouse.move(700, 500);
  await expect.poll(aurora).toBe('0 paused');
  await page.getByRole('link', { name: 'Fokus Law, início' }).hover();
  await expect.poll(aurora).toBe('1 running');
  await page.mouse.move(700, 500);
  await expect.poll(aurora).toBe('0 paused');
});
