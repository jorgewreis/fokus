import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { LAW_CONFIDENTIALITY_LABELS } from '@fokus/contracts';
import { ConfidentialityBadge } from './index';

describe('ConfidentialityBadge (REI-855)', () => {
  it('usa os rótulos do Decreto 218/2025, iguais aos do seletor de Processos', () => {
    for (const level of [0, 1, 2, 3, 4, 5] as const) {
      const html = renderToStaticMarkup(createElement(ConfidentialityBadge, { level }));
      expect(html).toContain(LAW_CONFIDENTIALITY_LABELS[level]);
      expect(html).not.toMatch(/Reservado|Restrito|Sigiloso|Sigilo elevado|Sigilo máximo/);
    }
  });

  it('no modo compacto nomeia o grau pelo mesmo glossário', () => {
    const html = renderToStaticMarkup(createElement(ConfidentialityBadge, { level: 1, compact: true }));
    expect(html).toContain('aria-label="Sigilo 1 · Segredo de justiça"');
  });
});
