import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Card, Spinner, StateCard } from './card';
import { fieldErrors } from './field';

describe('Card and StateCard', () => {
  it('draws the Fokus Styles card with the extra class and tag', () => {
    expect(renderToStaticMarkup(createElement(Card, { as: 'div', className: 'analytics__card' }, 'x'))).toBe('<div class="fs-card analytics__card">x</div>');
  });

  it('announces the state with the role of its tone, title first', () => {
    const status = renderToStaticMarkup(createElement(StateCard, { title: 'Sem permissão' }, createElement('p', null, 'Peça acesso.')));
    expect(status).toMatch(/^<section [^>]*>/);
    expect(status).toContain('class="fs-card route-state law-glass"');
    expect(status).toContain('role="status"');
    expect(status).toMatch(/><h2>Sem permissão<\/h2><p>Peça acesso.<\/p><\/section>$/);
    const alert = renderToStaticMarkup(createElement(StateCard, { title: 'Falhou', tone: 'alert', eyebrow: 'ÁREA', titleId: 't' }));
    expect(alert).toContain('role="alert"');
    expect(alert).toContain('aria-labelledby="t"');
    expect(alert).toMatch(/><p class="eyebrow">ÁREA<\/p><h2 id="t">Falhou<\/h2><\/section>$/);
    expect(renderToStaticMarkup(createElement(StateCard, { title: 'Nenhum registro', tone: 'plain' }))).not.toContain('role=');
  });

  it('keeps the spinner out of the accessibility tree', () => {
    expect(renderToStaticMarkup(createElement(Spinner))).toBe('<span class="law-spinner" aria-hidden="true"></span>');
  });
});

describe('fieldErrors', () => {
  it('ties the control to its message only when there is a problem', () => {
    const { described, message, id } = fieldErrors('new-task', { title: 'Informe o título.', 'model:due': 'Data inválida.', 'companies.0': 'Escolha.' });
    expect(described('title')).toEqual({ 'aria-invalid': true, 'aria-describedby': 'new-task-title-error' });
    expect(described('missing')).toEqual({});
    expect(id('model:due')).toBe('new-task-model-due-error');
    expect(id('companies.0')).toBe('new-task-companies-0-error');
    expect(renderToStaticMarkup(createElement('div', null, message('title')))).toBe('<div><span class="panel-error" id="new-task-title-error">Informe o título.</span></div>');
    expect(renderToStaticMarkup(createElement('div', null, message('title', 'p')))).toContain('<p class="panel-error"');
    expect(message('missing')).toBeNull();
  });
});
