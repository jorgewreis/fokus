import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');

// Os gráficos usam os papéis de chart-tokens.css. Hexadecimal solto num gráfico volta a divergir dos tokens
// (era o caso do vermelho #B0463A, diferente de --law-red). Sombras de cartão e o branco puro de popover ficam de fora.
const CHART_FILES = [
  './analytics/charts.tsx', './analytics/charts.css', './processes/processes-overview.tsx', './audit/audit-workspace.tsx',
  './spaces/spaces-workspace.tsx', './central/central.css', './central/deadlines-chart.tsx', './central/cube-matrix.tsx',
  './tasks/overview-panel.tsx', './sistema/usuarios/users-workspace.tsx', './analytics/deadline-heatmap.tsx', './analytics/heatmap-model.ts', './analytics/heatmap.css',
];

describe('chart colors', () => {
  it('come from the chart tokens, not from loose hex values', () => {
    for (const file of CHART_FILES) {
      const colorLines = read(file).split('\n').filter((line) => !line.includes('box-shadow'));
      const loose = colorLines.flatMap((line) => line.match(/#[0-9a-fA-F]{3,8}\b/g) ?? []).filter((hex) => !/^#fff(fff)?$/i.test(hex));
      expect({ file, loose }).toEqual({ file, loose: [] });
    }
  });

  it('take the deadline colors from the state colors, the same of texts, tags and alerts', () => {
    const tokens = read('./chart-tokens.css');
    for (const pair of ['critical: var(--law-err)', 'warning: var(--law-warn)', 'good: var(--law-ok)', 'done: var(--law-done)']) expect(tokens).toContain(`--law-chart-status-${pair};`);
  });
});
