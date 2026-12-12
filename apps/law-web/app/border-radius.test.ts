import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * REI-772: todo `border-radius` do Law usa um token da escala (var(--law-radius-*)), as exceções fixas (círculo 50%,
 * cápsula 999px, 0) ou um valor da lista abaixo. A lista é a dívida que a etapa 2 da issue ainda vai migrar:
 * ela só pode diminuir, e um valor novo solto reprova.
 */
const PENDING: Record<string, number> = {
  'app/analytics/analytics.css | 1px': 1,
  'app/analytics/charts.css | 2px': 4,
  'app/audit/audit.css | 2px': 1,
  'app/central/central.css | 1px': 1,
  'app/legado/legacy.css | 18px': 1,
  'app/processes/processes.css | 2px': 1,
  'app/profile-switcher.css | 5px': 2,
  'app/profile-switcher.css | 0 0 5px 5px': 1,
  'app/sistema/sistema.css | 2px': 1,
  'app/spaces/spaces.css | 10px': 1,
  'app/spaces/spaces.css | 0 6px 6px 0': 1,
  'app/styles.css | 12px 12px 12px 4px': 1,
  'app/styles.css | 20px': 1,
  'app/styles.css | 9px': 1,
  'app/styles.css | 28px': 1,
  'app/styles.css | 14px': 2,
  'app/styles.css | 24px': 1,
  'app/styles.css | 18px': 1,
  'app/tasks/overview-panel.css | 2px': 1,
};

const FIXED = /^(var\(--law-[\w-]+\)|0|50%|999px)$/;

function cssFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === 'node_modules' ? [] : cssFiles(path);
    return name.endsWith('.css') ? [path] : [];
  });
}

describe('border-radius do Law (REI-772)', () => {
  it('só usa tokens, exceções fixas ou a dívida registrada', () => {
    const found: Record<string, number> = {};
    for (const file of cssFiles(__dirname)) {
      const css = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
      for (const match of css.matchAll(/(?<![\w-])border-radius:\s*([^;}!]+)/g)) {
        const value = match[1].trim();
        if (FIXED.test(value)) continue;
        const key = `${file.slice(__dirname.length + 1).replace(/\\/g, '/')} | ${value}`;
        found[key] = (found[key] ?? 0) + 1;
      }
    }
    const excess = Object.entries(found).filter(([key, count]) => count > (PENDING[`app/${key}`] ?? 0));
    expect(excess, 'border-radius solto fora da escala: use var(--law-radius-xs|sm|md|lg|xl)').toEqual([]);
  });

  it('define a escala de tokens', () => {
    const styles = readFileSync(join(__dirname, 'styles.css'), 'utf8');
    for (const size of ['xs', 'sm', 'md', 'lg', 'xl']) expect(styles).toMatch(new RegExp(`--law-radius-${size}:\\s*\\d+px`));
  });
});
