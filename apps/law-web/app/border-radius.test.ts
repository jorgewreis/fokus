import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * REI-772: todo `border-radius` do Law usa tokens da escala (var(--law-radius-*)) ou as exceções fixas (círculo 50%,
 * cápsula 999px, 0). Vale também para os valores compostos (um por canto). Valor numérico solto reprova.
 */
const FIXED_VALUE = /^(?:var\(--law-[\w-]+\)|0|50%|999px)$/;
const isStandard = (value: string) => value.split(/\s+/).every((part) => FIXED_VALUE.test(part));

function cssFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === 'node_modules' ? [] : cssFiles(path);
    return name.endsWith('.css') ? [path] : [];
  });
}

describe('border-radius do Law (REI-772)', () => {
  it('só usa tokens e exceções fixas', () => {
    const found: Record<string, number> = {};
    for (const file of cssFiles(__dirname)) {
      const css = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
      for (const match of css.matchAll(/(?<![\w-])border-radius:\s*([^;}!]+)/g)) {
        const value = match[1].trim();
        if (isStandard(value)) continue;
        const key = `${file.slice(__dirname.length + 1).replace(/\\/g, '/')} | ${value}`;
        found[key] = (found[key] ?? 0) + 1;
      }
    }
    const excess = Object.entries(found);
    expect(excess, 'border-radius solto fora da escala: use var(--law-radius-xs|sm|md|lg|xl)').toEqual([]);
  });

  it('define a escala de tokens', () => {
    const styles = readFileSync(join(__dirname, 'styles.css'), 'utf8');
    for (const size of ['xs', 'sm', 'md', 'lg', 'xl']) expect(styles).toMatch(new RegExp(`--law-radius-${size}:\\s*\\d+px`));
  });
});
