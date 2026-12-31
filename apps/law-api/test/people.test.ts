import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';
import type { LawSession } from '@fokus/auth';
import { isLawCnpj, isLawBirthDate, isLawPeopleListPage, isLawPerson, isLawPersonListItem, isLawPersonRegistration, isLawPersonUpdate, lawPersonListItemSchema } from '@fokus/contracts';
import {
  decodePeopleCursor, InvalidPeopleCursorError, likeContains, PeopleService, PersonCompanyInvalidError, PersonDocumentProtector, PersonHasLinksError,
  PersonConfidentialityForbiddenError, PersonNameDuplicateError, PersonNotFoundError, PersonRestrictedError, PersonTaxIdTakenError,
  registerPeopleRoutes, summarizePeople,
} from '../src/people.js';
import { buildRouteTestApp, syntheticAuthorization } from './helpers/route-app.js';
import { hasLawPermission, resolveLawAuthorization } from '../src/authorization.js';

const SECRET = 'synthetic-person-secret-with-at-least-32-bytes';
const CPF = '52998224725';
const OTHER_CPF = '11144477735';
const CNPJ = '11222333000181';

const sessionFor = (unitId: string, subject = 'synthetic-judge', organizationId = 'synthetic-org'): LawSession => ({
  issuer: 'https://cloud.synthetic.test',
  subject,
  cpfHash: 'a'.repeat(64),
  issuedAt: Date.now(),
  authenticatedAt: Date.now(),
  mfaVerifiedAt: Date.now(),
  mfaMethods: ['totp'],
  tenant: { organizationId, unitId },
});

type Row = Record<string, unknown>;

/**
 * Pool falso que entende as consultas do cadastro de pessoas: guarda as linhas por tabela, com as colunas do INSERT,
 * e devolve os SELECT com os apelidos (AS) pedidos. A unicidade do HMAC do CPF/CNPJ imita a chave única do MySQL.
 */
function createFakePool() {
  const tables = new Map<string, Row[]>();
  const rowsOf = (table: string) => tables.get(table) ?? tables.set(table, []).get(table)!;
  const audit: Array<{ action: string; resourceId: string; data: string }> = [];
  const sql: string[] = [];
  let counter = 0;
  const clock = () => new Date(Date.UTC(2026, 11, 7, 12, 0, counter++));
  const samePerson = (row: Row, [organizationId, unitId, personId]: unknown[]) =>
    row.organization_id === organizationId && row.unit_id === unitId && (personId === undefined || row.person_id === personId);
  const project = (statement: string, row: Row): Row => {
    const list = statement.slice(statement.indexOf('SELECT') + 6, statement.indexOf('FROM')).split(',').map((part) => part.trim());
    return Object.fromEntries(list.map((part) => {
      const [column, alias] = part.split(/\s+AS\s+/i).map((item) => item.trim());
      return [alias ?? column, row[column!]];
    }));
  };

  const run = async (statement: string, values: readonly unknown[] = []) => {
    sql.push(statement);
    const insert = /INSERT INTO (\w+)\s*\(([^)]+)\)/.exec(statement);
    if (insert && insert[1] === 'law_audit_events') {
      // recordAudit (REI-839): [id, org, unit, issuer, subject, action, resourceType, resourceId, data, requestId, ip, userAgent].
      audit.push({ action: values[5] as string, resourceId: values[7] as string, data: values[8] as string });
      return [{ affectedRows: 1 }, []];
    }
    if (insert) {
      const columns = insert[2]!.split(',').map((column) => column.trim());
      const row: Row = Object.fromEntries(columns.map((column, index) => [column, values[index]]));
      if (insert[1] === 'law_people') Object.assign(row, { created_at: clock(), updated_at: clock() });
      if (row.tax_id_hmac && rowsOf(insert[1]!).some((other) => other.tax_id_hmac === row.tax_id_hmac
        && other.organization_id === row.organization_id && other.unit_id === row.unit_id)) {
        throw Object.assign(new Error('Duplicate entry'), { code: 'ER_DUP_ENTRY' });
      }
      rowsOf(insert[1]!).push(row);
      return [{ affectedRows: 1 }, []];
    }
    const remove = /DELETE FROM (\w+)/.exec(statement);
    if (remove) {
      tables.set(remove[1]!, rowsOf(remove[1]!).filter((row) => !samePerson(row, values as unknown[])));
      return [{ affectedRows: 1 }, []];
    }
    // REI-842: sigilo, carimbo de alteração e conferência de contato.
    if (/UPDATE law_people SET updated_at/.test(statement)) return [{ affectedRows: 1 }, []];
    if (/UPDATE law_people SET confidentiality_level/.test(statement)) {
      const [level, ...key] = values;
      const row = rowsOf('law_people').find((candidate) => samePerson(candidate, key));
      if (row) row.confidentiality_level = level;
      return [{ affectedRows: row ? 1 : 0 }, []];
    }
    const verify = /UPDATE (law_person_\w+) SET verified_at/.exec(statement);
    if (verify) {
      const [organizationId, unitId, personId, position] = values;
      const row = rowsOf(verify[1]!).find((candidate) => samePerson(candidate, [organizationId, unitId, personId]) && candidate.position === position);
      if (row) Object.assign(row, { verified_at: clock(), source: row.source ?? 'other' });
      return [{ affectedRows: row ? 1 : 0 }, []];
    }
    if (/UPDATE law_people/.test(statement)) {
      const [fullName, tradeName, birthDate, birthplace, ...key] = values;
      const row = rowsOf('law_people').find((candidate) => samePerson(candidate, key));
      if (row) Object.assign(row, { full_name: fullName, trade_name: tradeName, birth_date: birthDate, birthplace, updated_at: clock() });
      return [{ affectedRows: row ? 1 : 0 }, []];
    }
    if (/COUNT\(\*\) AS total/.test(statement)) {
      const [since, organizationId, unitId, document] = values as [Date, string, string, string | undefined];
      // Com filtro, só as pessoas que têm ao menos um documento do tipo pedido.
      const withDocument = (row: Row) => !document || rowsOf('law_person_documents').some((doc) => samePerson(doc, [organizationId, unitId, row.person_id]) && doc.document_type === document);
      const rows = rowsOf('law_people').filter((row) => samePerson(row, [organizationId, unitId]) && withDocument(row));
      // Como o MySQL: COUNT vem como número; SUM, como texto (DECIMAL) ou NULL sem linhas.
      const sum = (check: (row: Row) => boolean) => (rows.length ? String(rows.filter(check).length) : null);
      return [[{
        total: rows.length,
        naturalPeople: sum((row) => row.person_nature === 'natural'),
        legalPeople: sum((row) => row.person_nature === 'legal'),
        recent: sum((row) => (row.created_at as Date) >= since),
      }], []];
    }
    if (/FROM law_person_affiliations a/.test(statement)) {
      const [organizationId, unitId, id] = values as string[];
      const people = rowsOf('law_people');
      const name = (personId: unknown) => people.find((row) => samePerson(row, [organizationId, unitId, personId]))?.full_name;
      const links = rowsOf('law_person_affiliations').filter((row) => samePerson(row, [organizationId, unitId]));
      if (/a\.person_id = \?/.test(statement)) {
        return [links.filter((row) => row.person_id === id).sort((a, b) => Number(a.position) - Number(b.position))
          .map((row) => ({ companyId: row.company_id, companyName: name(row.company_id), role: row.role })), []];
      }
      return [links.filter((row) => row.company_id === id)
        .map((row) => ({ personId: row.person_id, fullName: name(row.person_id), role: row.role }))
        .sort((a, b) => String(a.fullName).localeCompare(String(b.fullName))), []];
    }
    if (/FROM law_people\b/.test(statement) && /person_id IN/.test(statement)) {
      const [organizationId, unitId, ...ids] = values as string[];
      return [rowsOf('law_people').filter((row) => samePerson(row, [organizationId, unitId]) && ids.includes(row.person_id as string))
        .map((row) => ({ personId: row.person_id, nature: row.person_nature })), []];
    }
    if (/full_name = \? AND person_id <> \?/.test(statement)) {
      const [organizationId, unitId, nature, name, except] = values as string[];
      return [rowsOf('law_people').filter((row) => samePerson(row, [organizationId, unitId]) && row.person_nature === nature
        && String(row.full_name).toLowerCase() === String(name).toLowerCase() && row.person_id !== except)
        .map((row) => ({ personId: row.person_id, fullName: row.full_name })), []];
    }
    if (/FROM law_people WHERE organization_id = \? AND unit_id = \? AND parent_person_id = \?/.test(statement)) {
      const [organizationId, unitId, parentId] = values as string[];
      return [rowsOf('law_people').filter((row) => samePerson(row, [organizationId, unitId]) && row.parent_person_id === parentId)
        .map(() => ({ one: 1 })), []];
    }
    const select = /FROM (\w+)/.exec(statement);
    if (select) {
      const [organizationId, unitId, ...rest] = values as string[];
      let rows = rowsOf(select[1]!).filter((row) => samePerson(row, [organizationId, unitId]));
      if (/person_id = \?/.test(statement)) rows = rows.filter((row) => row.person_id === rest[0]);
      if (/person_id IN/.test(statement)) rows = rows.filter((row) => rest.includes(row.person_id as string));
      if (/LIKE \?/.test(statement)) {
        const needle = rest.shift()!.slice(1, -1).replace(/\\([\\%_])/g, '$1').toLowerCase();
        rest.shift();
        rows = rows.filter((row) => [row.full_name, row.trade_name].some((name) => String(name ?? '').toLowerCase().includes(needle)));
      }
      if (/person_nature = \?/.test(statement)) { rows = rows.filter((row) => row.person_nature === rest[0]); rest.shift(); }
      // Chave da paginação: (nome, id) depois do cursor, na mesma ordem do ORDER BY.
      const byKey = (a: Row, b: Row) => String(a.full_name).localeCompare(String(b.full_name)) || String(a.person_id).localeCompare(String(b.person_id));
      if (/full_name > \?/.test(statement)) {
        const [name, , id] = rest.splice(0, 3) as string[];
        rows = rows.filter((row) => byKey(row, { full_name: name, person_id: id }) > 0);
      }
      rows = /ORDER BY position/.test(statement)
        ? [...rows].sort((a, b) => Number(a.position) - Number(b.position))
        : [...rows].sort(byKey);
      const limit = /LIMIT (\d+)/.exec(statement);
      if (limit) rows = rows.slice(0, Number(limit[1]));
      return [rows.map((row) => project(statement, {
        ...row, trade_name: row.trade_name ?? null, birth_date: row.birth_date ?? null, birthplace: row.birthplace ?? null,
      })), []];
    }
    throw new Error(`Unexpected SQL in people fake: ${statement}`);
  };

  const connection = {
    execute: run,
    beginTransaction: async () => undefined,
    commit: async () => undefined,
    rollback: async () => undefined,
    release: () => undefined,
  };
  return { pool: { execute: run, getConnection: async () => connection } as never, tables, audit, sql };
}

