import { describe, expect, it } from 'vitest';
import { toRegistration } from './person-form-model';
import { ageOn, calendarDate, formatCpf, formatPhone, formatPostalCode, isCpfValid, phoneDigits } from './person-format';

describe('formatos do cadastro de pessoas (REI-701)', () => {
  it('confere os dígitos do CPF e formata enquanto digita', () => {
    expect(isCpfValid('529.982.247-25')).toBe(true);
    expect(isCpfValid('52998224724')).toBe(false);
    expect(isCpfValid('11111111111')).toBe(false);
    expect(formatCpf('5299822')).toBe('529.982.2');
    expect(formatCpf('52998224725999')).toBe('529.982.247-25');
  });

  it('formata telefone, CEP e datas sem fuso', () => {
    expect(formatPhone('73999990000')).toBe('(73) 99999-0000');
    expect(formatPhone('7132221111')).toBe('(71) 3222-1111');
    expect(phoneDigits('(73) 99999-0000')).toBe('73999990000');
    expect(phoneDigits('+351 912 345 678')).toBe('+351912345678');
    expect(formatPostalCode('45650000')).toBe('45650-000');
    expect(calendarDate('1990-05-17')).toBe('17/05/1990');
    expect(ageOn('1990-05-17', '2026-05-16')).toBe(35);
    expect(ageOn('1990-05-17', '2026-05-17')).toBe(36);
  });
});

describe('toRegistration', () => {
  const blank = { fullName: '', birthDate: '', birthplace: '', documents: [], addresses: [], phones: [], emails: [] };

  it('limpa o rascunho, descarta linhas vazias e envia só dígitos', () => {
    const { body, problems } = toRegistration({
      ...blank,
      fullName: '  Ana   Sintética ',
      birthplace: ' ',
      documents: [{ type: 'cpf', number: '529.982.247-25', issuer: '' }, { type: 'rg', number: '', issuer: '' }],
      addresses: [{ street: 'Rua A', number: '', complement: '', district: '', city: 'Ilhéus', state: 'BA', postalCode: '45650-000' }],
      phones: [{ number: '(73) 99999-0000', label: ' Celular ' }, { number: '', label: '' }],
      emails: [{ address: ' ana@exemplo.test ' }],
    }, '2026-12-10');
    expect(problems).toEqual({});
    expect(body).toEqual({
      fullName: 'Ana Sintética', birthDate: null, birthplace: null,
      documents: [{ type: 'cpf', number: '52998224725', issuer: null }],
      addresses: [{ street: 'Rua A', number: null, complement: null, district: null, city: 'Ilhéus', state: 'BA', postalCode: '45650000' }],
      phones: [{ number: '73999990000', label: 'Celular' }],
      emails: [{ address: 'ana@exemplo.test' }],
    });
  });

  it('aponta cada problema no campo certo', () => {
    const { problems } = toRegistration({
      ...blank,
      birthDate: '2030-01-01',
      documents: [{ type: 'cpf', number: '529.982.247-24', issuer: '' }],
      addresses: [{ street: '', number: '10', complement: '', district: '', city: '', state: 'BA', postalCode: '' }],
      phones: [{ number: '123', label: '' }],
      emails: [{ address: 'sem-arroba' }],
    }, '2026-12-10');
    expect(Object.keys(problems).sort()).toEqual(['addresses.0', 'birthDate', 'documents.0', 'emails.0', 'fullName', 'phones.0']);
  });
});
