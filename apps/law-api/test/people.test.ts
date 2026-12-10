import { describe, expect, it } from 'vitest';
import type { LawSession } from '@fokus/auth';
import { isLawPerson, isLawPersonRegistration, LAW_PERSON_KINDS } from '@fokus/contracts';
import { likeContains, PeopleService, PersonNotFoundError, summarizePeople } from '../src/people.js';
import { hasLawPermission, resolveLawAuthorization } from '../src/authorization.js';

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

type Record_ = {
  organizationId: string;
  unitId: string;
  personId: string;
  fullName: string;
  personKind: string;
  createdAt: Date;
  updatedAt: Date;
};

/** Pool falso que entende apenas as consultas do cadastro de pessoas e da auditoria. */
function createFakePool() {
  const people = new Map<string, Record_>();
  const audit: Array<{ action: string; resourceType: string; resourceId: string; organizationId: string; unitId: string; data: string }> = [];
  let counter = 0;
  const clock = () => new Date(Date.UTC(2026, 11, 7, 12, 0, counter++));

  const run = async (sql: string, values: readonly unknown[] = []) => {
    if (/^\s*INSERT INTO law_people/.test(sql)) {
      const [organizationId, unitId, personId, fullName, personKind] = values as string[];
      people.set(`${organizationId}/${unitId}/${personId}`, {
        organizationId, unitId, personId, fullName, personKind, createdAt: clock(), updatedAt: clock(),
      });
      return [{ affectedRows: 1 }, []];
    }
    if (/^\s*UPDATE law_people/.test(sql)) {
      const [fullName, personKind, organizationId, unitId, personId] = values as string[];
      const key = `${organizationId}/${unitId}/${personId}`;
      const row = people.get(key);
      if (!row) return [{ affectedRows: 0 }, []];
      people.set(key, { ...row, fullName, personKind, updatedAt: clock() });
      return [{ affectedRows: 1 }, []];
    }
    if (/^\s*INSERT INTO law_audit_events/.test(sql)) {
      const [, organizationId, unitId, , , action, resourceId] = values as string[];
      const resourceType = 'person';
      audit.push({ action, resourceType, resourceId, organizationId, unitId, data: values[7] as string });
      return [{ affectedRows: 1 }, []];
    }
    if (/GROUP BY person_kind/.test(sql)) {
      const [since, organizationId, unitId] = values as [Date, string, string];
      const groups = new Map<string, { personKind: string; total: number; recent: string }>();
      for (const row of people.values()) {
        if (row.organizationId !== organizationId || row.unitId !== unitId) continue;
        const group = groups.get(row.personKind) ?? { personKind: row.personKind, total: 0, recent: '0' };
        group.total += 1;
        if (row.createdAt >= since) group.recent = String(Number(group.recent) + 1);
        groups.set(row.personKind, group);
      }
      return [[...groups.values()], []];
    }
    if (/FROM law_people/.test(sql)) {
      const [organizationId, unitId, ...rest] = values as string[];
      const kind = /person_kind = \?/.test(sql) ? rest.shift() : undefined;
      const like = /LIKE \?/.test(sql) ? rest.shift() : undefined;
      const personId = /person_id = \?/.test(sql) ? rest.shift() : undefined;
      const needle = like?.slice(1, -1).replace(/\\([\\%_])/g, '$1').toLowerCase();
      const rows = [...people.values()]
        .filter((row) => row.organizationId === organizationId && row.unitId === unitId)
        .filter((row) => personId === undefined || row.personId === personId)
        .filter((row) => kind === undefined || row.personKind === kind)
        .filter((row) => needle === undefined || row.fullName.toLowerCase().includes(needle))
        .sort((a, b) => a.fullName.localeCompare(b.fullName) || a.personId.localeCompare(b.personId))
        .map((row) => ({
          personId: row.personId, fullName: row.fullName, personKind: row.personKind,
          createdAt: row.createdAt, updatedAt: row.updatedAt,
        }));
      return [rows, []];
    }
    throw new Error(`Unexpected SQL in people fake: ${sql}`);
  };

  const connection = {
    execute: run,
    beginTransaction: async () => undefined,
    commit: async () => undefined,
    rollback: async () => undefined,
    release: () => undefined,
  };
  const pool = {
    execute: run,
    getConnection: async () => connection,
  };
  return { pool: pool as never, people, audit };
}

