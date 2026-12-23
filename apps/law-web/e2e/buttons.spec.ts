import { expect, test } from '@playwright/test';
import { mockApi, signedIn } from './support';

for (const theme of ['light', 'dark']) {
  test(`o neon do botão fica discreto em repouso e acende com o mouse e com o foco, tema ${theme}`, async ({ page }) => {
    await page.addInitScript((value) => localStorage.setItem('fokus-law.theme', value), theme);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    // Sem resposta para a tarefa, a tela oferece "Tentar novamente".
    await mockApi(page, { ...signedIn, 'GET /workspaces/all/tasks': { status: 500, body: {} }, 'GET /workspaces/space/tasks': { status: 500, body: {} } });
    await page.goto('/tasks');
    const button = page.getByRole('button', { name: 'Tentar novamente' }).first();
    await expect(button).toHaveClass(/act-retry/);
    await expect(button).toHaveCSS('box-shadow', 'none');
    const rest = await button.evaluate((element) => getComputedStyle(element).borderTopColor);
    await button.hover();
    await expect(button).not.toHaveCSS('box-shadow', 'none');
    expect(await button.evaluate((element) => getComputedStyle(element).borderTopColor)).not.toBe(rest);
    await page.mouse.move(0, 0);
    await expect(button).toHaveCSS('box-shadow', 'none');
    await page.keyboard.press('Tab');
    await button.focus();
    await expect(button).not.toHaveCSS('box-shadow', 'none');
  });
}
