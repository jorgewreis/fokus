/**
 * Barra das páginas de lista: a busca fica à vista e os demais filtros abrem no botão "Filtros",
 * que mostra quantos estão aplicados. As páginas chamam sync() ao aplicar, limpar ou restaurar
 * os filtros. Nas páginas em React, a mesma barra é o componente ListToolbar.
 */
(() => {
    const TOGGLE = "[data-filters-toggle]";
    const panelOf = (toggle) => document.getElementById(toggle.getAttribute("aria-controls"));
    const setOpen = (toggle, open) => {
        toggle.setAttribute("aria-expanded", String(open));
        panelOf(toggle).hidden = !open;
    };

    const sync = (form, applied) => {
        const toggle = form?.querySelector(TOGGLE);
        if (!toggle) return;
        const total = applied ?? [...panelOf(toggle).querySelectorAll("input, select")].filter((field) => field.value.trim()).length;
        const badge = toggle.querySelector("[data-filters-count]");
        badge.textContent = total || "";
        badge.hidden = !total;
        if (total) toggle.setAttribute("aria-label", `Filtros, ${total} ${total === 1 ? "aplicado" : "aplicados"}`);
        else toggle.removeAttribute("aria-label");
    };

    document.addEventListener("click", (event) => {
        const toggle = event.target.closest?.(TOGGLE);
        if (toggle) setOpen(toggle, toggle.getAttribute("aria-expanded") !== "true");
    });
    // Campo inválido em filtro recolhido (data incompleta, por exemplo): abre para o aviso aparecer.
    document.addEventListener("invalid", (event) => {
        const toggle = event.target.form?.querySelector(TOGGLE);
        if (toggle && panelOf(toggle).contains(event.target)) setOpen(toggle, true);
    }, true);

    window.BackofficeFilters = { sync };
})();
