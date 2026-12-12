import { expect, type Locator, type Page } from '@playwright/test';

/**
 * REI-770: o que toda janela modal do sistema deve fazer pelo teclado. Abre a janela, confere `aria-modal` e que o
 * foco entrou nela, anda com Tab e Shift+Tab por mais passos do que ela tem controles (o foco não pode sair),
 * fecha com Escape e confere que o foco voltou ao elemento indicado.
 */
export async function expectModalKeyboard(page: Page, opts: { open: () => Promise<void>; dialog: Locator; returnTo: Locator }) {
  const { open, dialog, returnTo } = opts;
  await open();
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAttribute('aria-modal', 'true');
  const inside = () => dialog.evaluate((element) => element.contains(document.activeElement));
  await expect.poll(inside, { message: 'o foco deve entrar na janela ao abrir' }).toBe(true);

  const steps = (await dialog.locator('a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"])').count()) + 3;
  for (let i = 0; i < steps; i += 1) {
    await page.keyboard.press('Tab');
    expect(await inside(), `Tab ${i + 1}: o foco saiu da janela`).toBe(true);
  }
  for (let i = 0; i < steps; i += 1) {
    await page.keyboard.press('Shift+Tab');
    expect(await inside(), `Shift+Tab ${i + 1}: o foco saiu da janela`).toBe(true);
  }

  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(returnTo).toBeFocused();
}
