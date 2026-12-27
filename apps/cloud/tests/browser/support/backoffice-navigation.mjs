import { expect } from '@playwright/test';

/*
 * Navega como a pessoa usuária: pela área e pelas páginas dela (ou, no
 * celular, pelo menu do cabeçalho). A área e o rótulo vêm do registro de
 * páginas do próprio backoffice (window.BackofficeNavigation), nunca de uma
 * lista copiada no teste. REI-792 etapa 4a.
 */
export async function navigationTarget(page, pageId) {
    return page.evaluate((id) => {
        const navigation = window.BackofficeNavigation;
        const model = navigation.model(window.__backofficeAdmin, window.__backofficePermissions);
        const group = model.find((item) => item.pages.some((entry) => entry.id === id));
        return group ? { group: group.id, groupLabel: group.label, home: group.pages[0].id } : null;
    }, pageId);
}

export async function navigateByMenu(page, pageId) {
    const target = await navigationTarget(page, pageId);
    if (!target) throw new Error(`A página ${pageId} não aparece no menu deste perfil.`);

    const mobileOpen = page.locator('[data-backoffice-mobile-open]');
    if (await mobileOpen.isVisible()) {
        await mobileOpen.click();
        const dialog = page.locator('#backoffice-mobile-navigation');
        await expect(dialog).toBeVisible();
        await dialog.locator(`[data-page-link="${pageId}"]`).click();
        await expect(dialog).toBeHidden();
    } else {
        // Fora da área, o link dela abre a primeira página.
        if (await page.locator(`[data-area-pages="${target.group}"]`).count() === 0) {
            await areas(page).locator(`[data-area="${target.group}"]`).click();
            await expect(page.locator('#page-content')).toHaveAttribute('data-backoffice-page', target.home);
            if (target.home === pageId) return;
        }
        const toggle = page.locator('[data-backoffice-panel-toggle]');
        if (await toggle.getAttribute('aria-expanded') !== 'true') await toggle.click();
        await page.locator(`#sidebar [data-sidebar-item="${pageId}"]`).click();
    }
    await expect(page.locator('#page-content')).toHaveAttribute('data-backoffice-page', pageId);
}

/** O menu lateral, com as áreas e as páginas da área aberta. */
export const areas = (page) => page.getByRole('navigation', { name: 'Áreas', exact: true });

/** Menu em repouso: aberto a partir de 1280 px, recolhido abaixo e fora da tela no celular. */
export async function expectNavigationAtRest(page, width) {
    if (width <= 760) {
        await expect(page.locator('#sidebar')).toBeHidden();
        await expect(page.locator('[data-backoffice-mobile-open]')).toHaveAttribute('aria-expanded', 'false');
        return;
    }
    await expect(areas(page)).toBeVisible();
    await expect(page.locator('[data-backoffice-panel-toggle]')).toHaveAttribute('aria-expanded', String(width >= 1280));
}

/** As abas da área só aparecem com o menu lateral recolhido ou no celular: aberto, ele já mostra as páginas (REI-941). */
export async function showAreaTabs(page) {
    const toggle = page.locator('[data-backoffice-panel-toggle]');
    if (await toggle.isVisible() && await toggle.getAttribute('aria-expanded') === 'true') await toggle.press('Enter');
}