describe('contrato do cadastro de pessoas', () => {
  it('aceita tipos conhecidos e recusa campos extras, CPF e tipos desconhecidos', () => {
    expect(LAW_PERSON_KINDS).toEqual(['defendant', 'witness', 'victim', 'lawyer', 'other']);
    expect(isLawPersonRegistration({ fullName: 'Pessoa Sintética', kind: 'witness' })).toBe(true);
    expect(isLawPersonRegistration({ fullName: 'Pessoa Sintética', kind: 'juror' })).toBe(false);
    expect(isLawPersonRegistration({ fullName: '', kind: 'witness' })).toBe(false);
    expect(isLawPersonRegistration({ fullName: 'Pessoa Sintética', kind: 'witness', cpf: '00000000000' })).toBe(false);
  });

  it('valida o formato do registro devolvido pela API', () => {
    const person = {
      organizationId: 'synthetic-org', unitId: 'synthetic-unit', id: 'p1', fullName: 'Pessoa Sintética',
      kind: 'lawyer', createdAt: '2026-12-07T12:00:00.000Z', updatedAt: '2026-12-07T12:00:00.000Z',
    };
    expect(isLawPerson(person)).toBe(true);
    expect(isLawPerson({ ...person, kind: 'juror' })).toBe(false);
    expect(isLawPerson({ ...person, cpf: '00000000000' })).toBe(false);
  });
});

