import { describe, expect, it } from 'vitest';
import { draftOf, toRegistration, withNature, type Draft } from './person-form-model';
import {
  ageOn, calendarDate, formatCnpj, formatCpf, formatPhone, formatPostalCode, isCnpjValid, isCpfValid, phoneDigits,
} from './person-format';

describe('formatos do cadastro de pessoas (REI-701)', () => {
  it('confere os dígitos do CPF e formata enquanto digita', () => {
    expect(isCpfValid('529.982.247-25')).toBe(true);
    expect(isCpfValid('52998224724')).toBe(false);
    expect(isCpfValid('11111111111')).toBe(false);
    expect(formatCpf('5299822')).toBe('529.982.2');
    expect(formatCpf('52998224725999')).toBe('529.982.247-25');
  });

  it('confere os dígitos do CNPJ e formata enquanto digita', () => {
    expect(isCnpjValid('11.222.333/0001-81')).toBe(true);
    expect(isCnpjValid('11222333000182')).toBe(false);
    expect(isCnpjValid('00000000000000')).toBe(false);
    expect(formatCnpj('112223')).toBe('11.222.3');
    expect(formatCnpj('1122233300018199')).toBe('11.222.333/0001-81');
  });

  it('formata telefone, CEP e datas sem fuso', () => {
    expect(formatPhone('73999990000')).toBe('(73) 99999-0000');
    expect(formatPhone('7132221111')).toBe('(71) 3222-1111');
    expect(formatPhone('5573999990000')).toBe('5573999990000');
    expect(phoneDigits(formatPhone('5573999990000'))).toBe('5573999990000');
    expect(phoneDigits('(73) 99999-0000')).toBe('73999990000');
    expect(phoneDigits('+351 912 345 678')).toBe('+351912345678');
    expect(formatPostalCode('45650000')).toBe('45650-000');
    expect(calendarDate('1990-05-17')).toBe('17/05/1990');
    expect(ageOn('1990-05-17', '2026-05-16')).toBe(35);
    expect(ageOn('1990-05-17', '2026-05-17')).toBe(36);
  });
});

describe('toRegistration', () => {
  const blank: Draft = draftOf(null);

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
      nature: 'natural', fullName: 'Ana Sintética', birthDate: null, birthplace: null, companies: [],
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

  it('monta a pessoa jurídica sem naturalidade nem vínculos, e a edição sem natureza', () => {
    const company = withNature({
      ...blank, fullName: 'Empresa Ltda', birthplace: 'Salvador/BA',
      documents: [{ type: 'cpf', number: '529.982.247-25', issuer: '' }], companies: [{ companyId: 'c1', role: '' }],
    }, 'legal');
    expect(company).toMatchObject({ nature: 'legal', birthplace: '', documents: [], companies: [] });
    const { body, problems } = toRegistration({
      ...company, tradeName: ' Sintética ', documents: [{ type: 'cnpj', number: '11.222.333/0001-81', issuer: '' }],
    }, '2026-12-10');
    expect(problems).toEqual({});
    expect(body).toEqual({
      nature: 'legal', fullName: 'Empresa Ltda', tradeName: 'Sintética', birthDate: null,
      documents: [{ type: 'cnpj', number: '11222333000181', issuer: null }], addresses: [], phones: [], emails: [],
    });
    expect(toRegistration(company, '2026-12-10', false).body).not.toHaveProperty('nature');
    expect(toRegistration({ ...company, documents: [{ type: 'cnpj', number: '11222333000182', issuer: '' }] }, '2026-12-10').problems)
      .toEqual({ 'documents.0': 'CNPJ inválido. Confira os dígitos.' });
  });

  it('exige a pessoa jurídica escolhida e recusa o mesmo vínculo duas vezes', () => {
    const { problems, body } = toRegistration({
      ...blank, fullName: 'Ana',
      companies: [{ companyId: 'c1', role: ' Sócia ' }, { companyId: '', role: 'Gerente' }, { companyId: 'c1', role: '' }],
    }, '2026-12-10');
    expect(problems).toEqual({ 'companies.0': 'Esta pessoa jurídica já está vinculada.', 'companies.1': 'Escolha a pessoa jurídica.',
      'companies.2': 'Esta pessoa jurídica já está vinculada.' });
    expect(body.companies?.[0]).toEqual({ companyId: 'c1', role: 'Sócia' });
  });
});
