import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// REI-777: o CSS do Law só guarda regras que alguma tela desenha. Regra morta pesa no CSS inicial de toda rota que
// carrega o arquivo dela, sem ninguém notar.
const APP = fileURLToPath(new URL('.', import.meta.url));
const UI = fileURLToPath(new URL('../../../packages/ui/src/', import.meta.url));
const walk = (dir: string, keep: (name: string) => boolean): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
  const path = join(dir, entry.name);
  if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : walk(path, keep);
  return keep(entry.name) ? [path] : [];
});

const code = [...walk(APP, (name) => /\.(tsx?|mjs)$/.test(name) && !/\.test\./.test(name)), ...walk(UI, (name) => /\.tsx?$/.test(name) && !/\.test\./.test(name))]
  .map((file) => readFileSync(file, 'utf8')).join('\n');
// Classes que bibliotecas põem no DOM (o Law só as estiliza).
const THIRD_PARTY = /^(react-grid|react-draggable|react-resizable)/;

const used = new Map<string, boolean>();
function isUsed(name: string): boolean {
  const cached = used.get(name);
  if (cached !== undefined) return cached;
  const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\-]/g, '\\$&');
  let found = THIRD_PARTY.test(name) || new RegExp(`(^|[^\\w-])${escape(name)}(?![\\w-])`).test(code);
  // Classe montada no código, como `inbox__icon--${tom}`: basta o prefixo aparecer seguido da parte variável.
  for (let end = name.lastIndexOf('-'); !found && end > 0; end = name.lastIndexOf('-', end - 1)) {
    found = new RegExp(`${escape(name.slice(0, end + 1))}(\\$\\{|'\\s*\\+|"\\s*\\+|\`)`).test(code);
  }
  used.set(name, found);
  return found;
}

/** Seletores de cada regra (sem @media, @keyframes e passos de keyframes). */
function selectorLists(css: string): string[] {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/url\([^)]*\)/g, 'url()');
  return [...clean.matchAll(/([^{};]+)\{/g)].map((match) => match[1].trim()).filter((selector) => !selector.startsWith('@'));
}

/** Separa por vírgula fora de parênteses. */
function topLevel(list: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let current = '';
  for (const char of list) {
    if (char === '(') depth += 1;
    if (char === ')') depth -= 1;
    if (char === ',' && depth === 0) { out.push(current); current = ''; } else current += char;
  }
  return [...out, current];
}

const classes = (text: string) => (text.match(/\.[a-zA-Z_][\w-]*/g) ?? []).map((cls) => cls.slice(1));

/** Um seletor não casa com nada se uma classe dele não é usada; em :is()/:where() basta uma alternativa viva, e :not() não conta. */
function matchesNothing(selector: string): boolean {
  let rest = selector.replace(/:not\((?:[^()]|\([^()]*\))*\)/g, '');
  const groups: string[] = [];
  rest = rest.replace(/:(?:is|where)\(((?:[^()]|\([^()]*\))*)\)/g, (_, inner: string) => { groups.push(inner); return ''; });
  if (classes(rest).some((cls) => !isUsed(cls))) return true;
  return groups.some((inner) => topLevel(inner).every((alternative) => matchesNothing(alternative)));
}

describe('CSS usage', () => {
  it('keeps only rules whose classes some component renders', () => {
    const dead = walk(APP, (name) => name.endsWith('.css')).flatMap((file) => selectorLists(readFileSync(file, 'utf8'))
      .filter((list) => /\.[a-zA-Z_]/.test(list) && topLevel(list).every(matchesNothing))
      .map((list) => `${relative(APP, file).replace(/\\/g, '/')}: ${list}`));
    expect(dead).toEqual([]);
  });

  it('notices a class that no component renders', () => {
    expect(isUsed('inbox__row')).toBe(true);
    expect(isUsed('inbox__icon--red')).toBe(true);
    expect(isUsed('perm4-grid')).toBe(false);
    expect(matchesNothing('.inbox__row:not(.perm4-grid)')).toBe(false);
    expect(matchesNothing(':is(.perm4-grid, .inbox__row) span')).toBe(false);
    expect(matchesNothing('.inbox__row .perm4-grid')).toBe(true);
  });
});
