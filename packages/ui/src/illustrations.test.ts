import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { EmptyState } from './index';
import { EmptyIllustration, type EmptyIllustrationKind } from './illustrations';

const kinds: EmptyIllustrationKind[] = ['workspace', 'search', 'tasks', 'processes', 'people', 'inbox', 'cards'];

describe('EmptyIllustration', () => {
  it('draws every kind as a decorative svg with its halo and accent', () => {
    for (const kind of kinds) {
      const html = renderToStaticMarkup(createElement(EmptyIllustration, { kind }));
      expect(html).toContain(`class="law-illus law-illus--${kind}"`);
      expect(html).toContain('aria-hidden="true"');
      expect(html).toContain('focusable="false"');
      expect(html).toContain('law-illus__halo');
      expect(html).toContain('law-illus__accent-group');
      expect(html).not.toMatch(/#[0-9a-f]{3,6}\b/i);
    }
  });
});

describe('EmptyState', () => {
  it('keeps the title as the accessible name and uses the generic drawing by default', () => {
    const html = renderToStaticMarkup(createElement(EmptyState, { title: 'Nenhum cartão' }, 'Texto'));
    expect(html).toContain('role="status" aria-label="Nenhum cartão"');
    expect(html).toContain('law-illus--cards');
    expect(html).not.toContain('○');
  });

  it('uses the drawing asked for', () => {
    const html = renderToStaticMarkup(createElement(EmptyState, { title: 'Nada', illustration: 'search' }, 'Texto'));
    expect(html).toContain('law-illus--search');
  });
});