const full = {
  fullName: 'Pessoa Sintética',
  birthDate: '1990-05-17',
  birthplace: 'Salvador/BA',
  documents: [{ type: 'cpf' as const, number: CPF }, { type: 'rg' as const, number: '1234567', issuer: 'SSP/BA' }],
  addresses: [{ street: 'Rua Sintética', number: '10', complement: null, district: 'Centro', city: 'Ilhéus', state: 'BA', postalCode: '45650000' }],
  phones: [{ number: '73999990000', label: 'Celular' }],
  emails: [{ address: 'pessoa@exemplo.test' }],
};

describe('contrato do cadastro de pessoas', () => {
  it('aceita os dados da pessoa e recusa tipo, campos extras e formatos inválidos (REI-701)', () => {
    expect(isLawPersonRegistration({ fullName: 'Pessoa Sintética' })).toBe(true);
    expect(isLawPersonRegistration(full)).toBe(true);
    expect(isLawPersonRegistration({ fullName: 'Pessoa Sintética', kind: 'witness' })).toBe(false);
    expect(isLawPersonRegistration({ fullName: '' })).toBe(false);
    expect(isLawPersonRegistration({ ...full, documents: [{ type: 'cpf', number: '529.982.247-25' }] })).toBe(false);
    expect(isLawPersonRegistration({ ...full, addresses: [{ ...full.addresses[0], state: 'XX' }] })).toBe(false);
    expect(isLawPersonRegistration({ ...full, addresses: [{ ...full.addresses[0], postalCode: '45650-000' }] })).toBe(false);
    expect(isLawPersonRegistration({ ...full, phones: [{ number: '(73) 99999-0000' }] })).toBe(false);
    expect(isLawPersonRegistration({ ...full, emails: [{ address: 'sem-arroba' }] })).toBe(false);
    expect(isLawPersonRegistration({ ...full, emails: Array.from({ length: 11 }, () => ({ address: 'a@b.co' })) })).toBe(false);
    expect(isLawPersonUpdate({})).toBe(false);
    expect(isLawPersonUpdate({ phones: [] })).toBe(true);
    expect(isLawPersonUpdate({ nature: 'legal' })).toBe(false);
  });

  it('separa os campos da pessoa física e da jurídica', () => {
    const company = { nature: 'legal', fullName: 'Empresa Sintética Ltda', tradeName: 'Sintética', birthDate: '2001-03-01',
      documents: [{ type: 'cnpj', number: CNPJ }] };
    expect(isLawPersonRegistration(company)).toBe(true);
    expect(isLawPersonRegistration({ ...company, nature: 'other' })).toBe(false);
    expect(isLawPersonRegistration({ ...company, birthplace: 'Salvador/BA' })).toBe(false);
    expect(isLawPersonRegistration({ ...company, documents: [{ type: 'cpf', number: CPF }] })).toBe(false);
    expect(isLawPersonRegistration({ ...company, documents: [{ type: 'cnpj', number: '11.222.333/0001-81' }] })).toBe(false);
    expect(isLawPersonRegistration({ ...company, companies: [{ companyId: 'c1' }] })).toBe(false);
    expect(isLawPersonRegistration({ fullName: 'Pessoa', tradeName: 'Apelido' })).toBe(false);
    expect(isLawPersonRegistration({ fullName: 'Pessoa', documents: [{ type: 'cnpj', number: CNPJ }] })).toBe(false);
    expect(isLawPersonRegistration({ fullName: 'Pessoa', companies: [{ companyId: 'c1', role: 'Sócio' }] })).toBe(true);
    expect(isLawPersonRegistration({ fullName: 'Pessoa', companies: [{ companyId: '' }] })).toBe(false);
  });

  it('aceita data de nascimento real e anterior a hoje', () => {
    expect(isLawBirthDate('1990-02-28', '2026-12-10')).toBe(true);
    expect(isLawBirthDate('2026-12-09', '2026-12-10')).toBe(true);
    expect(isLawBirthDate('2026-12-10', '2026-12-10')).toBe(false);
    expect(isLawBirthDate('1990-02-30', '2026-12-10')).toBe(false);
    expect(isLawBirthDate('2027-01-01', '2026-12-10')).toBe(false);
    expect(isLawBirthDate('1899-12-31', '2026-12-10')).toBe(false);
  });

  it('valida o registro da lista devolvido pela API', () => {
    const person = {
      organizationId: 'synthetic-org', unitId: 'synthetic-unit', id: 'p1', nature: 'natural', fullName: 'Pessoa Sintética',
      tradeName: null, birthDate: null, birthplace: null,
      createdAt: '2026-12-07T12:00:00.000Z', updatedAt: '2026-12-07T12:00:00.000Z',
    };
    expect(isLawPerson(person)).toBe(true);
    expect(isLawPerson({ ...person, kind: 'lawyer' })).toBe(false);
    expect(isLawPerson({ ...person, documents: [] })).toBe(false);
    expect(isLawPerson({ ...person, nature: undefined })).toBe(false);
  });

  it('confere os dígitos do CNPJ', () => {
    expect(isLawCnpj(CNPJ)).toBe(true);
    expect(isLawCnpj('11222333000182')).toBe(false);
    expect(isLawCnpj('00000000000000')).toBe(false);
    expect(isLawCnpj('1122233300018')).toBe(false);
    expect(isLawCnpj('12ABC34501DE35')).toBe(true);
    expect(isLawCnpj('12abc34501de35')).toBe(false);
  });
});

