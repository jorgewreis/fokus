import { describe, expect, it } from 'vitest';
import { isLawAnalyticsLayout, LAW_ANALYTICS_DEFAULT_LAYOUT } from '@fokus/contracts';
import {
  ANALYTICS_MINIMUM_GROUP_SIZE,
  buildAnalyticsReport,
  csvCell,
  InvalidAnalyticsPeriodError,
  parseAnalyticsFilter,
  toCsv,
} from '../src/analytics.js';

const row = (groupKey: string, groupLabel: string, total: number, open = total, overdue = 0, dueSoon = 0) =>
  ({ groupKey, groupLabel, total, open, overdue, dueSoon }) as never;
const now = new Date('2026-12-06T12:00:00Z');

describe('buildAnalyticsReport', () => {
  it('omite os totais quando há grupo suprimido, para não deduzir contagens ocultas por subtração', () => {
    const report = buildAnalyticsReport([row('a', 'Citação', 10, 8, 2, 1), row('b', 'Intimação', 2, 2, 1, 0)],
      { dimension: 'stage', createdFrom: null, createdTo: null }, now);
    expect(report.totals).toBeNull();
    expect(report.groups.find((g) => g.key === 'b')).toMatchObject({ suppressed: true, counts: null });
  });

  it('mantém os totais exatos quando nenhum grupo é suprimido', () => {
    const report = buildAnalyticsReport([row('a', 'Citação', 10, 8, 2, 1), row('b', 'Intimação', 5, 5, 1, 0)],
      { dimension: 'stage', createdFrom: null, createdTo: null }, now);
    expect(report.totals).toEqual({ total: 15, open: 13, overdue: 3, dueSoon: 1 });
  });

  it('suprime contagens de grupos com menos tarefas que o mínimo', () => {
    const report = buildAnalyticsReport([row('a', 'Citação', ANALYTICS_MINIMUM_GROUP_SIZE - 1), row('b', 'Audiência', 5)],
      { dimension: 'stage', createdFrom: null, createdTo: null }, now);
    const small = report.groups.find((g) => g.key === 'a');
    expect(small).toMatchObject({ suppressed: true, counts: null });
    expect(report.groups.find((g) => g.key === 'b')?.counts?.total).toBe(5);
  });

  it('ordena a janela de prazo pela ordem operacional e rotula as chaves', () => {
    const report = buildAnalyticsReport([row('closed', '', 4), row('overdue', '', 4), row('later', '', 4)],
      { dimension: 'dueWindow', createdFrom: null, createdTo: null }, now);
    expect(report.groups.map((g) => g.label)).toEqual(['Vencidas', 'Vencem depois', 'Concluídas ou canceladas']);
  });

  it('sem dimensão, devolve apenas os totais', () => {
    const report = buildAnalyticsReport([row('all', '', 7)], { dimension: null, createdFrom: null, createdTo: null }, now);
    expect(report.groups).toEqual([]);
    expect(report.totals.total).toBe(7);
  });
});

describe('parseAnalyticsFilter', () => {
  it('aceita datas reais e rejeita datas inexistentes ou período invertido', () => {
    expect(parseAnalyticsFilter({ createdFrom: '2026-02-28', createdTo: '2026-03-01' }).createdFrom).toBe('2026-02-28');
    expect(() => parseAnalyticsFilter({ createdFrom: '2026-02-30' })).toThrow(InvalidAnalyticsPeriodError);
    expect(() => parseAnalyticsFilter({ createdFrom: '2026-03-02', createdTo: '2026-03-01' })).toThrow(InvalidAnalyticsPeriodError);
  });

  it('ignora dimensões desconhecidas em vez de montar SQL com elas', () => {
    expect(parseAnalyticsFilter({ dimension: 'user; DROP TABLE x' }).dimension).toBeNull();
  });
});

describe('CSV da central analítica', () => {
  it('protege células que o Excel interpretaria como fórmula', () => {
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell('+1')).toBe("'+1");
    expect(csvCell('Citação')).toBe('Citação');
  });

  it('exporta suprimidos sem contagens e começa com BOM para acentuação', () => {
    const report = buildAnalyticsReport([row('a', 'Citação', 1), row('b', 'Audiência', 4, 3, 1, 0)],
      { dimension: 'stage', createdFrom: null, createdTo: null }, now);
    const csv = toCsv(report);
    expect(csv.startsWith('﻿')).toBe(true);
    expect(csv).toContain('Totais,<oculto>,,,');
    expect(csv).toContain('Citação,<3,,,');
    expect(csv).toContain('Audiência,4,3,1,0');
  });
});

describe('layout da central analítica', () => {
  it('aceita o padrão e rejeita widgets repetidos ou ausentes', () => {
    expect(isLawAnalyticsLayout(LAW_ANALYTICS_DEFAULT_LAYOUT)).toBe(true);
    const repeated = { dimension: 'stage', widgets: [
      { id: 'indicators', visible: true }, { id: 'indicators', visible: true }, { id: 'breakdown', visible: true },
      { id: 'share', visible: true }, { id: 'table', visible: true }] };
    const old = { dimension: 'stage', widgets: [
      { id: 'indicators', visible: true }, { id: 'breakdown', visible: true }, { id: 'table', visible: true }] };
    expect(isLawAnalyticsLayout(old)).toBe(false);
    expect(isLawAnalyticsLayout(repeated)).toBe(false);
    expect(isLawAnalyticsLayout({ dimension: 'user', widgets: [] })).toBe(false);
  });
});
