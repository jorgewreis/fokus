import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { KpiTile, kpiChangeText, kpiChangeTone, sparklinePath } from './kpi';

describe('kpiChangeText', () => {
  it('describes the direction in words, without relying on arrow or color', () => {
    expect(kpiChangeText({ delta: 3, period: '7 dias' })).toBe('Subiu 3 em 7 dias');
    expect(kpiChangeText({ delta: -1200, period: '30 dias' })).toBe('Caiu 1.200 em 30 dias');
    expect(kpiChangeText({ delta: 0, period: '7 dias' })).toBe('Sem variação em 7 dias');
  });
});

describe('kpiChangeTone', () => {
  it('reads a rise as worse only when rising is bad', () => {
    expect(kpiChangeTone({ delta: 2, worseWhenUp: true })).toBe('worse');
    expect(kpiChangeTone({ delta: 2, worseWhenUp: false })).toBe('better');
    expect(kpiChangeTone({ delta: -2, worseWhenUp: true })).toBe('better');
    expect(kpiChangeTone({ delta: 0, worseWhenUp: true })).toBe('flat');
  });
});

describe('sparklinePath', () => {
  it('needs at least two known points', () => {
    expect(sparklinePath([])).toBe('');
    expect(sparklinePath([4])).toBe('');
    expect(sparklinePath([null, 4, null])).toBe('');
  });

  it('maps the lowest value to the bottom and the highest to the top', () => {
    expect(sparklinePath([0, 10])).toBe('M0 22 L100 2');
  });

  it('draws a flat series in the middle', () => {
    expect(sparklinePath([5, 5, 5])).toBe('M0 12 L50 12 L100 12');
  });

  it('breaks the line on days without a record instead of drawing zero', () => {
    expect(sparklinePath([0, null, 10, 10])).toBe('M0 22 M66.67 2 L100 2');
  });
});

describe('KpiTile', () => {
  it('renders the real value as plain text, transparent until the entry count-up', () => {
    const html = renderToStaticMarkup(createElement(KpiTile, {
      title: 'Processos cadastrados', value: 1234, unit: 'na unidade', hint: 'dica',
      change: { delta: 3, period: '7 dias', worseWhenUp: true },
    }));
    expect(html).toMatch(/<article class="kpi-tile"[^>]*aria-labelledby="([^"]+)"><h2 id="\1" class="kpi-tile__title">Processos cadastrados<\/h2>/);
    expect(html).toContain('<span class="kpi-number kpi-number--pending">1.234</span>');
    expect(html).not.toContain('number-flow');
    expect(html).toContain('kpi-change--worse');
    expect(html).toContain('Subiu 3 em 7 dias');
    expect(html).toContain('<p class="kpi-tile__hint">dica</p>');
  });

  it('omits empty unit, hint, change and series', () => {
    const html = renderToStaticMarkup(createElement(KpiTile, { title: 'Restritos', value: 0 }));
    expect(html).not.toContain('kpi-tile__unit');
    expect(html).not.toContain('kpi-tile__hint');
    expect(html).not.toContain('kpi-change');
    expect(html).not.toContain('kpi-spark');
  });

  it('marks the value as alert only when asked', () => {
    expect(renderToStaticMarkup(createElement(KpiTile, { title: 'Vencidas', value: 2, alert: true }))).toContain('kpi-tile__value--alert');
    expect(renderToStaticMarkup(createElement(KpiTile, { title: 'Vencidas', value: 2 }))).not.toContain('kpi-tile__value--alert');
  });
});