describe('PersonDocumentProtector', () => {
  it('cifra cada número com sal próprio, devolve o original e gera HMAC estável para o CPF', () => {
    const protector = new PersonDocumentProtector(SECRET);
    const first = protector.seal(CPF);
    const second = protector.seal(CPF);
    expect(first.equals(second)).toBe(false);
    expect(first.toString('utf8')).not.toContain(CPF);
    expect(protector.open(first)).toBe(CPF);
    expect(protector.taxIdHmac('cpf', CPF)).toBe(protector.taxIdHmac('cpf', CPF));
    expect(protector.taxIdHmac('cpf', CPF)).not.toContain(CPF);
    expect(protector.taxIdHmac('cnpj', CPF)).not.toBe(protector.taxIdHmac('cpf', CPF));
  });

  it('recusa número adulterado ou cifrado com outra chave e segredo curto', () => {
    const protector = new PersonDocumentProtector(SECRET);
    const sealed = protector.seal(CPF);
    const tampered = Buffer.from(sealed);
    tampered[tampered.length - 1] ^= 1;
    expect(() => protector.open(tampered)).toThrow();
    expect(() => new PersonDocumentProtector(`${SECRET}-outra`).open(sealed)).toThrow();
    expect(() => new PersonDocumentProtector('curto')).toThrow();
  });
});

