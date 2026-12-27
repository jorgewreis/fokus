/*
 * Barra das listas do backoffice (REI-941): a busca fica à vista e os demais filtros abrem no
 * botão "Filtros" (list-filters.js e ListToolbar). scope é a página ou um trecho dela.
 */
const toggleOf = (scope) => scope.locator('.backoffice-filters-toggle').filter({ visible: true }).first();

export async function openFilters(scope) {
    const toggle = toggleOf(scope);
    if (await toggle.getAttribute('aria-expanded') !== 'true') await toggle.press('Enter');
}

export async function closeFilters(scope) {
    const toggle = toggleOf(scope);
    if (await toggle.getAttribute('aria-expanded') === 'true') await toggle.press('Enter');
}

export async function applyFilters(scope) {
    await openFilters(scope);
    await scope.getByRole('button', { name: 'Aplicar', exact: true }).first().click();
}
