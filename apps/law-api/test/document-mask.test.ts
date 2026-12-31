import { describe, expect, it } from 'vitest';
import { maskDocument, pickMainDocument } from '../src/document-mask.js';

describe('maskDocument', () => {
  it('shows the last four digits of a CPF in the same shape the process screens use', () => {
    expect(maskDocument('cpf', '52998224725')).toBe('***.***.*47-25');
  });
  it('shows the last four digits of a CNPJ, keeping the layout', () => {
    expect(maskDocument('cnpj', '11222333000181')).toBe('**.***.***/**01-81');
    expect(maskDocument('cnpj', '12ABC34501DE35')).toBe('**.***.***/**DE-35');
  });
  it('hides all but the last two characters of the other documents', () => {
    expect(maskDocument('rg', '1234567-89')).toBe('***89');
    expect(maskDocument('oab', 'BA12345')).toBe('***45');
  });
  it('hides a short document entirely', () => {
    expect(maskDocument('rg', '12')).toBe('***');
    expect(maskDocument('other', '')).toBe('***');
  });
  it('never contains more than the tail of the number', () => {
    for (const [type, number] of [['cpf', '52998224725'], ['cnpj', '11222333000181'], ['rg', '1234567890'], ['passport', 'AB1234567']] as const) {
      const digits = maskDocument(type, number).replace(/[^0-9A-Za-z]/g, '');
      expect(number.endsWith(digits)).toBe(true);
      expect(digits.length).toBeLessThanOrEqual(4);
    }
  });
});

describe('pickMainDocument', () => {
  it('prefers CPF, then CNPJ, then the first of the others by position', () => {
    expect(pickMainDocument([{ type: 'rg', number: '1' }, { type: 'cnpj', number: '2' }, { type: 'cpf', number: '3' }])?.type).toBe('cpf');
    expect(pickMainDocument([{ type: 'rg', number: '1' }, { type: 'cnpj', number: '2' }])?.type).toBe('cnpj');
    expect(pickMainDocument([{ type: 'oab', number: '1' }, { type: 'rg', number: '2' }])?.type).toBe('oab');
  });
  it('returns null without documents', () => {
    expect(pickMainDocument([])).toBeNull();
  });
});
