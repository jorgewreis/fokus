import { describe, expect, it } from 'vitest';
import type { LawPersonDetail } from '@fokus/contracts';
import {
  checkEntry, draftOf, emptyEntries, ensurePrimary, formatPersonName, joinBirthplace, splitBirthplace, toRegistration, withEntry, withLabel, withNature, withPrimary, type Draft,
} from './person-form-model';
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
    expect(formatCnpj('12abc34501de35')).toBe('12.ABC.345/01DE-35');
    expect(isCnpjValid('12.ABC.345/01DE-35')).toBe(true);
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
      birthCity: ' ',
      documents: [{ type: 'cpf', number: '529.982.247-25', issuer: '' }, { type: 'rg', number: '', issuer: '' }],
      addresses: [{ street: 'Rua A', number: '', complement: '', district: '', city: 'Ilhéus', state: 'BA', postalCode: '45650-000' }],
      phones: [{ number: '(73) 99999-0000', label: ' Celular ', category: '', primary: true }, { number: '', label: '', category: '', primary: false }],
      emails: [{ address: ' ana@exemplo.test ' }],
    }, '2026-12-10');
    expect(problems).toEqual({});
    expect(body).toEqual({
      nature: 'natural', fullName: 'Ana Sintética', birthDate: null, birthplace: null, companies: [],
      documents: [{ type: 'cpf', number: '52998224725', issuer: null }],
      addresses: [{ street: 'Rua A', number: null, complement: null, district: null, city: 'Ilhéus', state: 'BA', postalCode: '45650000' }],
      phones: [{ number: '73999990000', label: 'Celular', category: 'mobile', primary: true }], whatsapps: [],
      emails: [{ address: 'ana@exemplo.test' }],
    });
  });

  it('aponta cada problema no campo certo', () => {
    const { problems } = toRegistration({
      ...blank,
      birthDate: '2030-01-01',
      documents: [{ type: 'cpf', number: '529.982.247-24', issuer: '' }],
      addresses: [{ street: '', number: '10', complement: '', district: '', city: '', state: 'BA', postalCode: '' }],
      phones: [{ number: '123', label: '', category: '', primary: false }],
      emails: [{ address: 'sem-arroba' }],
    }, '2026-12-10');
    expect(Object.keys(problems).sort()).toEqual(['addresses.0', 'birthDate', 'documents.0', 'emails.0', 'fullName', 'phones.0']);
  });

  it('monta a pessoa jurídica sem naturalidade nem vínculos, e a edição sem natureza', () => {
    const company = withNature({
      ...blank, fullName: 'Empresa Ltda', birthCity: 'Salvador', birthState: 'BA',
      documents: [{ type: 'cpf', number: '529.982.247-25', issuer: '' }], companies: [{ companyId: 'c1', role: '' }],
    }, 'legal');
    expect(company).toMatchObject({ nature: 'legal', birthCity: '', birthState: '', documents: [], companies: [] });
    const { body, problems } = toRegistration({
      ...company, tradeName: ' Sintética ', documents: [{ type: 'cnpj', number: '11.222.333/0001-81', issuer: '' }],
    }, '2026-12-10');
    expect(problems).toEqual({});
    expect(body).toEqual({
      nature: 'legal', fullName: 'Empresa Ltda', tradeName: 'Sintética', birthDate: null,
      documents: [{ type: 'cnpj', number: '11222333000181', issuer: null }], addresses: [], phones: [], whatsapps: [], emails: [],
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

describe('telefones, WhatsApp e nome repetido (REI-705)', () => {
  const base: Draft = { ...draftOf(null), fullName: 'Ana' };

  it('infere a categoria do número, aponta DDD e categoria erradas e valida o WhatsApp', () => {
    const phone = (number: string, category: '' | 'mobile' | 'landline' = '') => ({ number, label: '', category, primary: false });
    expect(toRegistration({ ...base, phones: [phone('(73) 3333-0000')] }, '2026-12-10').body.phones)
      .toEqual([{ number: '7333330000', label: null, category: 'landline', primary: false }]);
    expect(toRegistration({ ...base, phones: [phone('(10) 99999-0000')] }, '2026-12-10').problems['phones.0']).toMatch(/DDD ou número inválido/);
    expect(toRegistration({ ...base, phones: [phone('(73) 99999-0000', 'landline')] }, '2026-12-10').problems['phones.0']).toMatch(/celular/);
    expect(toRegistration({ ...base, phones: [phone('+351 912345678')] }, '2026-12-10').problems).toEqual({});
    const channel = (number: string) => ({ number, label: '', primary: true });
    expect(toRegistration({ ...base, whatsapps: [channel('(73) 3333-0000')] }, '2026-12-10').problems['whatsapps.0']).toMatch(/celular/);
    expect(toRegistration({ ...base, whatsapps: [channel('(73) 99999-0000')] }, '2026-12-10').body.whatsapps)
      .toEqual([{ number: '73999990000', label: null, primary: true }]);
  });

  it('só envia a confirmação de nome repetido quando pedida', () => {
    expect(toRegistration(base, '2026-12-10').body).not.toHaveProperty('confirmDuplicateName');
    expect(toRegistration(base, '2026-12-10', true, true).body).toMatchObject({ confirmDuplicateName: true });
  });

  it('mantém sempre um telefone principal', () => {
    const rows = [{ primary: true }, { primary: false }];
    expect(withPrimary(rows, 1)).toEqual([{ primary: false }, { primary: true }]);
    expect(ensurePrimary([{ primary: false }, { primary: false }])).toEqual([{ primary: true }, { primary: false }]);
    expect(ensurePrimary([])).toEqual([]);
  });

  const empty: Draft = draftOf(null);

  it('separa a naturalidade antiga em UF e cidade sem perder o texto, e junta de volta', () => {
    expect(splitBirthplace('Itabuna/BA')).toEqual({ city: 'Itabuna', state: 'BA' });
    expect(splitBirthplace('Ilhéus - ba')).toEqual({ city: 'Ilhéus', state: 'BA' });
    expect(splitBirthplace('Salvador')).toEqual({ city: 'Salvador', state: '' });
    expect(splitBirthplace('Cidade/XX')).toEqual({ city: 'Cidade/XX', state: '' });
    expect(splitBirthplace(null)).toEqual({ city: '', state: '' });
    expect(joinBirthplace(' Itabuna ', 'BA')).toBe('Itabuna/BA');
    expect(joinBirthplace('Salvador', '')).toBe('Salvador');
    expect(joinBirthplace('', 'BA')).toBe('');
  });

  it('exige a cidade quando há UF e grava a naturalidade como Cidade/UF', () => {
    const base = { ...empty, fullName: 'Ana Sintética' };
    expect(toRegistration({ ...base, birthState: 'BA' }, '2026-12-10').problems.birthplace).toBeDefined();
    expect(toRegistration({ ...base, birthState: 'BA', birthCity: 'Itabuna' }, '2026-12-10').body.birthplace).toBe('Itabuna/BA');
    expect(toRegistration({ ...base, birthCity: 'Itabuna' }, '2026-12-10').body.birthplace).toBe('Itabuna');
  });

  it('recusa nascimento de hoje ou futuro e aceita o dia anterior', () => {
    const base = { ...empty, fullName: 'Ana Sintética' };
    expect(toRegistration({ ...base, birthDate: '2026-12-10' }, '2026-12-10').problems.birthDate).toBeDefined();
    expect(toRegistration({ ...base, birthDate: '2026-12-09' }, '2026-12-10').problems.birthDate).toBeUndefined();
  });

  it('confere o item do mini formulário com as regras do cadastro antes de entrar na lista', () => {
    const today = '2026-12-10';
    const entries = emptyEntries('natural', empty);
    expect(checkEntry(empty, 'phones', entries.phones, null, today)).toMatch(/telefone com DDD/);
    expect(checkEntry(empty, 'phones', { ...entries.phones, number: '(11) 99999-0000' }, null, today)).toBeNull();
    expect(checkEntry(empty, 'phones', { ...entries.phones, number: '(73) 12345-0000' }, null, today)).toMatch(/inválido/);
    expect(checkEntry(empty, 'documents', { ...entries.documents, number: '111.111.111-11' }, null, today)).toMatch(/CPF inválido/);
    const withCpf = withEntry(empty, 'documents', { ...entries.documents, number: '529.982.247-25' }, null);
    expect(checkEntry(withCpf, 'documents', { ...entries.documents, number: '529.982.247-25' }, null, today)).toMatch(/único CPF/);
    expect(checkEntry(withCpf, 'documents', { ...entries.documents, number: '529.982.247-25' }, 0, today)).toBeNull();
    expect(checkEntry(empty, 'emails', { address: 'ana@' }, null, today)).toMatch(/e-mail válido/);
  });

  it('mantém um único telefone principal ao adicionar e ao editar', () => {
    const entries = emptyEntries('natural', empty);
    const first = withEntry(empty, 'phones', { ...entries.phones, number: '(73) 99999-0000', primary: false }, null);
    expect(first.phones.map((phone) => phone.primary)).toEqual([true]);
    const second = withEntry(first, 'phones', { ...entries.phones, number: '(73) 98888-7777', primary: true }, null);
    expect(second.phones.map((phone) => phone.primary)).toEqual([false, true]);
    const edited = withEntry(second, 'phones', { ...second.phones[1]!, label: 'Trabalho', primary: false }, 1);
    expect(edited.phones.map((phone) => phone.primary)).toEqual([true, false]);
  });
});

describe('formatPersonName', () => {
  it('keeps only the initials in upper case, with the particles in lower case', () => {
    expect(formatPersonName('IAN DAS NEVES SANTOS')).toBe('Ian das Neves Santos');
    expect(formatPersonName('  maria   da silva e souza ')).toBe('Maria da Silva e Souza');
    expect(formatPersonName('JOÃO DOS SANTOS DE OLIVEIRA')).toBe('João dos Santos de Oliveira');
    expect(formatPersonName('DA COSTA')).toBe('Da Costa');
  });

  it('handles roman numerals, compound names and apostrophes', () => {
    expect(formatPersonName('pedro ii')).toBe('Pedro II');
    expect(formatPersonName('ANA-CLARA D\'ÁVILA')).toBe('Ana-Clara D\'Ávila');
    expect(formatPersonName('ÉRICA ÁVILA')).toBe('Érica Ávila');
  });

  it('is what the registration sends for a natural person, and leaves a company name as typed', () => {
    const today = '2026-12-14';
    const natural = { ...draftOf(null), fullName: 'IAN DAS NEVES SANTOS' } as Draft;
    expect(toRegistration(natural, today).body.fullName).toBe('Ian das Neves Santos');
    const legal = { ...withNature(draftOf(null), 'legal'), fullName: 'COMÉRCIO SINTÉTICO LTDA' } as Draft;
    expect(toRegistration(legal, today).body.fullName).toBe('COMÉRCIO SINTÉTICO LTDA');
  });
});

describe('órgão superior no rascunho (REI-799)', () => {
  const legal = { ...withNature(draftOf(null), 'legal'), fullName: '1ª Delegacia Territorial' } as Draft;

  it('só envia o órgão superior da pessoa jurídica: no cadastro se houver, na edição sempre (nulo desvincula)', () => {
    expect(toRegistration(legal, '2026-12-10').body).not.toHaveProperty('parentId');
    expect(toRegistration({ ...legal, parentId: 'dpm' }, '2026-12-10').body).toMatchObject({ nature: 'legal', parentId: 'dpm' });
    expect(toRegistration(legal, '2026-12-10', false).body).toMatchObject({ parentId: null });
    expect(toRegistration({ ...legal, parentId: 'dpm' }, '2026-12-10', false).body).toMatchObject({ parentId: 'dpm' });
    // Pessoa física nunca leva órgão superior.
    expect(toRegistration({ ...draftOf(null), fullName: 'Ana', parentId: 'dpm' }, '2026-12-10').body).not.toHaveProperty('parentId');
  });

  it('leva profissão só da pessoa física e etiquetas de ambas; na edição vão sempre, para a retirada valer', () => {
    const ana = { ...draftOf(null), fullName: 'Ana', professions: ['Médico(a)'], tags: ['Plantão'] };
    expect(toRegistration(ana, '2026-12-10').body).toMatchObject({ professions: ['Médico(a)'], tags: ['Plantão'] });
    const plain = toRegistration({ ...draftOf(null), fullName: 'Ana' }, '2026-12-10').body;
    expect(['professions' in plain, 'tags' in plain]).toEqual([false, false]);
    expect(toRegistration({ ...draftOf(null), fullName: 'Ana' }, '2026-12-10', false).body).toMatchObject({ professions: [], tags: [] });
    expect(toRegistration(legal, '2026-12-10', false).body).not.toHaveProperty('professions');
    expect(withNature(ana, 'legal')).toMatchObject({ professions: [], tags: ['Plantão'] });
    // A grafia já usada na unidade vale, e o repetido não entra.
    expect(withLabel(['Plantão'], ' pericia ', ['Perícia'])).toEqual(['Plantão', 'Perícia']);
    expect(withLabel(['Plantão'], 'PLANTAO', [])).toEqual(['Plantão']);
    expect(withLabel([], '  ', [])).toEqual([]);
  });

  it('parte do órgão superior da ficha e o descarta ao trocar para pessoa física', () => {
    const detail: LawPersonDetail = { organizationId: 'o', unitId: 'u', id: 'dt', nature: 'legal', fullName: '1ª DT', tradeName: null, birthDate: null, birthplace: null,
      parentId: 'dpm', parent: { id: 'dpm', label: 'Polícia Civil › DPM' }, createdAt: '2026-12-01T12:00:00.000Z', updatedAt: '2026-12-01T12:00:00.000Z',
      documents: [], addresses: [], phones: [], whatsapps: [], emails: [], companies: [], members: [] };
    const draft = draftOf(detail);
    expect(draft.parentId).toBe('dpm');
    expect(withNature(draft, 'natural').parentId).toBe('');
    expect(draftOf({ ...detail, parentId: null, parent: null }).parentId).toBe('');
  });
});