describe('PeopleService', () => {
  it('cadastra a pessoa completa, com documentos cifrados no banco e auditoria sem dados pessoais', async () => {
    const { pool, audit, tables } = createFakePool();
    const service = new PeopleService(pool, SECRET);
    const person = await service.create(sessionFor('unit-a'), full);

    // REI-842: a ficha mostra o documento mascarado; o número inteiro só pela revelação.
    expect(person).toMatchObject({ unitId: 'unit-a', nature: 'natural', tradeName: null, companies: [], members: [], ...full,
      documents: [{ type: 'cpf', number: '***.***.*47-25', issuer: null, masked: true }, { type: 'rg', number: '***67', issuer: 'SSP/BA', masked: true }] });
    expect(JSON.stringify(person)).not.toContain(CPF);
    expect(tables.get('law_people')![0]).not.toHaveProperty('person_kind');
    const stored = tables.get('law_person_documents')!;
    expect(stored.map((row) => Buffer.isBuffer(row.number_ciphertext))).toEqual([true, true]);
    expect(JSON.stringify(stored)).not.toContain(CPF);
    expect(stored[0]!.tax_id_hmac).toMatch(/^[0-9a-f]{64}$/);
    expect(stored[1]!.tax_id_hmac).toBeNull();
    expect(stored[0]!.number_hint).toMatch(/^[0-9a-f]{64}$/);
    expect(stored[1]!.number_hint).toBeNull();
    expect(audit.map((event) => event.action)).toEqual(['person.created']);
    expect(JSON.parse(audit[0]!.data)).toEqual({ fields: ['addresses', 'birthDate', 'birthplace', 'documents', 'emails', 'fullName', 'phones'] });
    expect(audit[0]!.data).not.toContain('Sintética');
    expect(await service.detail(sessionFor('unit-a'), person.id)).toEqual(person);
  });

  it('cadastra só com o nome', async () => {
    const { pool } = createFakePool();
    const service = new PeopleService(pool, SECRET);
    const person = await service.create(sessionFor('unit-a'), { fullName: 'Pessoa Sintética' });
    expect(person).toMatchObject({ birthDate: null, birthplace: null, documents: [], addresses: [], phones: [], emails: [] });
  });

  it('recusa CPF inválido, dois CPFs na mesma pessoa e CPF de outra pessoa da unidade', async () => {
    const { pool } = createFakePool();
    const service = new PeopleService(pool, SECRET);
    const session = sessionFor('unit-a');
    await expect(service.create(session, { fullName: 'X', documents: [{ type: 'cpf', number: '52998224724' }] })).rejects.toBeInstanceOf(TypeError);
    await expect(service.create(session, { fullName: 'X', documents: [{ type: 'cpf', number: CPF }, { type: 'cpf', number: OTHER_CPF }] }))
      .rejects.toBeInstanceOf(TypeError);
    await service.create(session, { fullName: 'Primeira', documents: [{ type: 'cpf', number: CPF }] });
    await expect(service.create(session, { fullName: 'Segunda', documents: [{ type: 'cpf', number: CPF }] })).rejects.toBeInstanceOf(PersonTaxIdTakenError);
    // Em outra unidade, o mesmo CPF é outra pessoa.
    await expect(service.create(sessionFor('unit-b'), { fullName: 'Outra unidade', documents: [{ type: 'cpf', number: CPF }] })).resolves.toBeTruthy();
  });

  it('lista apenas pessoas da própria unidade, em ordem alfabética, sem documentos nem contatos', async () => {
    const { pool } = createFakePool();
    const service = new PeopleService(pool, SECRET);
    await service.create(sessionFor('unit-a'), { ...full, fullName: 'Zeca Sintético' });
    await service.create(sessionFor('unit-a'), { fullName: 'Ana Sintética' });
    await service.create(sessionFor('unit-b'), { fullName: 'Outra Unidade' });

    const listed = await service.list(sessionFor('unit-a'));
    expect(listed.map((person) => person.fullName)).toEqual(['Ana Sintética', 'Zeca Sintético']);
    expect(listed.every(isLawPersonListItem)).toBe(true);
    expect(listed.every((person) => !('documents' in person) && !('phones' in person))).toBe(true);
    expect(listed[1]).toMatchObject({ birthDate: '1990-05-17', birthplace: 'Salvador/BA' });
    expect(await service.list(sessionFor('unit-c'))).toEqual([]);
  });

  it('busca por parte do nome, tratando % e _ como texto', async () => {
    const { pool } = createFakePool();
    const service = new PeopleService(pool, SECRET);
    const session = sessionFor('unit-a');
    await service.create(session, { fullName: 'Ana Sintética' });
    await service.create(session, { fullName: 'Mariana Sintética' });
    await service.create(session, { fullName: 'Zeca 100% Sintético' });

    expect((await service.list(session, { query: 'ana' })).map((person) => person.fullName)).toEqual(['Ana Sintética', 'Mariana Sintética']);
    expect((await service.list(session, { query: '   ' })).length).toBe(3);
    expect((await service.list(session, { query: '100%' })).map((person) => person.fullName)).toEqual(['Zeca 100% Sintético']);
    expect(likeContains('50%_a\\b')).toBe('%50\\%\\_a\\\\b%');
  });

  it('resume o cadastro da unidade, com as pessoas cadastradas nos últimos 30 dias', async () => {
    const { pool } = createFakePool();
    const service = new PeopleService(pool, SECRET);
    const session = sessionFor('unit-a');
    await service.create(session, { fullName: 'Ana Sintética' });
    await service.create(session, { fullName: 'Bia Sintética' });
    await service.create(sessionFor('unit-b'), { fullName: 'Outra Unidade' });

    const now = new Date(Date.UTC(2026, 11, 10, 12, 0, 0));
    await service.create(session, { nature: 'legal', fullName: 'Empresa Sintética' });
    expect(await service.summary(session, now)).toEqual({ total: 3, natural: 2, legal: 1, recent: 3, generatedAt: now.toISOString() });
    expect((await service.summary(session, new Date(Date.UTC(2027, 1, 10)))).recent).toBe(0);
    expect(await service.summary(sessionFor('unit-c'), now))
      .toEqual({ total: 0, natural: 0, legal: 0, recent: 0, generatedAt: now.toISOString() });
  });

  it('resume só as pessoas que têm documento de um tipo, quando o cartão pede', async () => {
    const { pool, sql } = createFakePool();
    const service = new PeopleService(pool, SECRET);
    const session = sessionFor('unit-a');
    await service.create(session, { fullName: 'Ana Sintética', documents: [{ type: 'cpf', number: CPF }] });
    await service.create(session, { fullName: 'Bia Sintética', documents: [{ type: 'rg', number: '12345678' }] });
    await service.create(session, { fullName: 'Caio Sintético' });
    const now = new Date(Date.UTC(2026, 11, 10, 12, 0, 0));
    expect((await service.summary(session, now)).total).toBe(3);
    expect((await service.summary(session, now, 'cpf')).total).toBe(1);
    expect((await service.summary(session, now, 'rg')).natural).toBe(1);
    expect((await service.summary(session, now, 'oab')).total).toBe(0);
    expect(sql.filter((statement) => /document_type = \?/.test(statement))).toHaveLength(3);
  });

  it('lê contagens do banco como texto ou nulas', () => {
    const now = new Date(Date.UTC(2026, 11, 10));
    const zero = { total: 0, natural: 0, legal: 0, recent: 0, generatedAt: now.toISOString() };
    expect(summarizePeople({ total: '4', naturalPeople: '3', legalPeople: '1', recent: '1' }, now))
      .toEqual({ total: 4, natural: 3, legal: 1, recent: 1, generatedAt: now.toISOString() });
    expect(summarizePeople({ total: 0, naturalPeople: null, legalPeople: null, recent: null }, now)).toEqual(zero);
    expect(summarizePeople(undefined, now)).toEqual(zero);
  });

  it('não lê nem altera pessoas de outra organização', async () => {
    const { pool } = createFakePool();
    const service = new PeopleService(pool, SECRET);
    const person = await service.create(sessionFor('unit-a'), { fullName: 'Pessoa Sintética' });
    const outsider = sessionFor('unit-a', 'synthetic-judge', 'other-org');

    expect(await service.list(outsider)).toEqual([]);
    await expect(service.detail(outsider, person.id)).rejects.toBeInstanceOf(PersonNotFoundError);
    await expect(service.update(outsider, person.id, { fullName: 'Outro nome' })).rejects.toBeInstanceOf(PersonNotFoundError);
  });

  it('edita só os campos enviados, regrava a lista enviada e preserva as demais', async () => {
    const { pool, audit } = createFakePool();
    const service = new PeopleService(pool, SECRET);
    const session = sessionFor('unit-a');
    const person = await service.create(session, full);

    const updated = await service.update(session, person.id, { birthplace: null, phones: [{ number: '7132221111', label: null }] });
    expect(updated).toMatchObject({ fullName: full.fullName, birthDate: '1990-05-17', birthplace: null, phones: [{ number: '7132221111', label: null }] });
    expect(updated.documents.map((document) => document.number)).toEqual(['***.***.*47-25', '***67']);
    expect(updated.emails).toEqual(full.emails);
    expect(JSON.parse(audit.at(-1)!.data)).toEqual({ changed: ['birthplace', 'phones'] });
    expect(await service.revealDocuments(session, person.id, 'server')).toEqual([{ type: 'cpf', number: CPF, issuer: null }, full.documents[1]]);

    // Regravar o próprio CPF não conflita com ele mesmo.
    const same = await service.update(session, person.id, { documents: [{ type: 'cpf', number: CPF }] });
    expect(same.documents).toEqual([{ type: 'cpf', number: '***.***.*47-25', issuer: null, masked: true }]);
  });

  it('recusa edição de pessoa inexistente, vazia, com tipo ou com dado inválido', async () => {
    const { pool } = createFakePool();
    const service = new PeopleService(pool, SECRET);
    const session = sessionFor('unit-a');
    const person = await service.create(session, { fullName: 'Pessoa Sintética' });

    await expect(service.update(session, 'inexistente', { fullName: 'Outro nome' })).rejects.toBeInstanceOf(PersonNotFoundError);
    await expect(service.update(session, person.id, {})).rejects.toBeInstanceOf(TypeError);
    await expect(service.update(session, person.id, { kind: 'lawyer' } as never)).rejects.toBeInstanceOf(TypeError);
    await expect(service.update(session, person.id, { fullName: '' })).rejects.toBeInstanceOf(TypeError);
    await expect(service.update(session, person.id, { birthDate: '2999-01-01' })).rejects.toBeInstanceOf(TypeError);
    await expect(service.create(session, { fullName: 'x', kind: 'witness' } as never)).rejects.toBeInstanceOf(TypeError);
  });
});

