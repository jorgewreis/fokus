import { describe, expect, it } from 'vitest';
import { LAW_PEOPLE_TRANSFER_COLUMNS, lawTaxIdQuery } from '@fokus/contracts';
import { describeAudit } from '../src/audit-text.js';
import { parseCsv, PeopleImportFileError, readPeopleFile } from '../src/people-transfer.js';

const today = '2026-12-30';
const read = (content: string) => readPeopleFile(content, today);
const one = (header: string, line: string) => read(`${header}\n${line}`).people[0]!;

describe('contact import file (Jorge, 30/12/2026)', () => {
  it('reads quotes, line breaks inside a cell, either separator and the BOM, keeping the file line', () => {
    expect(parseCsv('\uFEFFNome;CPF\r\n"Ana ""Nena""; Sintética";1\r\n\r\n"Bruno\nSintético";2\r\n')).toEqual([
      { line: 1, cells: ['Nome', 'CPF'] }, { line: 2, cells: ['Ana "Nena"; Sintética', '1'] }, { line: 4, cells: ['Bruno\nSintético', '2'] }]);
    expect(parseCsv('Nome,CPF\nAna,1')[1]!.cells).toEqual(['Ana', '1']);
    expect(parseCsv('Nome\tCPF\nAna\t1')[1]!.cells).toEqual(['Ana', '1']);
  });

  it('refuses a file without the name column, without rows, too long or with an open quote', () => {
    const refusal = (content: string) => { try { read(content); return null; } catch (error) { return (error as PeopleImportFileError).refusal; } };
    expect(refusal('CPF\n52998224725')).toBe('missing_name_column');
    expect(refusal('Nome')).toBe('empty');
    expect(refusal('Nome\n"Ana')).toBe('unreadable');
    expect(refusal(`Nome\n${'Ana Sintética\n'.repeat(501)}`)).toBe('too_many_rows');
  });

  it('builds the registration from the exported columns', () => {
    const { people, ignoredColumns } = read(`${LAW_PEOPLE_TRANSFER_COLUMNS.join(';')};Observação\n`
      + 'Física;Ana Sintética;;529.982.247-25;;17/05/1990;Salvador/BA;Médico(a);"Plantão; noite | plantao; noite | Oficial / ad hoc";(73) 99999-0000 | 73 3333-0000;+55 73 99999-0000;ana@exemplo.test;45650-000;Rua Sintética;10;;Centro;Ilhéus;ba;nada\n');
    expect(ignoredColumns).toEqual(['Observação']);
    expect(people[0]).toMatchObject({ line: 2, problems: [], registration: { nature: 'natural', fullName: 'Ana Sintética', birthDate: '1990-05-17', birthplace: 'Salvador/BA', professions: ['Médico(a)'], tags: ['Plantão; noite', 'Oficial / ad hoc'],
      documents: [{ type: 'cpf', number: '52998224725' }], phones: [{ number: '73999990000' }, { number: '7333330000' }], whatsapps: [{ number: '73999990000' }],
      emails: [{ address: 'ana@exemplo.test' }], addresses: [{ street: 'Rua Sintética', number: '10', city: 'Ilhéus', state: 'BA', postalCode: '45650000' }] } });
    expect(people[0]!.registration.phones![0]!.provenance).toEqual({ source: 'other', informedBy: 'Importação de planilha', informedAt: today });
  });

  it('gives back the zeros a spreadsheet drops and drops the shield against formulas', () => {
    expect(one('Nome;CPF', "Ana Sintética;'191").registration.documents).toEqual([{ type: 'cpf', number: '00000000191' }]);
    expect(one('Nome;CEP;Logradouro;Cidade;UF', "'=Ana;1310100;Rua;São Paulo;SP").registration).toMatchObject({ fullName: '=Ana', addresses: [{ postalCode: '01310100' }] });
  });

  it('names what has to be fixed in each line, and never leaves a wrong field out in silence', () => {
    const header = 'Natureza;Nome;Nome fantasia;CPF;CNPJ;Nascimento;Telefones;WhatsApp;E-mails;CEP;Logradouro';
    expect(one(header, 'robô;;;11111111111;123;31/02/1990;12;7333330000;ana;1;Rua').problems.sort())
      .toEqual(['address', 'birth_date', 'cnpj', 'cpf', 'email', 'name', 'nature', 'nature_fields', 'phone', 'postal_code', 'whatsapp'].sort());
    expect(one('Nome;Nascimento', 'Ana Sintética;01/01/2030').problems).toEqual(['birth_date']);
    expect(one('Nome;CPF', 'Ana Sintética;5,2998E+10').problems).toEqual(['cpf']);
    expect(one('Natureza;Nome;Nome fantasia', 'PF;Ana Sintética;Nena').problems).toEqual(['nature_fields']);
  });

  it('reads the file of the Cloud portal: a company by its CNPJ, with the legal name as its name', () => {
    expect(one('display_name,legal_nature,legal_name,cpf,cnpj,email,phone', 'Sintética Comércio,pj,Empresa Sintética Ltda,,11222333000181,,').registration)
      .toMatchObject({ nature: 'legal', fullName: 'Empresa Sintética Ltda', tradeName: 'Sintética Comércio', documents: [{ type: 'cnpj', number: '11222333000181' }] });
    expect(one('Razão social;CNPJ', 'Empresa Sintética Ltda;11.222.333/0001-81').registration).toMatchObject({ nature: 'legal', fullName: 'Empresa Sintética Ltda' });
  });

  it('tells a whole CPF or CNPJ from a name', () => {
    expect(['529.982.247-25', '52998224725', ' 11.222.333/0001-81 '].map(lawTaxIdQuery)).toEqual(['52998224725', '52998224725', '11222333000181']);
    // CNPJ alfanumérico (Receita Federal, 27/07/2026): com letras, só vale com os verificadores certos.
    expect(['12.ABC.345/01DE-35', '12abc34501de35', '12.ABC.345/01DE-36', 'SUPERMERCADO24'].map(lawTaxIdQuery)).toEqual(['12ABC34501DE35', '12ABC34501DE35', null, null]);
    expect(['529.982', 'Ana 52998224725', '123 Milhas', ''].map(lawTaxIdQuery)).toEqual([null, null, null, null]);
  });

  it('tells in the audit how many contacts went through, without naming them', () => {
    const text = (action: string, data: Record<string, unknown>) => describeAudit(action, 'x', data, { actor: 'Chefe Sintético', affected: null } as never, 'person_file')?.text;
    expect(text('person.imported', { created: 1, left: 2 })).toBe('Chefe Sintético importou 1 contato de uma planilha.');
    expect(text('person.exported', { exported: 1200, documents: true })).toBe('Chefe Sintético exportou 1.200 contatos para uma planilha, com CPF e CNPJ.');
  });
});
