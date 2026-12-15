// Paginação única do backoffice (REI-793).
//
// Cada página continua dona do seu container, do clique e do foco; este módulo
// só monta a marcação, para que todas tenham o mesmo formato acessível:
// - o item atual é um botão com aria-current="page", rótulo "Página N de M" e
//   sem o atributo de navegação, então clicar nele não recarrega nada;
// - "Página anterior" e "Próxima página" ficam desabilitados nas pontas;
// - o atributo de navegação (data-<nome>-page) é o mesmo que a página já ouvia.
//
// Módulo ES importado pelas páginas, como o records-drawer.js. Os testes que
// carregam uma página fora do shell trocam a importação pelo conteúdo deste
// arquivo (tests/browser/support/inline-backoffice-pagination.mjs).
const positive = (value, fallback) => {
    const number = Math.trunc(Number(value));
    return Number.isFinite(number) && number > 0 ? number : fallback;
};

export const bounds = (current, last) => {
    const lastPage = positive(last, 1);
    return { current: Math.min(lastPage, positive(current, 1)), last: lastPage };
};

const escapeAttribute = (value) => String(value)
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");

const ATTRIBUTE_PATTERN = /^data-[a-z][a-z0-9-]*$/;

const options = (config) => {
    const attribute = String(config?.attribute || "");
    if (!ATTRIBUTE_PATTERN.test(attribute)) {
        throw new TypeError(`backoffice-pagination: atributo inválido "${attribute}".`);
    }
    const value = typeof config.value === "function" ? config.value : (page) => page;
    return { attribute, value, ...bounds(config.current, config.last) };
};

// apps/cloud/AGENTS.md: setas são PNG do Streamline Ultimate, nunca caracteres.
const arrow = (direction) =>
    `<img src="/assets/icons/Keyboard-Arrow-${direction}--Streamline-Ultimate.png" alt="" width="16" height="16">`;
const ICON_PREVIOUS = arrow("Left");
const ICON_NEXT = arrow("Right");

const navButton = ({ attribute, value }, page, label, icon, disabled) =>
    `<li class="fs-page-item"><button class="fs-page-link" type="button" ${attribute}="${escapeAttribute(value(page))}" aria-label="${label}"${disabled ? " disabled" : ""}>${icon}</button></li>`;

const currentItem = (current, last) =>
    `<li class="fs-page-item is-active"><button class="fs-page-link" type="button" aria-current="page" aria-label="Página ${current} de ${last}">${current}</button></li>`;

// Anterior, atual e próxima. Usado nas listas do backoffice.
export const compact = (config) => {
    const state = options(config);
    const { current, last } = state;
    return `<ul class="fs-pagination fs-pagination-compact">${navButton(state, current - 1, "Página anterior", ICON_PREVIOUS, current <= 1)}${currentItem(current, last)}${navButton(state, current + 1, "Próxima página", ICON_NEXT, current >= last)}</ul>`;
};

// Janela de até cinco números, com a primeira e a última página nas pontas.
// O item atual mantém o atributo, porque a página de interessados devolve o
// foco a ele depois de recarregar.
export const numbered = (config) => {
    const state = options(config);
    const { current, last, attribute, value } = state;
    const start = Math.max(1, Math.min(current - 2, last - 4));
    const numbers = Array.from({ length: Math.min(5, last) }, (_, index) => start + index);
    const item = (page, label, active = false) =>
        `<li class="fs-page-item${active ? " is-active" : ""}"><button class="fs-page-link" type="button" ${attribute}="${escapeAttribute(value(page))}"${active ? ` aria-current="page" aria-label="Página ${page} de ${last}"` : ""}>${label}</button></li>`;
    return `<ul class="fs-pagination">${current > 1 ? item(current - 1, "Anterior") : ""}${start > 1 ? item(1, "1") : ""}${numbers.map((page) => item(page, page, page === current)).join("")}${numbers.at(-1) < last ? item(last, last) : ""}${current < last ? item(current + 1, "Próxima") : ""}</ul>`;
};

// Scripts clássicos dos fragmentos (como o de interessados) não podem usar
// import, porque o roteador os executa de novo a cada visita. O shell carrega
// este módulo uma vez e eles usam a mesma API pelo window.
if (typeof window !== "undefined") {
    window.BackofficePagination = Object.freeze({ bounds, compact, numbered });
}