describe('pessoas jurídicas e vínculos', () => {
  const setup = async () => {
    const { pool, tables } = createFakePool();
    const service = new PeopleService(pool, SECRET);
    const session = sessionFor('unit-a');
    const company = await service.create(session, {
      nature: 'legal', fullName: 'Empresa Sintética Ltda', tradeName: 'Sintética', birthDate: '2001-03-01',
      documents: [{ type: 'cnpj', number: CNPJ }],
    });
    return { service, session, company, tables };
  };

  it('cadastra a pessoa jurídica com CNPJ cifrado e recusa CNPJ repetido ou inválido', async () => {
    const { service, session, company, tables } = await setup();
    expect(company).toMatchObject({ nature: 'legal', fullName: 'Empresa Sintética Ltda', tradeName: 'Sintética', birthplace: null,
      documents: [{ type: 'cnpj', number: '**.***.***/**01-81', issuer: null, masked: true }], companies: [], members: [] });
    expect(JSON.stringify(tables.get('law_person_documents'))).not.toContain(CNPJ);
    await expect(service.create(session, { nature: 'legal', fullName: 'Outra', documents: [{ type: 'cnpj', number: CNPJ }] }))
      .rejects.toBeInstanceOf(PersonTaxIdTakenError);
    await expect(service.create(session, { nature: 'legal', fullName: 'Outra', documents: [{ type: 'cnpj', number: '11222333000182' }] }))
      .rejects.toBeInstanceOf(TypeError);
  });

  it('busca pelo nome fantasia e filtra pela natureza', async () => {
    const { service, session } = await setup();
    await service.create(session, { fullName: 'Ana Sintética' });
    expect((await service.list(session, { query: 'sintética' })).map((person) => person.fullName))
      .toEqual(['Ana Sintética', 'Empresa Sintética Ltda']);
    expect((await service.list(session, { nature: 'legal' })).map((person) => person.fullName)).toEqual(['Empresa Sintética Ltda']);
    expect((await service.list(session, { query: 'ana', nature: 'legal' }))).toEqual([]);
  });

  it('vincula a pessoa física à jurídica com a função, e a jurídica mostra quem está vinculado', async () => {
    const { service, session, company } = await setup();
    const person = await service.create(session, { fullName: 'Ana Sintética', companies: [{ companyId: company.id, role: 'Sócia' }] });
    expect(person.companies).toEqual([{ companyId: company.id, companyName: 'Empresa Sintética Ltda', role: 'Sócia' }]);
    expect((await service.detail(session, company.id)).members).toEqual([{ personId: person.id, fullName: 'Ana Sintética', role: 'Sócia' }]);

    const unlinked = await service.update(session, person.id, { companies: [] });
    expect(unlinked.companies).toEqual([]);
    expect((await service.detail(session, company.id)).members).toEqual([]);
  });

  it('recusa vínculo com pessoa física, inexistente, de outra unidade, repetido ou feito pela jurídica', async () => {
    const { service, session, company } = await setup();
    const natural = await service.create(session, { fullName: 'Bia Sintética' });
    const elsewhere = await service.create(sessionFor('unit-b'), { nature: 'legal', fullName: 'Empresa de outra unidade' });
    for (const companyId of [natural.id, 'inexistente', elsewhere.id]) {
      await expect(service.create(session, { fullName: 'Ana', confirmDuplicateName: true, companies: [{ companyId }] })).rejects.toBeInstanceOf(PersonCompanyInvalidError);
    }
    await expect(service.update(session, natural.id, { companies: [{ companyId: natural.id }] })).rejects.toBeInstanceOf(PersonCompanyInvalidError);
    await expect(service.create(session, { fullName: 'Ana', companies: [{ companyId: company.id }, { companyId: company.id }] }))
      .rejects.toBeInstanceOf(TypeError);
    await expect(service.update(session, company.id, { companies: [{ companyId: company.id }] })).rejects.toBeInstanceOf(TypeError);
    await expect(service.update(session, company.id, { birthplace: 'Salvador/BA' })).rejects.toBeInstanceOf(TypeError);
    await expect(service.update(session, natural.id, { tradeName: 'Apelido' })).rejects.toBeInstanceOf(TypeError);
    await expect(service.update(session, natural.id, { documents: [{ type: 'cnpj', number: CNPJ }] })).rejects.toBeInstanceOf(TypeError);
    await expect(service.update(session, company.id, { tradeName: 'Novo nome' })).resolves.toMatchObject({ tradeName: 'Novo nome' });
  });
});

describe('permissões do cadastro de pessoas', () => {
  const resolve = (role: 'administrator' | 'judge' | 'lead' | 'server' | null, entitlementActive = true) => resolveLawAuthorization({
    role, entitlementActive, overrides: [], policies: {}, substitute: false,
  });

  it('concede leitura e gestão a juiz, chefia e servidor', () => {
    for (const role of ['judge', 'lead', 'server', 'administrator'] as const) {
      const snapshot = resolve(role);
      expect(snapshot && hasLawPermission(snapshot, 'person.read')).toBe(true);
      expect(snapshot && hasLawPermission(snapshot, 'person.manage')).toBe(true);
    }
  });

  it('só autoriza exclusão a quem pode consultar todos os graus de sigilo da unidade', () => {
    const has = (role: 'administrator' | 'judge' | 'lead' | 'server', overrides: Array<{ permission: 'person.delete' | 'process.read'; effect: 'grant' | 'deny' }> = []) => {
      const snapshot = resolveLawAuthorization({ role, entitlementActive: true, overrides, policies: {}, substitute: false });
      return Boolean(snapshot && hasLawPermission(snapshot, 'person.delete'));
    };
    expect(has('judge')).toBe(true);
    expect(has('lead')).toBe(true);
    expect(has('administrator')).toBe(false);
    expect(has('server')).toBe(false);
    expect(has('server', [{ permission: 'person.delete', effect: 'grant' }])).toBe(false);
    expect(has('administrator', [{ permission: 'person.delete', effect: 'grant' }])).toBe(false);
    expect(has('lead', [{ permission: 'person.delete', effect: 'deny' }])).toBe(false);
    expect(has('lead', [{ permission: 'process.read', effect: 'deny' }])).toBe(false);
  });

  it('nega o cadastro sem papel ou sem habilitação do módulo', () => {
    expect(resolve(null)).toBeNull();
    const disabled = resolve('judge', false);
    expect(disabled && hasLawPermission(disabled, 'person.read')).toBe(false);
  });
});

