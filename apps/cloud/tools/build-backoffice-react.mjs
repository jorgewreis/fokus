/*
 * Compila as páginas do backoffice escritas em React (resources/js/backoffice) para
 * módulos em public/backoffice/assets/js, que o roteador importa como as demais páginas.
 *
 * O que as páginas têm em comum (React e resources/js/backoffice/shared) sai uma vez só, em
 * react-shared-<hash>.js. O hash muda com o conteúdo, porque esse import não leva ?v=.
 *
 * O resultado fica no repositório, como o motion.js: a publicação não roda npm. Com
 * --check, nada é gravado, e o comando falha se algum arquivo versionado estiver desatualizado.
 */
import { readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
const directory = 'public/backoffice/assets/js';
const pages = ['billing-queue', 'catalog', 'company-record', 'health', 'suggestions', 'team', 'today'];
const check = process.argv.includes('--check');

const [result] = await build({
    root,
    configFile: false,
    publicDir: false,
    logLevel: 'warn',
    // Em modo biblioteca o Vite não troca process.env, que não existe no navegador.
    define: { 'process.env.NODE_ENV': '"production"' },
    oxc: { jsx: { runtime: 'automatic', development: false } },
    build: {
        write: false,
        minify: true,
        target: 'es2023',
        lib: {
            entry: Object.fromEntries(pages.map((name) => [`${name}-page`, path.join(root, `resources/js/backoffice/${name}/index.tsx`)])),
            formats: ['es'],
            fileName: (_format, name) => `${name}.js`,
        },
        rolldownOptions: { output: { chunkFileNames: 'react-shared-[hash].js' } },
    },
});
const chunks = result.output.filter((chunk) => chunk.type === 'chunk');
const stale = (await readdir(path.join(root, directory))).filter((name) => name.startsWith('react-shared-') && !chunks.some(({ fileName }) => fileName === name));

if (check) {
    for (const { fileName, code } of chunks) {
        const current = await readFile(path.join(root, directory, fileName), 'utf8').catch(() => '');
        if (current.replaceAll('\r\n', '\n') !== code) stale.push(fileName);
    }
    for (const name of stale) {
        console.error(`${directory}/${name} está desatualizado. Rode npm run backoffice:react:build e versione o resultado.`);
        process.exitCode = 1;
    }
} else {
    for (const name of stale) await rm(path.join(root, directory, name));
    for (const { fileName, code } of chunks) {
        await writeFile(path.join(root, directory, fileName), code);
        console.log(`${directory}/${fileName}: ${(code.length / 1024).toFixed(0)} KB`);
    }
}
