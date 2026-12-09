import { describe, expect, it } from 'vitest';
import {
  COURT_CONSULTATION_RESTRICTED_NOTE,
  defendantIdentityLabel,
  maskedCpf,
  parseSecrecyLevel,
  secrecyLabel,
} from './labels';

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

  it('explains the DataJud/DJEN restriction for grade ≥ 1 (REI-669)', () => {
    expect(COURT_CONSULTATION_RESTRICTED_NOTE).toMatch(/grau 1 ou superior/i);
    expect(COURT_CONSULTATION_RESTRICTED_NOTE).toMatch(/DataJud/);
    expect(COURT_CONSULTATION_RESTRICTED_NOTE).toMatch(/DJEN/);
  });
});

describe('identificação do réu (REI-666)', () => {
  it('mascara CPF quando há últimos dígitos e mostra alternativa sem CPF', () => {
    expect(maskedCpf({ cpfLast4: '4725' })).toBe('***.***.*47-25');
    expect(maskedCpf({ cpfLast4: null })).toBe('Sem CPF');
    expect(defendantIdentityLabel({ cpfLast4: '4725', alternativeId: null })).toBe('***.***.*47-25');
    expect(defendantIdentityLabel({ cpfLast4: null, alternativeId: 'RG 12.345.678-9' }))
      .toBe('Sem CPF · RG 12.345.678-9');
  });
});