describe('regras do cadastro (REI-705)', () => {
  it('recusa nome repetido sem confirmação e registra a confirmação na auditoria', async () => {
    const { pool, audit } = createFakePool();
    const service = new PeopleService(pool, SECRET);
    const session = sessionFor('unit-a');
    const first = await service.create(session, { fullName: 'Maria da Silva' });
    await expect(service.create(session, { fullName: 'maria da silva' })).rejects.toBeInstanceOf(PersonNameDuplicateError);
    const error = await service.create(session, { fullName: 'Maria da Silva' }).catch((reason: unknown) => reason);
    expect((error as PersonNameDuplicateError).matches).toEqual([{ id: first.id, fullName: 'Maria da Silva' }]);
    // Outra unidade e outra natureza não contam como repetição.
    await expect(service.create(sessionFor('unit-b'), { fullName: 'Maria da Silva' })).resolves.toBeDefined();
    await expect(service.create(session, { nature: 'legal', fullName: 'Maria da Silva' })).resolves.toBeDefined();
    const confirmed = await service.create(session, { fullName: 'Maria da Silva', confirmDuplicateName: true });
    expect(confirmed.id).not.toBe(first.id);
    const last = audit.at(-1)!;
    expect(JSON.parse(last.data)).toEqual({ fields: ['fullName'], duplicateNameConfirmed: true });
  });

  it('confere o nome repetido também ao trocar o nome, sem se comparar consigo mesma', async () => {
    const { pool } = createFakePool();
    const service = new PeopleService(pool, SECRET);
    const session = sessionFor('unit-a');
    const ana = await service.create(session, { fullName: 'Ana Souza' });
    const bia = await service.create(session, { fullName: 'Bia Souza' });
    await expect(service.update(session, bia.id, { fullName: 'Ana Souza' })).rejects.toBeInstanceOf(PersonNameDuplicateError);
    await expect(service.update(session, bia.id, { fullName: 'Ana Souza', confirmDuplicateName: true })).resolves.toMatchObject({ fullName: 'Ana Souza' });
    await expect(service.update(session, ana.id, { birthplace: 'Ilhéus/BA' })).resolves.toMatchObject({ birthplace: 'Ilhéus/BA' });
  });

  it('valida DDD, categoria, telefone principal e canais WhatsApp no contrato', () => {
    const base = { fullName: 'Pessoa' };
    expect(isLawPersonRegistration({ ...base, phones: [{ number: '73999990000', category: 'mobile', primary: true }] })).toBe(true);
    expect(isLawPersonRegistration({ ...base, phones: [{ number: '7333330000', category: 'landline' }] })).toBe(true);
    expect(isLawPersonRegistration({ ...base, phones: [{ number: '+351912345678' }] })).toBe(true);
    // DDD inexistente, categoria que não combina com o número e dois principais.
    expect(isLawPersonRegistration({ ...base, phones: [{ number: '10999990000' }] })).toBe(false);
    expect(isLawPersonRegistration({ ...base, phones: [{ number: '73999990000', category: 'landline' }] })).toBe(false);
    expect(isLawPersonRegistration({ ...base, phones: [{ number: '73999990000', primary: true }, { number: '7333330000', primary: true }] })).toBe(false);
    // WhatsApp só em celular (ou estrangeiro), com no máximo um principal.
    expect(isLawPersonRegistration({ ...base, whatsapps: [{ number: '73999990000', primary: true }] })).toBe(true);
    expect(isLawPersonRegistration({ ...base, whatsapps: [{ number: '7333330000' }] })).toBe(false);
    expect(isLawPersonRegistration({ ...base, whatsapps: [{ number: '73999990000', primary: true }, { number: '73988880000', primary: true }] })).toBe(false);
  });

  it('grava categoria e principal dos telefones e os canais WhatsApp', async () => {
    const { pool } = createFakePool();
    const service = new PeopleService(pool, SECRET);
    const session = sessionFor('unit-a');
    const person = await service.create(session, { fullName: 'Pessoa com contatos',
      phones: [{ number: '7333330000' }, { number: '73999990000' }], whatsapps: [{ number: '73999990000' }] });
    expect(person.phones).toMatchObject([{ number: '7333330000', category: 'landline', primary: true },
      { number: '73999990000', category: 'mobile', primary: false }]);
    expect(person.whatsapps).toMatchObject([{ number: '73999990000', primary: true }]);
  });
});

describe('exclusão de pessoa (REI-746)', () => {
  it('exclui a pessoa sem vínculo, audita só o id e some da lista', async () => {
    const { pool, audit, tables } = createFakePool();
    const service = new PeopleService(pool, SECRET);
    const session = sessionFor('unit-a');
    const person = await service.create(session, { fullName: 'Quem será excluída', phones: [{ number: '73999990000' }] });
    const before = audit.length;
    await service.remove(session, person.id);
    await expect(service.detail(session, person.id)).rejects.toBeInstanceOf(PersonNotFoundError);
    expect(audit.length).toBe(before + 1);
    expect(audit.at(-1)!.resourceId).toBe(person.id);
    expect(audit.at(-1)!.data).not.toContain('Quem será');
    expect(tables.get('law_people')).toHaveLength(0);
  });

  it('recusa a pessoa com vínculo em processo e a de outra unidade', async () => {
    const { pool, tables } = createFakePool();
    const service = new PeopleService(pool, SECRET);
    const session = sessionFor('unit-a');
    const person = await service.create(session, { fullName: 'Réu vinculado' });
    tables.set('law_process_people', [{ organization_id: 'synthetic-org', unit_id: 'unit-a', person_id: person.id }]);
    await expect(service.remove(session, person.id)).rejects.toBeInstanceOf(PersonHasLinksError);
    await expect(service.remove(sessionFor('unit-b'), person.id)).rejects.toBeInstanceOf(PersonNotFoundError);
    await expect(service.detail(session, person.id)).resolves.toMatchObject({ fullName: 'Réu vinculado' });
  });
});

describe('lista com o documento mascarado (REI-771)', () => {
  const session = sessionFor('unit-a');

  it('distingue dois homônimos pelo documento mascarado e pela cidade, sem devolver o número inteiro', async () => {
    const { pool } = createFakePool();
    const service = new PeopleService(pool, SECRET);
    await service.create(session, { fullName: 'João da Silva', documents: [{ type: 'cpf', number: CPF }],
      addresses: [{ street: 'Rua A', city: 'Ilhéus', state: 'BA' }], confirmDuplicateName: true });
    await service.create(session, { fullName: 'João da Silva', documents: [{ type: 'cpf', number: OTHER_CPF }],
      addresses: [{ street: 'Rua B', city: 'Itabuna', state: 'BA' }], confirmDuplicateName: true });

    const found = await service.list(session, { query: 'João' });

    expect(found).toHaveLength(2);
    expect(found.map((person) => person.document?.masked).sort()).toEqual(['***.***.*47-25', '***.***.*77-35']);
    expect(found.map((person) => person.city).sort()).toEqual(['Ilhéus', 'Itabuna']);
    expect(JSON.stringify(found)).not.toContain(CPF);
    expect(JSON.stringify(found)).not.toContain(OTHER_CPF);
  });

  it('usa o CPF antes dos outros documentos, o CNPJ na pessoa jurídica e nulo sem documento nem endereço', async () => {
    const { pool } = createFakePool();
    const service = new PeopleService(pool, SECRET);
    await service.create(session, { fullName: 'Ana com RG e CPF', documents: [{ type: 'rg', number: '1234567-89' }, { type: 'cpf', number: CPF }] });
    await service.create(session, { fullName: 'Empresa Sintética', nature: 'legal', documents: [{ type: 'cnpj', number: CNPJ }] });
    await service.create(session, { fullName: 'Sem documento' });

    const byName = Object.fromEntries((await service.list(session)).map((person) => [person.fullName, person]));

    expect(byName['Ana com RG e CPF']!.document).toEqual({ type: 'cpf', masked: '***.***.*47-25' });
    expect(byName['Empresa Sintética']!.document).toEqual({ type: 'cnpj', masked: '**.***.***/**01-81' });
    expect(byName['Sem documento']).toMatchObject({ document: null, city: null });
  });

  it('não mostra documento nem cidade de outra unidade', async () => {
    const { pool } = createFakePool();
    const service = new PeopleService(pool, SECRET);
    await service.create(sessionFor('unit-b'), { fullName: 'Pessoa da outra unidade', documents: [{ type: 'cpf', number: CPF }] });
    expect(await service.list(session, { query: 'Pessoa' })).toEqual([]);
  });
});

