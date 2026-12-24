import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { HOLD_TO_MOVE_MS } from '../lib/press-hold';

const APP = fileURLToPath(new URL('.', import.meta.url));
const cssFiles = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
  const path = join(dir, entry.name);
  return entry.isDirectory() ? cssFiles(path) : entry.name.endsWith('.css') ? [path] : [];
});

/** Separa por vírgula fora de parênteses: cada item é uma transição ou animação. */
function items(value: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let current = '';
  for (const char of value) {
    if (char === '(') depth += 1;
    if (char === ')') depth -= 1;
    if (char === ',' && depth === 0) { out.push(current); current = ''; } else current += char;
  }
  return [...out, current];
}

/** A duração é o primeiro tempo do item fora de parênteses; o segundo, se houver, é o atraso. */
function rawDuration(item: string): string | null {
  if (/--(law|fs)-motion-duration/.test(item)) return null;
  // Repetição (infinite ou mais de uma vez) é um ritmo próprio, como carregando e ao vivo.
  if (/\binfinite\b|(?<![\w.(-])(?:[2-9]|\d{2,})(?![\w.%])/.test(item.replace(/\([^()]*\)/g, ''))) return null;
  const outside = item.replace(/\([^()]*\)/g, '');
  const time = outside.match(/(?<![\w.-])(\d*\.?\d+)(ms|s)\b/);
  if (!time) return null;
  const ms = Number(time[1]) * (time[2] === 's' ? 1000 : 1);
  return ms < 20 ? null : time[0];
}

describe('motion scale', () => {
  it('times every transition and animation with the --law-motion-duration-* scale', () => {
    const loose = cssFiles(APP).flatMap((file) => {
      const css = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
      return [...css.matchAll(/(?<![\w-])(?:transition|animation)(?:-duration)?\s*:\s*([^;{}]+)/g)]
        .flatMap((match) => items(match[1]!).map(rawDuration).filter(Boolean))
        .map((time) => `${file.slice(APP.length).replaceAll('\\', '/')}: ${time}`);
    });
    // Use var(--law-motion-duration-quick|fast|base|slow|slower), definidas em typography.css.
    expect(loose).toEqual([]);
  });

  it('never defines a token through itself, which makes it invalid and drops every rule that uses it', () => {
    const cycles = cssFiles(APP).flatMap((file) => [...readFileSync(file, 'utf8').matchAll(/(--[\w-]+)\s*:\s*var\(\s*\1\s*[,)]/g)]
      .map((match) => `${file.slice(APP.length).replaceAll('\\', '/')}: ${match[1]}`));
    expect(cycles).toEqual([]);
  });

  it('fills the hold bar in the same time the card takes to come loose', () => {
    expect(readFileSync(join(APP, 'typography.css'), 'utf8')).toContain(`--law-motion-duration-hold: ${HOLD_TO_MOVE_MS}ms;`);
  });

  it('keeps the shortest steps on the Fokus Styles scale', () => {
    const css = readFileSync(join(APP, 'typography.css'), 'utf8');
    expect(css).toContain('--law-motion-duration-quick: var(--fs-motion-duration-fast);');
    expect(css).toContain('--law-motion-duration-fast: var(--fs-motion-duration-normal);');
  });
});
