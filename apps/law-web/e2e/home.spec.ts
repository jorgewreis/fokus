import { expect, test, type Page, type Route } from '@playwright/test';

// Synthetic responses, intercepted only in this test. The web app must have been built with
// NEXT_PUBLIC_LAW_API_BASE_URL=http://127.0.0.1:3401.
const API = 'http://127.0.0.1:3401';
const cors = {
  'access-control-allow-origin': 'http://127.0.0.1:3400',
  'access-control-allow-credentials': 'true',
};

type Reply = { status: number; body?: unknown };

const signedIn: Record<string, Reply> = {
  'GET /auth/session': { status: 200, body: { subject: 'lead-synthetic', displayName: 'Chefia Sintética', unitName: 'Unidade Sintética', mfaMethods: ['totp'], authenticatedAt: 0, tenant: { organizationId: 'org', unitId: 'unit' } } },
  'GET /auth/authorization': { status: 200, body: { role: 'lead', moduleEnabled: true, permissions: ['work.read', 'work.assign'], substitute: false } },
  'GET /auth/csrf': { status: 200, body: { token: 'csrf-synthetic' } },
  'POST /auth/logout': { status: 204 },
};

async function mockApi(page: Page, replies: Record<string, Reply>) {
  const calls: Array<{ key: string; csrf: string | undefined }> = [];
  await page.route(`${API}/**`, async (route: Route) => {
    const request = route.request();
    const key = `${request.method()} ${new URL(request.url()).pathname}`;
    calls.push({ key, csrf: request.headers()['x-csrf-token'] });
    const reply = replies[key] ?? { status: 404, body: { error: 'not_found' } };
    await route.fulfill({ status: reply.status, headers: cors, contentType: 'application/json', body: reply.body === undefined ? '' : JSON.stringify(reply.body) });
  });
  return calls;
}

async function mockLogin(page: Page) {
  await page.route('**/auth/login', (route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: '<h1>Login sintético</h1>' }));
}

test('shows the unit, the user and the access of the real session', async ({ page }) => {
  await mockApi(page, signedIn);
  await page.goto('/');

  await expect(page).toHaveTitle('Fokus Law | Vara');
  await expect(page.getByRole('heading', { name: 'Gestão de Expedições' })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Contexto da unidade' })).toContainText('Unidade Sintética');
  await expect(page.getByRole('group', { name: 'Sua sessão' })).toContainText('Chefia Sintética');
  await expect(page.getByText('Atribuir responsáveis')).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Navegação principal' }).getByRole('link')).toHaveCount(1);
});

test('names a user the Cloud has not named yet and explains a missing profile', async ({ page }) => {
  await mockApi(page, {
    ...signedIn,
    'GET /auth/session': { status: 200, body: { ...(signedIn['GET /auth/session']!.body as object), displayName: null } },
    'GET /auth/authorization': { status: 403, body: { error: 'profile_unavailable' } },
  });
  await page.goto('/');

  await expect(page.getByRole('group', { name: 'Sua sessão' })).toContainText('Sem nome cadastrado');
  await expect(page.getByRole('status')).toContainText('não tem perfil nesta unidade');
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
  await page.getByRole('button', { name: 'Sair' }).click();

  await expect(page).toHaveURL(/\/signed-out$/);
  await expect(page.getByRole('heading', { name: 'Você saiu do Fokus Law' })).toBeVisible();
  expect(calls.find((call) => call.key === 'POST /auth/logout')?.csrf).toBe('csrf-synthetic');
});

test('offers a retry when the service fails', async ({ page }) => {
  const replies: Record<string, Reply> = { ...signedIn, 'GET /auth/session': { status: 503, body: { error: 'authentication_unavailable' } } };
  await mockApi(page, replies);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Não foi possível carregar sua sessão' })).toBeVisible();

  replies['GET /auth/session'] = signedIn['GET /auth/session']!;
  await page.getByRole('button', { name: 'Tentar novamente' }).click();
  await expect(page.getByRole('heading', { name: 'Gestão de Expedições' })).toBeVisible();
});

test('offers a visible skip link and focusable navigation', async ({ page }) => {
  await mockApi(page, signedIn);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Gestão de Expedições' })).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Pular para o conteúdo' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#main-content')).toBeFocused();
});
