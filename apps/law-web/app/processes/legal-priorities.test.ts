import { describe, expect, it } from 'vitest';
import { toggleLegalPriority } from './legal-priorities';

describe('legal priorities selection', () => {
  it('adds and removes codes in canonical order', () => {
    expect(toggleLegalPriority([], 'elderly', true)).toEqual(['elderly']);
    expect(toggleLegalPriority(['elderly'], 'detained_defendant', true))
      .toEqual(['elderly', 'detained_defendant']);
    expect(toggleLegalPriority(['detained_defendant', 'elderly'], 'child_or_adolescent', true))
      .toEqual(['child_or_adolescent', 'elderly', 'detained_defendant']);
    expect(toggleLegalPriority(['elderly', 'detained_defendant'], 'elderly', false))
      .toEqual(['detained_defendant']);
  });
});
