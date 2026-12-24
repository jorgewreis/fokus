import { readFileSync } from 'node:fs';

// Specs que carregam uma página do backoffice fora do shell (por data: URL)
// não resolvem importações relativas. Este auxiliar troca a importação da
// paginação compartilhada pelo próprio código dela, sem os `export`, para que a
// spec exercite a marcação real e não uma cópia. O alcance da pausa, que Módulos e
// Planos importam, entra do mesmo jeito.
const PAGINATION_SOURCE = readFileSync(new URL('../../../public/backoffice/assets/js/backoffice-pagination.js', import.meta.url), 'utf8')
    .replace(/^export const /gm, 'const ');
const REACH_IMPORT = 'import { pauseReach } from "./catalog-reach.js";\n';
const REACH_SOURCE = `(() => {\n${readFileSync(new URL('../../../public/backoffice/assets/js/catalog-reach.js', import.meta.url), 'utf8').replace('export const pauseReach =', 'return')}\n})()`;

export function inlineBackofficePagination(source) {
    const match = source.match(/^import \{ ([a-z, ]+) \} from "\.\/backoffice-pagination\.js";\n/m);
    if (!match) throw new Error('A página não importa a paginação compartilhada.');
    return source.replace(match[0], `${PAGINATION_SOURCE}\n`).replace(REACH_IMPORT, () => `const pauseReach = ${REACH_SOURCE};\n`);
}
