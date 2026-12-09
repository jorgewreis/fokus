import { describe, expect, it } from 'vitest';
import { parseSecrecyLevel, secrecyLabel } from './labels';

describe('process secrecy labels', () => {
  it('parses only explicit grades 0–5', () => {
    expect(parseSecrecyLevel('0')).toBe(0);
    expect(parseSecrecyLevel('3')).toBe(3);
    expect(parseSecrecyLevel('5')).toBe(5);
    expect(parseSecrecyLevel('')).toBeNull();
    expect(parseSecrecyLevel('0 · Público')).toBeNull();
    expect(parseSecrecyLevel('6')).toBeNull();
  });

  it('labels grades including numeric strings from the API', () => {
    expect(secrecyLabel(0)).toBe('Público');
    expect(secrecyLabel(1)).toBe('Segredo de justiça');
    expect(secrecyLabel(Number('2'))).toBe('Sigilo mínimo');
  });
});
