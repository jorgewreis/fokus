import { expect, test } from '@playwright/test';
import { authorization, mockApi, signedIn } from './support';

const profiles = [
  { profileCode: 'lead', profileName: 'Chefia', role: 'lead' },
  { profileCode: 'server', profileName: 'Servidor', role: 'server' },
];

/** Stateful stand-in for the API: the chosen profile survives the reload the screen does after a switch. */
async function mockProfiles(page: import('@playwright/test').Page) {
  let active: string | null = null;
  const view = () => ({
    ...authorization,
    role: active === 'server' ? 'server' : 'lead',
    permissions: active === 'server' ? ['work.read'] : authorization.permissions,
    availableProfiles: profiles,
    activeProfileCode: active,
  });
  return mockApi(page, {
    ...signedIn,
    'GET /auth/authorization': () => ({ status: 200, body: view() }),
    'PUT /authorization/active-profile': (_url, body) => {
      active = (body as { profileCode: string | null }).profileCode;
      return { status: 200, body: view() };
    },
  });
}

test('switches between the person\'s profiles and shows a notice that goes away by itself', async ({ page }) => {
  const calls = await mockProfiles(page);
  await page.goto('/tasks');
  await page.getByRole('button', { name: /Perfil em uso: Todos os perfis/ }).click();
  await expect(page.getByRole('radiogroup', { name: 'Perfil em uso' })).toBeVisible();
  await expect(page.getByRole('radio', { name: /^Todos os perfis/ })).toHaveAttribute('aria-checked', 'true');
  if (process.env.CAPTURE_DIR) {
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${process.env.CAPTURE_DIR}/perfil-select.png`, clip: { x: 760, y: 0, width: 520, height: 220 } });
    await page.screenshot({ path: `${process.env.CAPTURE_DIR}/perfil-select-tela.png` });
  }
  await page.getByRole('radio', { name: /^Servidor/ }).click();

  const notice = page.getByRole('status').filter({ hasText: 'Atuando como Servidor.' });
  await expect(notice).toBeVisible();
  expect(calls.filter((call) => call.key === 'PUT /authorization/active-profile').map((call) => call.body)).toEqual([{ profileCode: 'server' }]);
  await expect(page.getByRole('button', { name: /Perfil em uso: Servidor/ })).toBeVisible();
  await expect(notice).toBeHidden({ timeout: 9000 });
});

test('goes back to all profiles from the notice', async ({ page }) => {
  const calls = await mockProfiles(page);
  await page.goto('/tasks');
  await page.getByRole('button', { name: /Perfil em uso: Todos os perfis/ }).click();
  await page.getByRole('radio', { name: /^Chefia/ }).click();
  await page.getByRole('button', { name: 'Voltar para todos os perfis' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Atuando com todos os perfis.' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Perfil em uso: Todos os perfis/ })).toBeVisible();
  expect(calls.filter((call) => call.key === 'PUT /authorization/active-profile').map((call) => call.body))
    .toEqual([{ profileCode: 'lead' }, { profileCode: null }]);
});

test('releases the chosen profile on sign out unless the person asked to be remembered', async ({ page }) => {
  const calls = await mockProfiles(page);
  await page.goto('/tasks');
  await page.getByRole('button', { name: /Perfil em uso: Todos os perfis/ }).click();
  await page.getByRole('radio', { name: /^Servidor/ }).click();
  await expect(page.getByRole('button', { name: /Perfil em uso: Servidor/ })).toBeVisible();
  await page.getByRole('button', { name: /Perfil em uso: Servidor/ }).click();
  await page.getByLabel('Lembrar no próximo acesso').uncheck();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Sair', exact: true }).click();
  await expect.poll(() => calls.filter((call) => call.key === 'PUT /authorization/active-profile').map((call) => call.body))
    .toEqual([{ profileCode: 'server' }, { profileCode: null }]);
});

test('closes the profile list on Escape or a click outside, without switching', async ({ page }) => {
  const calls = await mockProfiles(page);
  await page.goto('/tasks');
  const trigger = page.getByRole('button', { name: /Perfil em uso: Todos os perfis/ });
  const list = page.getByRole('radiogroup', { name: 'Perfil em uso' });
  await trigger.click();
  await expect(list).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(list).toBeHidden();
  await expect(trigger).toBeFocused();
  await trigger.click();
  await expect(list).toBeVisible();
  await page.getByRole('heading', { name: 'Gestão de Expedições' }).click();
  await expect(list).toBeHidden();
  expect(calls.filter((call) => call.key === 'PUT /authorization/active-profile')).toEqual([]);
});

test('keeps the profile list inside a narrow screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 760 });
  await mockProfiles(page);
  await page.goto('/tasks');
  await page.getByRole('button', { name: /Perfil em uso: Todos os perfis/ }).click();
  const box = await page.locator('#profile-switcher-menu').boundingBox();
  expect(box).not.toBeNull();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(390);
});

test('a person with a single profile has no switcher', async ({ page }) => {
  await mockApi(page, signedIn);
  await page.goto('/tasks');
  await expect(page.getByRole('heading', { name: 'Gestão de Expedições' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Perfil em uso/ })).toHaveCount(0);
});
