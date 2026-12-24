/*
 * Compila as páginas do backoffice escritas em React (resources/js/backoffice) para
 * módulos em public/backoffice/assets/js, que o roteador importa como as demais páginas.
 *
 * O resultado fica no repositório, como o motion.js: a publicação não roda npm. Com
 * --check, nada é gravado, e o comando falha se o arquivo versionado estiver desatualizado.
 */
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
const pages = [{ entry: 'resources/js/backoffice/company-record/index.tsx', output: 'public/backoffice/assets/js/company-record-page.js' }];
const check = process.argv.includes('--check');

for (const { entry, output } of pages) {
    const [result] = await build({
        root,
        configFile: false,
        publicDir: false,
        logLevel: 'warn',
        // Em modo biblioteca o Vite não troca process.env, que não existe no navegador.
        define: { 'process.env.NODE_ENV': '"production"' },
        oxc: { jsx: { runtime: 'automatic', development: false } },
        build: { write: false, minify: true, target: 'es2023', lib: { entry: path.join(root, entry), formats: ['es'], fileName: () => path.basename(output) } },
    });
    const code = result.output.find((chunk) => chunk.type === 'chunk').code;
    const target = path.join(root, output);
    if (!check) {
        await writeFile(target, code);
        console.log(`${output}: ${(code.length / 1024).toFixed(0)} KB`);
    } else if ((await readFile(target, 'utf8').catch(() => '')).replaceAll('\r\n', '\n') !== code) {
        console.error(`${output} está desatualizado. Rode npm run backoffice:react:build e versione o resultado.`);
        process.exitCode = 1;
    }
}
