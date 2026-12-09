import { describe, expect, it } from 'vitest';
import { codeLabel, toggleLegalPriority } from './metadata-model';

describe('process metadata model', () => {
  it('adds and removes legal priorities in catalog order', () => {
    expect(toggleLegalPriority([], 'elderly', true)).toEqual(['elderly']);
    expect(toggleLegalPriority(['elderly', 'domestic_violence'], 'child_or_adolescent', true))
      .toEqual(['child_or_adolescent', 'elderly', 'domestic_violence']);
    expect(toggleLegalPriority(['elderly', 'domestic_violence'], 'elderly', false))
      .toEqual(['domestic_violence']);
  });

  it('labels CNJ table codes with name when available', () => {
    expect(codeLabel({ code: 283, name: 'Ação Penal' })).toBe('Ação Penal (283)');
    expect(codeLabel({ code: 999, name: null })).toContain('Código 999');
  });
});
