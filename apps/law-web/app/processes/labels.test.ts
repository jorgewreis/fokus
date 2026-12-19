import { describe, expect, it } from 'vitest';
import {
  COURT_CONSULTATION_RESTRICTED_NOTE,
  defendantIdentityLabel,
  maskedCpf,
  parseSecrecyLevel,
  searchResultLine,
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

  it('labels grades including numeric strings from the API (mesma fonte do badge, REI-855)', () => {
    expect(secrecyLabel(0)).toBe('Público');
    expect(secrecyLabel(1)).toBe('Segredo de justiça');
    expect(secrecyLabel(Number('2'))).toBe('Sigilo mínimo');
    expect(secrecyLabel(3)).toBe('Sigilo médio');
    expect(secrecyLabel(4)).toBe('Sigilo intenso');
    expect(secrecyLabel(5)).toBe('Sigilo absoluto');
    expect(secrecyLabel(9)).toBe('Desconhecido');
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

describe('searchResultLine (REI-771)', () => {
  const base = { organizationId: 'o', unitId: 'u', id: 'p', nature: 'natural' as const, fullName: 'João da Silva', tradeName: null, birthDate: null, birthplace: null,
    createdAt: '2026-12-01T12:00:00.000Z', updatedAt: '2026-12-01T12:00:00.000Z', document: null, city: null };

  it('separates two homonyms by the masked document and the city', () => {
    const first = searchResultLine({ ...base, document: { type: 'cpf', masked: '***.***.*47-25' }, city: 'Ilhéus' });
    const second = searchResultLine({ ...base, document: { type: 'cpf', masked: '***.***.*77-35' }, city: 'Itabuna' });
    expect(first).toBe('Pessoa física · CPF ***.***.*47-25 · Ilhéus');
    expect(second).toBe('Pessoa física · CPF ***.***.*77-35 · Itabuna');
    expect(first).not.toBe(second);
  });
  it('says so when there is no document, and keeps the birth date of a natural person', () => {
    expect(searchResultLine({ ...base, birthDate: '1990-05-17' })).toBe('Pessoa física · Sem documento · nascida em 17/05/1990');
  });
  it('shows the caminho of the organs above a subordinate organ (REI-799)', () => {
    expect(searchResultLine({ ...base, nature: 'legal', document: { type: 'cnpj', masked: '**.***.***/**01-81' }, parentPath: 'Polícia Civil › DPM', city: 'Ilhéus' }))
      .toBe('Pessoa jurídica · CNPJ **.***.***/**01-81 · Polícia Civil › DPM · Ilhéus');
  });
  it('shows a company with its CNPJ and without a birth date', () => {
    expect(searchResultLine({ ...base, nature: 'legal', birthDate: '2001-01-01', document: { type: 'cnpj', masked: '**.***.***/**01-81' } }))
      .toBe('Pessoa jurídica · CNPJ **.***.***/**01-81');
  });
});

