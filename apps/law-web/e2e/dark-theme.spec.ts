import { expect, test, type Page } from '@playwright/test';
import { contrastProblems } from './contrast';
import { authorization, mockApi, signedIn } from './support';

// O build do CI aponta o site antigo para http://127.0.0.1:3499 (NEXT_PUBLIC_LAW_LEGACY_SITE_ORIGIN).
const SITE = 'http://127.0.0.1:3499';
const lead = { ...signedIn, 'GET /auth/authorization': { status: 200, body: { ...authorization, permissions: [...authorization.permissions, 'audit.read'] } } };
const theme = (page: Page) => page.locator('html');

test('the account menu switches the theme, and the choice survives a reload', async ({ page }) => {
  await mockApi(page, lead);
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/tasks');
  await expect(theme(page)).toHaveAttribute('data-law-theme', 'light');
  // Sem escolha gravada vale o claro, mesmo com o sistema escuro (REI-888).
  await expect(theme(page)).toHaveAttribute('data-theme-choice', 'light');

  await page.getByRole('button', { name: 'Menu da sua conta' }).click();
  const options = page.getByRole('radiogroup', { name: 'Tema' });
  await expect(options.getByRole('radio', { name: 'Claro' })).toHaveAttribute('aria-checked', 'true');
  await options.getByRole('radio', { name: 'Escuro' }).click();
  await expect(theme(page)).toHaveAttribute('data-law-theme', 'dark');
  await expect(theme(page)).toHaveAttribute('data-fs-theme', 'dark');
  await expect(page.locator('body')).toHaveCSS('color-scheme', 'dark');

  await page.reload();
  await expect(theme(page)).toHaveAttribute('data-law-theme', 'dark');
  await expect(theme(page)).toHaveAttribute('data-theme-choice', 'dark');
});

test('the system choice follows the operating system, before the page hydrates', async ({ page }) => {
  await mockApi(page, lead);
  await page.addInitScript(() => localStorage.setItem('fokus-law.theme', 'system'));
  // Registra o tema no DOMContentLoaded: o script do <head> já tem de ter marcado o documento, sem esperar o React.
  await page.addInitScript(() => document.addEventListener('DOMContentLoaded', () => {
    (window as unknown as { themeAtParse: string }).themeAtParse = document.documentElement.dataset.lawTheme ?? 'none';
  }));
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/tasks');
  expect(await page.evaluate(() => (window as unknown as { themeAtParse: string }).themeAtParse)).toBe('dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(theme(page)).toHaveAttribute('data-law-theme', 'light');
});

test('the theme follows the person, not the device (REI-888)', async ({ page, browser }) => {
  const KEY = '/me/view-preferences/theme';
  let saved: unknown = { choice: null };
  const account = { ...lead,
    [`GET ${KEY}`]: () => ({ status: 200, body: saved }),
    [`PUT ${KEY}`]: (_url: URL, body: unknown) => { saved = body; return { status: 204 }; } };
  // O aparelho guardava o escuro de outra pessoa; quem nunca escolheu abre no claro.
  await page.addInitScript(() => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('fokus-law.theme', 'dark'); } });
  const calls = await mockApi(page, account);
  await page.goto('/tasks');
  await expect(theme(page)).toHaveAttribute('data-law-theme', 'light');
  await page.getByRole('button', { name: 'Menu da sua conta' }).click();
  await page.getByRole('radio', { name: 'Escuro' }).click();
  await expect(theme(page)).toHaveAttribute('data-law-theme', 'dark');
  await expect.poll(() => saved).toEqual({ choice: 'dark' });
  expect(calls.find((call) => call.key === `PUT ${KEY}`)?.csrf).toBe('csrf-synthetic');

  const other = await browser.newContext();
  const second = await other.newPage();
  await mockApi(second, account);
  await second.goto(page.url());
  await expect(theme(second)).toHaveAttribute('data-law-theme', 'dark');
  await other.close();
});

