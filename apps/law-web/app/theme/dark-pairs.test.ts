import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { darkVariant } from './dark-color';

const APP = fileURLToPath(new URL('..', import.meta.url));
const cssFiles = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
  const path = join(dir, entry.name);
  return entry.isDirectory() ? cssFiles(path) : entry.name.endsWith('.css') ? [path] : [];
});

/** Remove os pares light-dark(...) já declarados, com parênteses aninhados, e os comentários. */
function withoutPairs(css: string): string {
  let text = css.replace(/\/\*[\s\S]*?\*\//g, '');
  for (let start = text.indexOf('light-dark('); start !== -1; start = text.indexOf('light-dark(')) {
    let depth = 0;
    let end = start + 'light-dark'.length;
    for (; end < text.length; end += 1) {
      if (text[end] === '(') depth += 1;
      if (text[end] === ')' && --depth === 0) break;
    }
    text = text.slice(0, start) + text.slice(end + 1);
  }
  return text;
}

// O laranja do foco é o mesmo nos dois temas: contrasta com o fundo claro e com o escuro.
const SAME_IN_BOTH = new Set(['#ed9b33']);
const COLOR = /#[0-9a-fA-F]{3,8}\b|rgba?\([^()]*\)|(?<![\w-])(?:white|black)(?![\w-])/g;

describe('dark mode pairs', () => {
  it('give every color in the stylesheets its dark counterpart', () => {
    const missing = cssFiles(APP).flatMap((file) => {
      const declarations = withoutPairs(readFileSync(file, 'utf8')).replace(/[^{}]*\{/g, '{');
      return (declarations.match(COLOR) ?? []).filter((color) => !SAME_IN_BOTH.has(color.toLowerCase()))
        .map((color) => `${file.slice(APP.length)}: ${color}`);
    });
    // Para uma cor nova, escreva light-dark(<cor>, <darkVariant(cor)>) — ou um token que já tenha o par.
    expect(missing).toEqual([]);
  });

  it('keep colors out of the components: a color in .tsx/.ts never gets its dark pair', () => {
    // Cor em componente vai por token (styles.css, chart-tokens.css). Exceções: a exportação do gráfico, que
    // converte cores para o canvas e tem reservas para quando o token falta, e o próprio cálculo do tema.
    const allowed = new Set(['analytics/chart-export.ts']);
    const scripts = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) return entry.name === 'theme' ? [] : scripts(path);
      return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : [];
    });
    const found = scripts(APP).flatMap((file) => {
      const name = file.slice(APP.length).replaceAll('\\', '/');
      if (allowed.has(name)) return [];
      return (readFileSync(file, 'utf8').match(/['"`]#[0-9a-fA-F]{3,8}\b|rgba?\(\s*\d/g) ?? []).map((color) => `${name}: ${color}`);
    });
    expect(found).toEqual([]);
  });

  it('turn on the dark color scheme from the document mark', () => {
    expect(readFileSync(join(APP, 'styles.css'), 'utf8')).toContain(':root[data-law-theme="dark"] { color-scheme: dark; }');
    expect(darkVariant('#fff')).toBe('oklch(0.245 0.012 300)');
  });
});