describe('paginação da lista por cursor (etapa 3)', () => {
  const session = sessionFor('unit-a');
  const names = ['Ana', 'Bruno', 'Carla', 'Daniel', 'Eva'];

  it('entrega páginas em ordem, sem repetir nem pular, e encerra com nextCursor null', async () => {
    const { pool } = createFakePool();
    const service = new PeopleService(pool, SECRET);
    for (const name of [...names].reverse()) await service.create(session, { fullName: `${name} Sintético` });
    const first = await service.listPage(session, { limit: 2 });
    expect(first.people.map((person) => person.fullName)).toEqual(['Ana Sintético', 'Bruno Sintético']);
    expect(first.nextCursor).toEqual(expect.any(String));
    const second = await service.listPage(session, { limit: 2, cursor: first.nextCursor! });
    expect(second.people.map((person) => person.fullName)).toEqual(['Carla Sintético', 'Daniel Sintético']);
    const third = await service.listPage(session, { limit: 2, cursor: second.nextCursor! });
    expect(third.people.map((person) => person.fullName)).toEqual(['Eva Sintético']);
    expect(third.nextCursor).toBeNull();
    // Página exata: não há próxima mesmo com a lista cheia.
    expect((await service.listPage(session, { limit: 5 })).nextCursor).toBeNull();
  });

  it('o cursor é a posição da última pessoa e a busca segue valendo nas páginas seguintes', async () => {
    const { pool } = createFakePool();
    const service = new PeopleService(pool, SECRET);
    for (const name of names) await service.create(session, { fullName: `${name} Sintético` });
    await service.create(session, { fullName: 'Fora da busca' });
    const first = await service.listPage(session, { query: 'sintético', limit: 3 });
    expect(decodePeopleCursor(first.nextCursor!)).toEqual({ fullName: 'Carla Sintético', id: first.people[2]!.id });
    const second = await service.listPage(session, { query: 'sintético', limit: 3, cursor: first.nextCursor! });
    expect(second.people.map((person) => person.fullName)).toEqual(['Daniel Sintético', 'Eva Sintético']);
    expect(second.nextCursor).toBeNull();
  });

  it('recusa cursor fora do formato e limita o tamanho da página a 200', async () => {
    const { pool, sql } = createFakePool();
    const service = new PeopleService(pool, SECRET);
    await expect(service.listPage(session, { cursor: 'não é base64url de um par' })).rejects.toBeInstanceOf(InvalidPeopleCursorError);
    await expect(service.listPage(session, { cursor: Buffer.from('{"a":1}').toString('base64url') })).rejects.toBeInstanceOf(InvalidPeopleCursorError);
    await service.listPage(session, { limit: 10_000 });
    expect(sql.at(-1)).toContain('LIMIT 201');
  });
});

describe('rotas de pessoas', () => {
  const session = sessionFor('unit-a');

  async function routeApp(permissions: Parameters<typeof syntheticAuthorization>[0]) {
    const app = buildRouteTestApp({ session, authorization: syntheticAuthorization(permissions) });
    const { pool } = createFakePool();
    registerPeopleRoutes(app, pool as never, SECRET);
    return { app, service: new PeopleService(pool, SECRET) };
  }

  it('recusa sem person.read e devolve a página com nextCursor', async () => {
    const denied = await routeApp([]);
    expect((await denied.app.inject('/people')).statusCode).toBe(403);
    await denied.app.close();

    const { app, service } = await routeApp(['person.read']);
    await service.create(session, { fullName: 'Ana Sintética' });
    await service.create(session, { fullName: 'Bruno Sintético' });
    const first = await app.inject('/people?limit=1');
    expect(first.statusCode).toBe(200);
    expect(first.headers['cache-control']).toBe('no-store');
    const page = first.json() as { people: Array<{ fullName: string }>; nextCursor: string | null };
    expect(isLawPeopleListPage(page)).toBe(true);
    expect(page.people.map((person) => person.fullName)).toEqual(['Ana Sintética']);
    const second = await app.inject(`/people?limit=1&cursor=${encodeURIComponent(page.nextCursor!)}`);
    expect((second.json() as { people: Array<{ fullName: string }> }).people.map((person) => person.fullName)).toEqual(['Bruno Sintético']);
    expect((second.json() as { nextCursor: string | null }).nextCursor).toBeNull();
    expect((await app.inject('/people?limit=0')).statusCode).toBe(400);
    const bad = await app.inject('/people?cursor=xx');
    expect(bad.statusCode).toBe(400);
    expect(bad.json()).toEqual({ error: 'invalid_cursor' });
    await app.close();
  });

  it('mapeia os erros do domínio: 404 pessoa ausente e 422 corpo recusado pelo serviço', async () => {
    const { app } = await routeApp(['person.read', 'person.manage']);
    const missing = await app.inject('/people/00000000-0000-4000-8000-000000000000');
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toEqual({ error: 'person_not_found' });
    const invalid = await app.inject({ method: 'POST', url: '/people', payload: { fullName: 'X', documents: [{ type: 'cpf', number: '52998224724' }] } });
    expect(invalid.statusCode).toBe(422);
    expect(invalid.json()).toEqual({ error: 'invalid_person' });
    await app.close();
  });
});

describe('schema de resposta da lista (REI-771)', () => {
  const build = async (extra: (person: Awaited<ReturnType<PeopleService['list']>>[number]) => Record<string, unknown>) => {
    const app = Fastify();
    const { pool } = createFakePool();
    const service = new PeopleService(pool, SECRET);
    const session = sessionFor('unit-a');
    await service.create(session, { fullName: 'João da Silva', documents: [{ type: 'cpf', number: CPF }], addresses: [{ street: 'Rua A', city: 'Ilhéus', state: 'BA' }] });
    app.get('/people', {
      schema: { response: { 200: { type: 'object', additionalProperties: false, required: ['people'], properties: {
        people: { type: 'array', items: lawPersonListItemSchema } } } } },
    }, async () => ({ people: (await service.list(session)).map((person) => ({ ...person, ...extra(person) })) }));
    const response = await app.inject({ method: 'GET', url: '/people' });
    await app.close();
    return response;
  };

  it('serializa o documento mascarado e a cidade e descarta campos a mais da pessoa', async () => {
    const response = await build(() => ({ documentNumber: CPF }));
    const body = response.json() as { people: Array<Record<string, unknown>> };
    expect(response.statusCode).toBe(200);
    expect(body.people[0]).toMatchObject({ fullName: 'João da Silva', document: { type: 'cpf', masked: '***.***.*47-25' }, city: 'Ilhéus' });
    expect(response.body).not.toContain(CPF);
    expect(Object.keys(body.people[0]!.document as object).sort()).toEqual(['masked', 'type']);
  });

  it('recusa a resposta, em vez de enviá-la, se o número inteiro entrar dentro do documento', async () => {
    const response = await build((person) => ({ document: { ...person.document, number: CPF } }));
    expect(response.statusCode).toBe(500);
    expect(response.body).not.toContain(CPF);
  });
});

