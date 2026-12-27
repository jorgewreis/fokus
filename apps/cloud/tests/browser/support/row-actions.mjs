import { expect } from '@playwright/test';

/*
 * Ações das linhas do backoffice (REI-941): a primeira fica à vista e as outras no menu
 * "Mais ações" (row-actions.js). Os localizadores por papel precisam de includeHidden,
 * porque a ação só existe na árvore de acessibilidade com o menu aberto.
 */
export const rowMenuTrigger = (action) => action.locator('xpath=ancestor::tr[1]').locator('[data-row-menu-trigger]');

/** Abre o menu da linha e devolve a ação, pronta para o clique. */
export async function openRowMenu(action) {
    await rowMenuTrigger(action).click();
    await expect(action).toBeVisible();
    return action;
}

/** A lista pode ser redesenhada com o menu aberto (busca em curso), e ele fecha: reabre e tenta de novo. */
export async function clickRowAction(action, options) {
    await expect(async () => {
        if (!await action.isVisible()) await rowMenuTrigger(action).click({ timeout: 2000 });
        await action.click({ timeout: 2000, ...options });
    }).toPass({ timeout: 20_000 });
}

/** Só pelo teclado, com o foco em "Mais ações": Enter abre o menu, Tab chega à ação e Enter a executa. */
export async function chooseRowAction(page, action) {
    await expect(rowMenuTrigger(action)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(action).toBeVisible();
    for (let step = 0; step < 6 && !await action.evaluate((element) => element === document.activeElement); step += 1) await page.keyboard.press('Tab');
    await expect(action).toBeFocused();
    await page.keyboard.press('Enter');
}
