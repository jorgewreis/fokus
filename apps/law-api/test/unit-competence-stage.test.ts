import type { LawSession } from '@fokus/auth';
import type { Pool } from 'mysql2/promise';
import { expect, it, vi } from 'vitest';
import { changeCompetence, CompetenceUnavailableError } from '../src/unit-competences.js';

// Hoje todas as competências estão prontas. A trava continua para a próxima que entrar no catálogo em preparação.
vi.mock('@fokus/contracts', async (original) => {
  const contracts = await original<typeof import('@fokus/contracts')>();
  return { ...contracts, LAW_COMPETENCES: contracts.LAW_COMPETENCES.map((entry) => (entry.code === 'familia' ? { ...entry, stage: 'soon' } : entry)) };
});

it('não importa competência em preparação, mas deixa remover a que a unidade já tem', async () => {
  const session = { issuer: 'https://cloud.synthetic.test', subject: 'lead-synthetic', tenant: { organizationId: 'org', unitId: 'unit' } } as LawSession;
  const writes: string[] = [];
  let stored: object[] = [];
  const execute = async (sql: string) => {
    if (/^\s*(INSERT|UPDATE|DELETE)/.test(sql)) { writes.push(sql); return [{ affectedRows: 1 }, []]; }
    return [sql.includes('FROM law_unit_competences') ? stored : [{ 1: 1 }], []];
  };
  const nothing = async () => undefined;
  const pool = { execute, getConnection: async () => ({ execute, query: execute, beginTransaction: nothing, commit: nothing, rollback: nothing, release: () => undefined }) } as unknown as Pool;
  await expect(changeCompetence(pool, session, 'familia', 'import')).rejects.toBeInstanceOf(CompetenceUnavailableError);
  expect(writes).toEqual([]);
  stored = [{ code: 'familia', status: 'active', since: new Date() }];
  await changeCompetence(pool, session, 'familia', 'remove');
  expect(writes.length).toBeGreaterThan(0);
});
