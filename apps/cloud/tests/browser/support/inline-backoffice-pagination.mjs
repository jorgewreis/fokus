import { readFileSync } from 'node:fs';

// Specs que carregam uma página do backoffice fora do shell (por data: URL)
// não resolvem importações relativas. Este auxiliar troca a importação da
// paginação compartilhada pelo próprio código dela, sem os `export`, para que a
// spec exercite a marcação real e não uma cópia. O alcance da pausa, que Módulos e
// Planos importam, e as ações das linhas entram do mesmo jeito.
const PAGINATION_SOURCE = readFileSync(new URL('../../../public/backoffice/assets/js/backoffice-pagination.js', import.meta.url), 'utf8')
    .replace(/^export const /gm, 'const ');
const REACH_IMPORT = 'import { pauseReach } from "./catalog-reach.js";\n';
const REACH_SOURCE = `(() => {\n${readFileSync(new URL('../../../public/backoffice/assets/js/catalog-reach.js', import.meta.url), 'utf8').replace('export const pauseReach =', 'return')}\n})()`;

const ROW_ACTIONS_IMPORT = /^import \{ [A-Za-z, ]+ \} from "\.\/row-actions\.js";\n/m;
const ROW_ACTIONS_SOURCE = `const { rowAction, rowActionOf, rowActions, rowFocusTarget } = (() => {\n${readFileSync(new URL('../../../public/backoffice/assets/js/row-actions.js', import.meta.url), 'utf8').replace(/^export const /gm, 'const ')}\nreturn { rowAction, rowActionOf, rowActions, rowFocusTarget };\n})();\n`;

export function inlineBackofficePagination(source) {
    const match = source.match(/^import \{ ([a-z, ]+) \} from "\.\/backoffice-pagination\.js";\n/m);
    if (!match) throw new Error('A página não importa a paginação compartilhada.');
    return source.replace(match[0], `${PAGINATION_SOURCE}\n`).replace(REACH_IMPORT, () => `const pauseReach = ${REACH_SOURCE};\n`).replace(ROW_ACTIONS_IMPORT, () => ROW_ACTIONS_SOURCE);
}
