import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { LoadingState } from './skeleton';

const render = (props: Parameters<typeof LoadingState>[0]) => renderToStaticMarkup(createElement(LoadingState, props));
const count = (html: string, className: string) => html.split(`class="${className}"`).length - 1;

describe('LoadingState', () => {
  it('names what is loading in a status region and keeps the shapes out of the accessibility tree', () => {
    const html = render({ label: 'Carregando tarefas…', variant: 'list' });
    expect(html).toMatch(/^<div class="law-skeleton law-skeleton--list" role="status">/);
    expect(html).toContain('<span class="visually-hidden">Carregando tarefas…</span>');
    expect(html).toContain('<span class="law-skeleton__list law-glass" aria-hidden="true">');
    expect(html).not.toContain('aria-busy');
  });

  it('draws as many rows, cards or tiles as asked, with a default per shape', () => {
    expect(count(render({ label: 'x', variant: 'list' }), 'law-skeleton__row')).toBe(6);
    expect(count(render({ label: 'x', variant: 'list', count: 2 }), 'law-skeleton__row')).toBe(2);
    expect(count(render({ label: 'x', variant: 'cards', count: 5 }), 'law-skeleton__card law-glass')).toBe(5);
    expect(count(render({ label: 'x', variant: 'kpis' }), 'law-skeleton__kpi law-glass')).toBe(4);
  });

  it('combines indicators and cards on dashboards', () => {
    const html = render({ label: 'x', variant: 'dashboard', count: 2 });
    expect(count(html, 'law-skeleton__kpi law-glass')).toBe(4);
    expect(count(html, 'law-skeleton__card law-glass')).toBe(2);
  });

  it('keeps the same line widths on every render, so the shape does not jump', () => {
    expect(render({ label: 'x', variant: 'lines', count: 4 })).toBe(render({ label: 'x', variant: 'lines', count: 4 }));
    expect(render({ label: 'x', variant: 'lines', count: 2 })).toContain('style="width:92%"');
  });
});
