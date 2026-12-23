import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Button, Checkbox, buttonClassName } from './button';

describe('Button', () => {
  it('maps each action to one class, and leaves the icon-only button without a frame', () => {
    expect(buttonClassName('confirm')).toBe('fs-btn act-confirm');
    expect(buttonClassName('edit', 'extra', true)).toBe('fs-btn act-edit act-sm extra');
    expect(buttonClassName()).toBe('fs-btn fs-btn-subtle');
  });

  it('is a plain button that never submits by accident, with the Atlaskit props translated', () => {
    const html = renderToStaticMarkup(createElement(Button, { action: 'confirm', isDisabled: true, testId: 'law-action', 'aria-label': 'Salvar' }, 'Salvar'));
    expect(html).toBe('<button aria-label="Salvar" type="button" class="fs-btn act-confirm" disabled="" data-testid="law-action">Salvar</button>');
    expect(renderToStaticMarkup(createElement(Button, { type: 'submit' }, 'Enviar'))).toContain('type="submit"');
    expect(renderToStaticMarkup(createElement(Button, { isLoading: true }, 'Enviando'))).toContain('aria-busy="true"');
  });
});

describe('Checkbox', () => {
  it('ties the label to the input and keeps the input before the label, as fs-check expects', () => {
    const html = renderToStaticMarkup(createElement(Checkbox, { label: 'Confirmar atribuição', isChecked: true, isDisabled: true }));
    const id = /id="([^"]+)"/.exec(html)?.[1];
    expect(id).toBeTruthy();
    expect(html).toContain(`<label class="fs-check-label" for="${id}">Confirmar atribuição</label>`);
    expect(html.indexOf('<input')).toBeLessThan(html.indexOf('<label'));
    expect(html).toMatch(/<input[^>]*type="checkbox"/);
    expect(html).toMatch(/<input[^>]*checked=""/);
    expect(html).toMatch(/<input[^>]*disabled=""/);
  });
});