describe('pessoa mestre (REI-842)', () => {
  const session = sessionFor('unit-a');
  const lead = { role: 'lead' as const, roles: ['lead' as const] };

  function routeApps() {
    const fake = createFakePool();
    const appFor = (permissions: Parameters<typeof syntheticAuthorization>[0], extra = {}) => {
      const app = buildRouteTestApp({ session, authorization: syntheticAuthorization(permissions, extra) });
      registerPeopleRoutes(app, fake.pool as never, SECRET);
      return app;
    };
    return { ...fake, appFor };
  }

  it('sem person.document.reveal, nenhuma rota devolve o documento inteiro; revelar exige a permissão e fica na auditoria', async () => {
    const { appFor, audit } = routeApps();
    const app = appFor(['person.read', 'person.manage']);
    const created = await app.inject({ method: 'POST', url: '/people', payload: { fullName: 'Pessoa Sintética 842', documents: [{ type: 'cpf', number: CPF }] } });
    expect(created.statusCode).toBe(201);
    const id = (created.json() as { person: { id: string } }).person.id;
    const responses = [created,
      await app.inject(`/people/${id}`),
      await app.inject('/people'),
      await app.inject({ method: 'PATCH', url: `/people/${id}`, payload: { birthplace: 'Ilhéus/BA' } }),
      await app.inject({ method: 'POST', url: `/people/${id}/phones`, payload: { number: '73999990000' } })];
    for (const response of responses) {
      expect(response.statusCode).toBeLessThan(300);
      expect(response.body).not.toContain(CPF);
      expect(response.body).not.toContain('529.982.247-25');
    }
    expect((await app.inject(`/people/${id}`)).json()).toMatchObject({ person: { documents: [{ type: 'cpf', number: '***.***.*47-25', masked: true }] } });
    const denied = await app.inject({ method: 'POST', url: `/people/${id}/documents/reveal` });
    expect(denied.statusCode).toBe(403);
    expect(audit.some((event) => event.action === 'person.document.revealed')).toBe(false);
    await app.close();

    const revealer = appFor(['person.read', 'person.document.reveal']);
    const revealed = await revealer.inject({ method: 'POST', url: `/people/${id}/documents/reveal` });
    expect(revealed.statusCode).toBe(200);
    expect(revealed.json()).toEqual({ documents: [{ type: 'cpf', number: CPF, issuer: null }] });
    const event = audit.find((entry) => entry.action === 'person.document.revealed')!;
    expect(event.resourceId).toBe(id);
    expect(JSON.parse(event.data)).toEqual({ types: ['cpf'] });
    expect(event.data).not.toContain(CPF);
    await revealer.close();
  });

  it('o documento mascarado devolvido na edição mantém o gravado, sem registrar troca; máscara sem par é recusada', async () => {
    const { pool, audit } = createFakePool();
    const service = new PeopleService(pool, SECRET);
    const person = await service.create(session, full);
    const kept = await service.update(session, person.id, { documents: person.documents, birthplace: 'Ilhéus/BA' });
    expect(kept.documents).toEqual(person.documents);
    expect(JSON.parse(audit.at(-1)!.data)).toEqual({ changed: ['birthplace'] });
    expect((await service.revealDocuments(session, person.id, 'server')).map((document) => document.number)).toEqual([CPF, '1234567']);
    // Trocar um e manter o outro mascarado.
    const changed = await service.update(session, person.id, { documents: [person.documents[0]!, { type: 'rg', number: '7654321', issuer: 'SSP/BA' }] });
    expect(changed.documents.map((document) => document.number)).toEqual(['***.***.*47-25', '***21']);
    expect(JSON.parse(audit.at(-1)!.data)).toEqual({ changed: ['documents'] });
    await expect(service.update(session, person.id, { documents: [{ type: 'cpf', number: '***.***.*00-00', masked: true }] }))
      .rejects.toBeInstanceOf(TypeError);
    await expect(service.create(session, { fullName: 'Nova', documents: [{ type: 'cpf', number: '***.***.*47-25', masked: true }] }))
      .rejects.toBeInstanceOf(TypeError);
  });

  it('sigilo da pessoa: fora do grau, só o nome; não se revela nem se edita; só quem lê todos os graus marca', async () => {
    const { pool } = createFakePool();
    const service = new PeopleService(pool, SECRET);
    await expect(service.create(session, { ...full, confidentialityLevel: 2 }, 'server')).rejects.toBeInstanceOf(PersonConfidentialityForbiddenError);
    const protectedWitness = await service.create(session, { ...full, fullName: 'Testemunha Protegida', confidentialityLevel: 2 }, 'lead');
    expect(protectedWitness).toMatchObject({ confidentialityLevel: 2, documents: [expect.objectContaining({ masked: true }), expect.objectContaining({ masked: true })] });
    const seen = await service.detail(session, protectedWitness.id, 'server');
    expect(seen).toMatchObject({ fullName: 'Testemunha Protegida', restricted: true, documents: [], addresses: [], phones: [], emails: [] });
    const listed = await service.list(session, { query: 'Protegida' }, 'server');
    expect(listed[0]).toMatchObject({ fullName: 'Testemunha Protegida', document: null, city: null });
    await expect(service.revealDocuments(session, protectedWitness.id, 'server')).rejects.toBeInstanceOf(PersonRestrictedError);
    await expect(service.update(session, protectedWitness.id, { birthplace: null }, 'server')).rejects.toBeInstanceOf(PersonRestrictedError);
    // Grau 1: o servidor vê; o administrador, não (a mesma regra do processo).
    const level1 = await service.update(session, protectedWitness.id, { confidentialityLevel: 1 }, 'judge');
    expect(level1.confidentialityLevel).toBe(1);
    expect((await service.detail(session, protectedWitness.id, 'server')).restricted).toBeUndefined();
    expect((await service.detail(session, protectedWitness.id, 'administrator')).restricted).toBe(true);
    const plain = await service.create(session, { fullName: 'Sem sigilo' });
    await expect(service.update(session, plain.id, { confidentialityLevel: 3 }, 'server')).rejects.toBeInstanceOf(PersonConfidentialityForbiddenError);
  });

  it('contatos item a item com procedência; a conferência é da rota e fica no item que não mudou', async () => {
    const { appFor } = routeApps();
    const app = appFor(['person.read', 'person.manage'], lead);
    const id = ((await app.inject({ method: 'POST', url: '/people', payload: { fullName: 'Contato Item 842' } })).json() as { person: { id: string } }).person.id;
    const provenance = { source: 'police', informedBy: 'Delegacia de Ilhéus', informedAt: '2026-12-10' };
    const added = await app.inject({ method: 'POST', url: `/people/${id}/phones`, payload: { number: '73999990000', provenance } });
    expect(added.json()).toMatchObject({ person: { phones: [{ number: '73999990000', provenance: { ...provenance, verifiedAt: null } }] } });
    // A conferência mandada pelo cliente é ignorada.
    const forged = await app.inject({ method: 'POST', url: `/people/${id}/phones`, payload: { number: '73988880000',
      provenance: { source: 'person', verifiedAt: '2026-12-01T00:00:00.000Z' } } });
    expect((forged.json() as { person: { phones: Array<{ provenance: { verifiedAt: string | null } }> } }).person.phones[1]!.provenance.verifiedAt).toBeNull();
    const verified = await app.inject({ method: 'POST', url: `/people/${id}/phones/0/verify` });
    expect(verified.statusCode).toBe(200);
    const verifiedAt = (verified.json() as { person: { phones: Array<{ provenance: { verifiedAt: string | null } }> } }).person.phones[0]!.provenance.verifiedAt;
    expect(verifiedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    // Trocar o segundo item não mexe na conferência do primeiro; retirar e item ausente.
    const replaced = await app.inject({ method: 'PUT', url: `/people/${id}/phones/1`, payload: { number: '7132221111' } });
    expect(replaced.json()).toMatchObject({ person: { phones: [{ number: '73999990000', provenance: { verifiedAt } }, { number: '7132221111' }] } });
    const removed = await app.inject({ method: 'DELETE', url: `/people/${id}/phones/1` });
    expect((removed.json() as { person: { phones: unknown[] } }).person.phones).toHaveLength(1);
    const missing = await app.inject({ method: 'POST', url: `/people/${id}/phones/5/verify` });
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toEqual({ error: 'person_contact_not_found' });
    const invalid = await app.inject({ method: 'POST', url: `/people/${id}/emails`, payload: { address: 'sem-arroba' } });
    expect(invalid.statusCode).toBe(422);
    await app.close();
  });
});
