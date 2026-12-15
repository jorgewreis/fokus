import { expect } from '@playwright/test';

/*
 * Navega como a pessoa usuária: pelo trilho de módulos e pelo painel (ou, no
 * celular, pelo menu do cabeçalho). O grupo e o rótulo vêm do registro de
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
        // Fora do grupo, o módulo do trilho abre a primeira página do grupo.
        if (await page.locator(`#backoffice-panel [data-panel-group="${target.group}"]`).count() === 0) {
            await page.getByRole('navigation', { name: 'Módulos', exact: true }).getByRole('link', { name: target.groupLabel }).click();
            await expect(page.locator('#page-content')).toHaveAttribute('data-backoffice-page', target.home);
            if (target.home === pageId) return;
        }
        const toggle = page.locator('[data-backoffice-panel-toggle]');
        if (await toggle.getAttribute('aria-expanded') !== 'true') await toggle.click();
        await page.locator(`#backoffice-panel [data-sidebar-item="${pageId}"]`).click();
    }
    await expect(page.locator('#page-content')).toHaveAttribute('data-backoffice-page', pageId);
}

/** Menu em repouso: painel aberto a partir de 1280 px, recolhido abaixo e fora da tela no celular. */
export async function expectNavigationAtRest(page, width) {
    if (width <= 760) {
        await expect(page.locator('#sidebar')).toBeHidden();
        await expect(page.locator('[data-backoffice-mobile-open]')).toHaveAttribute('aria-expanded', 'false');
        return;
    }
    await expect(page.getByRole('navigation', { name: 'Módulos', exact: true })).toBeVisible();
    await expect(page.locator('[data-backoffice-panel-toggle]')).toHaveAttribute('aria-expanded', String(width >= 1280));
}
