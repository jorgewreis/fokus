import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compile } from 'sass';
import { describe, expect, it } from 'vitest';

const APP = fileURLToPath(new URL('.', import.meta.url));
const UI = fileURLToPath(new URL('../../../packages/ui/src', import.meta.url));
const PACKAGE = dirname(createRequire(import.meta.url).resolve('fokus-styles/package.json'));

const sources = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
  const path = join(dir, entry.name);
  if (entry.isDirectory()) return sources(path);
  return /\.(tsx?|css)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : [];
});

const classesIn = (css: string) => new Set([...css.matchAll(/\.(-?[A-Za-z_][\w-]*)/g)].map((match) => match[1]));

describe('Fokus Styles parcial (app/fokus-styles.scss)', () => {
  const subset = classesIn(compile(join(APP, 'fokus-styles.scss'), { loadPaths: [PACKAGE] }).css);
  const full = classesIn(readFileSync(join(PACKAGE, 'dist/css/fokus.css'), 'utf8'));

  it('keeps every Fokus Styles class the Law uses', () => {
    // Uma classe fs-* do pacote usada no Law (não `--fs-*`, que é variável) precisa estar no CSS parcial.
    const used = new Set(sources(APP).concat(sources(UI))
      .flatMap((file) => readFileSync(file, 'utf8').match(/(?<![\w-])fs-[a-z0-9]+(?:-[a-z0-9]+)*/g) ?? []));
    const missing = [...used].filter((name) => full.has(name) && !subset.has(name)).sort();
    expect(missing, 'adicione o módulo do Fokus Styles destas classes em app/fokus-styles.scss').toEqual([]);
  });

  it('is a small part of the full package', () => {
    expect(subset.has('fs-btn')).toBe(true);
    expect(subset.size).toBeLessThan(full.size / 3);
  });
});