describe('PeopleService', () => {
  it('cria pessoa com auditoria e devolve o registro completo', async () => {
    const { pool, audit } = createFakePool();
    const service = new PeopleService(pool);
    const person = await service.create(sessionFor('unit-a'), { fullName: 'Testemunha Sintética', kind: 'witness' });

    expect(isLawPerson(person)).toBe(true);
    expect(person).toMatchObject({ organizationId: 'synthetic-org', unitId: 'unit-a', fullName: 'Testemunha Sintética', kind: 'witness' });
    expect(audit.map((event) => event.action)).toEqual(['person.created']);
    expect(audit[0].resourceId).toBe(person.id);
  });

  it('lista apenas pessoas da própria unidade, em ordem alfabética', async () => {
    const { pool } = createFakePool();
    const service = new PeopleService(pool);
    await service.create(sessionFor('unit-a'), { fullName: 'Zeca Sintético', kind: 'defendant' });
    await service.create(sessionFor('unit-a'), { fullName: 'Ana Sintética', kind: 'victim' });
    await service.create(sessionFor('unit-b'), { fullName: 'Outra Unidade', kind: 'other' });

    const listed = await service.list(sessionFor('unit-a'));
    expect(listed.map((person) => person.fullName)).toEqual(['Ana Sintética', 'Zeca Sintético']);
    expect(listed.every((person) => person.unitId === 'unit-a')).toBe(true);
    expect(await service.list(sessionFor('unit-c'))).toEqual([]);
  });

  it('filtra a lista por parte do nome e por tipo, tratando % e _ como texto', async () => {
    const { pool } = createFakePool();
    const service = new PeopleService(pool);
    const session = sessionFor('unit-a');
    await service.create(session, { fullName: 'Ana Sintética', kind: 'victim' });
    await service.create(session, { fullName: 'Mariana Sintética', kind: 'witness' });
    await service.create(session, { fullName: 'Zeca 100% Sintético', kind: 'defendant' });

    expect((await service.list(session, { query: 'ana' })).map((person) => person.fullName)).toEqual(['Ana Sintética', 'Mariana Sintética']);
    expect((await service.list(session, { query: 'ana', kind: 'witness' })).map((person) => person.fullName)).toEqual(['Mariana Sintética']);
    expect((await service.list(session, { query: '   ' })).length).toBe(3);
    expect((await service.list(session, { query: '100%' })).map((person) => person.fullName)).toEqual(['Zeca 100% Sintético']);
    expect(likeContains('50%_a\\b')).toBe('%50\\%\\_a\\\\b%');
  });

  it('resume o cadastro da unidade por tipo, com as pessoas cadastradas nos últimos 30 dias', async () => {
    const { pool } = createFakePool();
    const service = new PeopleService(pool);
    const session = sessionFor('unit-a');
    await service.create(session, { fullName: 'Ana Sintética', kind: 'victim' });
    await service.create(session, { fullName: 'Bia Sintética', kind: 'victim' });
    await service.create(session, { fullName: 'Caio Sintético', kind: 'lawyer' });
    await service.create(sessionFor('unit-b'), { fullName: 'Outra Unidade', kind: 'other' });

    const now = new Date(Date.UTC(2026, 11, 10, 12, 0, 0));
    expect(await service.summary(session, now)).toEqual({
      total: 3, recent: 3,
      byKind: { defendant: 0, witness: 0, victim: 2, lawyer: 1, other: 0 },
      generatedAt: now.toISOString(),
    });
    const later = new Date(Date.UTC(2027, 1, 10, 12, 0, 0));
    expect((await service.summary(session, later)).recent).toBe(0);
  });

  it('soma contagens vindas do banco como texto e ignora tipos desconhecidos', () => {
    const now = new Date(Date.UTC(2026, 11, 10));
    expect(summarizePeople([
      { personKind: 'defendant', total: '4', recent: '1' },
      { personKind: 'juror' as never, total: 9, recent: 9 },
      { personKind: 'other', total: 2, recent: null },
    ], now)).toEqual({ total: 6, recent: 1, byKind: { defendant: 4, witness: 0, victim: 0, lawyer: 0, other: 2 }, generatedAt: now.toISOString() });
  });

  it('não lista nem altera pessoas de outra organização', async () => {
    const { pool } = createFakePool();
    const service = new PeopleService(pool);
    const person = await service.create(sessionFor('unit-a'), { fullName: 'Pessoa Sintética', kind: 'other' });

    expect(await service.list(sessionFor('unit-a', 'synthetic-judge', 'other-org'))).toEqual([]);
    await expect(service.update(sessionFor('unit-a', 'synthetic-judge', 'other-org'), person.id, { kind: 'lawyer' }))
      .rejects.toBeInstanceOf(PersonNotFoundError);
  });

  it('atualiza somente os campos informados e registra auditoria com os campos alterados', async () => {
    const { pool, audit } = createFakePool();
    const service = new PeopleService(pool);
    const session = sessionFor('unit-a');
    const person = await service.create(session, { fullName: 'Pessoa Sintética', kind: 'other' });

    const updated = await service.update(session, person.id, { kind: 'lawyer' });
    expect(updated).toMatchObject({ fullName: 'Pessoa Sintética', kind: 'lawyer', id: person.id });
    expect(audit.at(-1)).toMatchObject({ action: 'person.updated', resourceId: person.id });
    expect(JSON.parse(audit.at(-1)!.data)).toEqual({ changed: ['kind'], kind: 'lawyer' });
  });

  it('recusa atualização de pessoa inexistente, vazia ou com dado inválido', async () => {
    const { pool } = createFakePool();
    const service = new PeopleService(pool);
    const session = sessionFor('unit-a');

    await expect(service.update(session, 'inexistente', { kind: 'lawyer' })).rejects.toBeInstanceOf(PersonNotFoundError);
    await expect(service.update(session, 'inexistente', {})).rejects.toBeInstanceOf(TypeError);
    await expect(service.create(session, { fullName: 'x', kind: 'juror' } as never)).rejects.toBeInstanceOf(TypeError);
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

  it('nega o cadastro sem papel ou sem habilitação do módulo', () => {
    expect(resolve(null)).toBeNull();
    const disabled = resolve('judge', false);
    expect(disabled && hasLawPermission(disabled, 'person.read')).toBe(false);
  });
});
