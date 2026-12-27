/**
 * Ações de uma linha das listas do backoffice.
 *
 * A primeira ação (ver os dados) fica visível, com o nome escrito; as outras vão para o menu
 * "Mais ações", também com nome. O menu é um popover nativo: abre na camada do topo, fecha com
 * Esc ou clique fora e continua dentro da linha no DOM, então os cliques chegam à lista como antes.
 */
const MENU = ".backoffice-row-menu";
const GAP = 4;
let sequence = 0;

const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#039;" })[character]);
const triggerOf = (menu) => menu.previousElementSibling;

/**
 * Botão de ação. label é a ação ("Editar empresa"); subject, o registro, que completa o nome
 * acessível; text, o que aparece no botão quando a ação fica fora do menu ("Ver dados").
 */
export const rowAction = ({ attributes, label, subject = "", text = label, icon = "", danger = false }) =>
    `<button class="fs-btn fs-table-action backoffice-row-action" type="button" ${attributes}${danger ? ' data-tone="danger"' : ""} aria-label="${escapeHtml(`${label} ${subject}`.trim())}">`
    + `${icon ? `<img src="/backoffice/assets/icons/${escapeHtml(icon)}" alt="" />` : ""}<span>${escapeHtml(text)}</span></button>`;

/** Células de ação da linha, na ordem recebida: a primeira visível e as demais no menu. */
export const rowActions = ([first, ...others], subject) => {
    if (!others.length) return first;
    const id = `backoffice-row-menu-${sequence += 1}`;
    return `${first}<button class="fs-btn fs-table-action backoffice-row-action" type="button" popovertarget="${id}" data-row-menu-trigger aria-label="${escapeHtml(`Mais ações de ${subject}`)}"><span>Mais ações</span></button>`
        + `<div class="backoffice-row-menu" id="${id}" popover role="group" aria-label="${escapeHtml(`Mais ações de ${subject}`)}">${others.join("")}</div>`;
};

/** Onde o foco deve parar: uma ação guardada no menu fechado não recebe foco, então vai para "Mais ações". */
export const rowFocusTarget = (element) => {
    const menu = element?.closest?.(MENU);
    return menu ? triggerOf(menu) : element;
};

/** Ação a que o elemento com foco pertence; em "Mais ações", a primeira do menu. */
export const rowActionOf = (element, selector) => element.closest(selector)
    || (element.matches("[data-row-menu-trigger]") ? element.nextElementSibling?.querySelector(selector) : null)
    || null;

if (typeof document !== "undefined") {
    const openMenu = () => document.querySelector(`${MENU}:popover-open`);
    const place = (menu, above = false) => {
        const box = triggerOf(menu).getBoundingClientRect();
        menu.style.right = `${Math.max(8, document.documentElement.clientWidth - box.right)}px`;
        menu.style.top = `${above ? box.top - menu.offsetHeight - GAP : box.bottom + GAP}px`;
    };
    // Os eventos do popover não sobem na árvore: a captura no documento vale para qualquer linha.
    document.addEventListener("beforetoggle", (event) => {
        if (event.target.matches?.(MENU) && event.newState === "open") place(event.target);
    }, true);
    document.addEventListener("toggle", (event) => {
        const menu = event.target;
        if (!menu.matches?.(MENU)) return;
        const open = event.newState === "open";
        triggerOf(menu)?.classList.toggle("is-open", open);
        if (open && menu.getBoundingClientRect().bottom > window.innerHeight - 8) place(menu, true);
    }, true);
    // Antes de a página tratar o clique: o menu fecha e o foco fica em "Mais ações", de onde diálogos e gavetas o devolvem.
    document.addEventListener("click", (event) => {
        const menu = event.target.closest?.(`${MENU} .backoffice-row-action`)?.closest(MENU);
        if (!menu?.matches(":popover-open")) return;
        menu.hidePopover();
        triggerOf(menu)?.focus({ preventScroll: true });
    }, true);
    // Ao rolar, o menu acompanha o botão; se o botão sair da tela, o menu fecha.
    document.addEventListener("scroll", () => {
        const menu = openMenu();
        if (!menu) return;
        const box = triggerOf(menu).getBoundingClientRect();
        if (box.bottom < 0 || box.top > window.innerHeight) menu.hidePopover();
        else place(menu, box.bottom + GAP + menu.offsetHeight > window.innerHeight - 8);
    }, { capture: true, passive: true });
}
