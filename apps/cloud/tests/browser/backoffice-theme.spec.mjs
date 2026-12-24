import { readFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';

// Modo escuro do admin (REI-792, etapa 6). theme-boot.js, no <head>, põe data-theme no <html>
// a partir da escolha guardada ou do sistema; o menu da conta oferece Claro, Escuro e Sistema.
const storageKey = 'fokus-cloud-admin.theme';
const html = (page) => page.locator('html');
const openAccountMenu = async (page) => {
    await page.locator('.admin-user-details').click();
    await expect(page.locator('#admin-user-menu')).toBeVisible();
    return page.getByRole('radiogroup', { name: 'Tema' });
};
const canvasColor = (page) => page.locator('body').evaluate((body) => getComputedStyle(body).backgroundColor);

test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
});

test('sem escolha guardada, o tema segue o esquema de cores do sistema', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto('/backoffice/empresas');
    await expect(page.locator('#page-content')).toHaveAttribute('data-backoffice-page', 'companies');
    await expect(html(page)).toHaveAttribute('data-theme', 'dark');
    await expect(html(page)).toHaveAttribute('data-theme-choice', 'system');
    const dark = await canvasColor(page);

    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto('/backoffice/empresas');
    await expect(html(page)).toHaveAttribute('data-theme', 'light');
    expect(await canvasColor(page)).not.toBe(dark);
    const choice = (await openAccountMenu(page)).getByRole('radio', { name: 'Sistema' });
    await expect(choice).toHaveAttribute('aria-checked', 'true');
});

test('a escolha do menu fica guardada depois de recarregar a página', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto('/backoffice/empresas');
    const group = await openAccountMenu(page);
    await group.getByRole('radio', { name: 'Escuro' }).click();
    await expect(html(page)).toHaveAttribute('data-theme', 'dark');
    expect(await page.evaluate((key) => localStorage.getItem(key), storageKey)).toBe('dark');

    await page.reload();
    await expect(page.locator('#page-content')).toHaveAttribute('data-backoffice-page', 'companies');
    await expect(html(page)).toHaveAttribute('data-theme', 'dark');
    await expect((await openAccountMenu(page)).getByRole('radio', { name: 'Escuro' })).toHaveAttribute('aria-checked', 'true');

    // Escolha explícita vence o sistema.
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.getByRole('radio', { name: 'Claro' }).click();
    await page.reload();
    await expect(html(page)).toHaveAttribute('data-theme', 'light');
});

test('em Sistema, o tema muda quando o esquema de cores do sistema muda', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto('/backoffice/empresas');
    await expect(html(page)).toHaveAttribute('data-theme', 'light');
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect(html(page)).toHaveAttribute('data-theme', 'dark');
    await page.emulateMedia({ colorScheme: 'light' });
    await expect(html(page)).toHaveAttribute('data-theme', 'light');

    // Com escolha fixa, a mudança do sistema não troca o tema.
    await (await openAccountMenu(page)).getByRole('radio', { name: 'Claro' }).click();
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect(html(page)).toHaveAttribute('data-theme', 'light');
    await page.getByRole('radio', { name: 'Sistema' }).click();
    await expect(html(page)).toHaveAttribute('data-theme', 'dark');
});

test('só o <html> leva data-theme, inclusive com gaveta, diálogo e menu suspenso abertos', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto('/backoffice/empresas');
    await expect(page.locator('#page-content')).toHaveAttribute('data-backoffice-page', 'companies');
    await page.getByRole('button', { name: 'Nova empresa' }).click();
    await expect(page.locator('body > #company-drawer')).toBeVisible();
    const strays = await page.evaluate(() => [...document.querySelectorAll('[data-theme]')]
        .filter((element) => element !== document.documentElement)
        .map((element) => `${element.tagName.toLowerCase()}#${element.id}.${element.className}`));
    expect(strays).toEqual([]);
    // Componentes do Fokus Styles levados para o <body> herdam o tema por data-fs-theme.
    await expect(html(page)).toHaveAttribute('data-fs-theme', 'dark');
});

test('o tema se escolhe só pelo teclado e Escape fecha o menu da conta', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto('/backoffice/empresas');
    await expect(page.locator('#page-content')).toHaveAttribute('data-backoffice-page', 'companies');
    const account = page.locator('.admin-user-details');
    await account.focus();
    await page.keyboard.press('Enter');
    await expect(account).toHaveAttribute('aria-expanded', 'true');

    // Só o item marcado entra no Tab (radiogroup da WAI-ARIA).
    const system = page.getByRole('radio', { name: 'Sistema' });
    await page.keyboard.press('Tab');
    await expect(system).toBeFocused();
    await page.keyboard.press('ArrowDown');
    const light = page.getByRole('radio', { name: 'Claro' });
    await expect(light).toBeFocused();
    await expect(light).toHaveAttribute('aria-checked', 'true');
    await expect(system).toHaveAttribute('aria-checked', 'false');
    await expect(html(page)).toHaveAttribute('data-theme', 'light');
    await page.keyboard.press('ArrowDown');
    const dark = page.getByRole('radio', { name: 'Escuro' });
    await expect(dark).toBeFocused();
    await expect(html(page)).toHaveAttribute('data-theme', 'dark');
    await page.keyboard.press('End');
    await expect(system).toBeFocused();
    await page.keyboard.press('Home');
    await expect(light).toBeFocused();
    await expect(page.getByRole('radio', { checked: true })).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(page.locator('#admin-user-menu')).toBeHidden();
    await expect(account).toBeFocused();
    await expect(account).toHaveAttribute('aria-expanded', 'false');
});

test('telas sem o shell (ativar, confirmar e-mail, redefinir autenticador) também seguem o tema', async ({ page }) => {
    // O servidor de fixtures responde index.html para todo /backoffice/*; estas telas vêm do disco.
    await page.route(/\/backoffice\/(ativar|confirmar-email|redefinir-autenticador)\.html$/, async (route) => {
        const file = new URL(`../../public${new URL(route.request().url()).pathname}`, import.meta.url);
        await route.fulfill({ contentType: 'text/html; charset=utf-8', body: await readFile(file, 'utf8') });
    });
    await page.emulateMedia({ colorScheme: 'dark' });
    for (const path of ['/backoffice/ativar.html', '/backoffice/confirmar-email.html', '/backoffice/redefinir-autenticador.html']) {
        await page.goto(path);
        await expect(html(page), path).toHaveAttribute('data-theme', 'dark');
        expect(await page.locator('body [data-theme]').count(), path).toBe(0);
    }
});