test('says when the theme could not be saved in the account', async ({ page }) => {
  await mockApi(page, { ...lead, 'GET /me/view-preferences/theme': { status: 200, body: { choice: null } }, 'PUT /me/view-preferences/theme': { status: 503 } });
  await page.goto('/tasks');
  await page.getByRole('button', { name: 'Menu da sua conta' }).click();
  await page.getByRole('radio', { name: 'Escuro' }).click();
  await expect(theme(page)).toHaveAttribute('data-law-theme', 'dark');
  await expect(page.getByText('não foi possível salvá-lo na sua conta')).toBeVisible();
});

test('the command palette offers the three themes', async ({ page }) => {
  await mockApi(page, lead);
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/tasks');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.keyboard.press('Control+k');
  await page.getByRole('combobox').fill('tema escuro');
  await page.keyboard.press('Enter');
  await expect(theme(page)).toHaveAttribute('data-law-theme', 'dark');
  await page.keyboard.press('Control+k');
  await page.getByRole('combobox').fill('tema');
  await expect(page.getByRole('option', { name: /Tema escuro/ })).toContainText('Em uso');
  await expect(page.getByRole('option', { name: /Tema do sistema/ })).toBeVisible();
});

test.describe('contrast in the dark theme', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('fokus-law.theme', 'dark'));
  });

  for (const [path, ready] of [['/tasks', 'Gestão de Expedições'], ['/sistema/usuarios', 'Usuários'], ['/audit', 'Auditoria']] as const) {
    test(`keeps every text readable on ${path}`, async ({ page }) => {
      await mockApi(page, lead);
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1, name: ready })).toBeVisible();
      await expect(theme(page)).toHaveAttribute('data-law-theme', 'dark');
      expect(await contrastProblems(page)).toEqual([]);
    });
  }

  test('stays readable inside the iframe of the court site', async ({ page }) => {
    await mockApi(page, lead);
    await page.route('http://127.0.0.1:3400/__vara-host', (route) => route.fulfill({
      status: 200, contentType: 'text/html; charset=utf-8', body: `<!doctype html><html lang="pt-BR"><body style="margin:0;background:#fff">
        <iframe title="Fokus Law" src="http://127.0.0.1:3400/tasks" style="position:fixed;inset:0;border:0;width:100%;height:100%"></iframe>
        </body></html>`,
    }));
    await page.goto('http://127.0.0.1:3400/__vara-host');
    await expect(page.frameLocator('iframe[title="Fokus Law"]').getByRole('heading', { level: 1, name: 'Gestão de Expedições' })).toBeVisible();
    const frame = page.frames().find((candidate) => candidate !== page.mainFrame())!;
    expect(await frame.evaluate(() => document.documentElement.dataset.lawTheme)).toBe('dark');
    // O site da Vara é claro: o Law escuro dentro dele precisa pintar o próprio fundo, senão o branco do anfitrião aparece.
    expect(await frame.evaluate(() => getComputedStyle(document.body).backgroundColor)).not.toMatch(/rgba\(0, 0, 0, 0\)|^rgb\(255, 255, 255\)$/);
    expect(await contrastProblems(frame)).toEqual([]);
  });

  test('keeps the court screen light inside the dark Law', async ({ page }) => {
    await mockApi(page, lead);
    await page.route(`${SITE}/**`, (route) => route.fulfill({ contentType: 'text/html', body: '<p>Tela do site</p>' }));
    await page.goto('/legado/guias');
    const frame = page.locator('iframe');
    await expect(frame).toBeVisible();
    await expect(frame).toHaveCSS('background-color', 'rgb(255, 255, 255)');
    await expect(page.frameLocator('iframe').getByText('Tela do site')).toHaveCSS('color', 'rgb(0, 0, 0)');
  });
});

test('in the dark theme titles are a cool white, never lilac; the light theme keeps its purple', async ({ page }) => {
  await mockApi(page, lead);
  for (const [choice, color] of [['dark', 'rgb(247, 251, 255)'], ['light', 'rgb(59, 31, 92)']] as const) {
    await page.addInitScript((value) => localStorage.setItem('fokus-law.theme', value), choice);
    for (const route of ['/tasks', '/analytics', '/expedicoes']) {
      await page.goto(route);
      await expect(theme(page)).toHaveAttribute('data-law-theme', choice);
      await expect(page.locator('.app-main h1').first()).toHaveCSS('color', color);
    }
  }
});
