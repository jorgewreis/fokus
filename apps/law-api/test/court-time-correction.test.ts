import type { Pool } from 'mysql2/promise';
import { describe, expect, it, vi } from 'vitest';
import { correctCourtTimesOnce, correctedEntry } from '../src/court-time-correction.js';

type Answers = { lock?: number; done?: boolean; taken?: boolean; failOn?: RegExp };

function fakePool({ lock = 1, done = false, taken = false, failOn }: Answers = {}) {
  const calls: Array<{ sql: string; values: unknown[] }> = [];
  const run = async (sql: string, values: unknown[] = []) => {
    calls.push({ sql, values });
    if (failOn?.test(sql)) throw new Error('falha sintética');
    if (sql.includes('GET_LOCK')) return [[{ acquired: lock }]];
    if (sql.includes('FROM law_court_time_correction_runs')) return [done ? [{}] : []];
    if (sql.includes('FROM law_units')) return [[{ organizationId: 'org', unitId: 'unit', timeZone: 'America/Manaus' }]];
    if (sql.includes('FROM law_court_consultations')) return [[
      { processId: 'p1', entries: [{ date: '2026-12-10', at: '2026-12-10T14:00:00.000Z', code: 51, title: 'Conclusão' }] },
      { processId: 'p2', entries: [{ date: '2026-12-10', at: null, title: 'Sem hora' }] }]];
    if (/SELECT 1 FROM law_task_movement_links/.test(sql)) return [taken ? [{}] : []];
    if (/FROM law_task_movement_links/.test(sql)) return [[{ spaceId: 's', itemId: 't1', processId: 'p1', code: 51, at: '2026-12-10T00:00:00.000Z' }]];
    if (/FROM law_expedition_movements/.test(sql)) return [[{ spaceId: 's', itemId: 'e1', processId: 'p1', code: 51, at: '2026-12-10T14:00:00.000Z' }]];
    return [{ affectedRows: 1 }];
  };
  const connection = { query: run, execute: run, beginTransaction: vi.fn(), commit: vi.fn(), rollback: vi.fn(), release: vi.fn() };
  return { pool: { getConnection: async () => connection } as unknown as Pool, connection, calls,
    updates: () => calls.filter(({ sql }) => sql.trimStart().startsWith('UPDATE')).map(({ values }) => values) };
}

describe('correção única dos horários do DataJud', () => {
  it('usa o fuso de cada unidade e grava só o que muda', async () => {
    const fake = fakePool();
    expect(await correctCourtTimesOnce(fake.pool)).toEqual({ applied: true, consultations: 1, links: 2 });
    expect(fake.updates()).toEqual([
      [JSON.stringify([{ date: '2026-12-10', at: '2026-12-10T18:00:00.000Z', code: 51, title: 'Conclusão' }]), 'org', 'unit', 'p1'],
      ['51:2026-12-10', '2026-12-10', 'org', 'unit', 's', 't1'],
      ['51:2026-12-10T18:00:00.000Z', '2026-12-10T18:00:00.000Z', 'org', 'unit', 's', 'e1']]);
    expect(fake.connection.commit).toHaveBeenCalledOnce();
    expect(fake.calls.at(-1)!.sql).toContain('RELEASE_LOCK');
  });

  it('mantém o vínculo cuja chave nova já pertence a outra tarefa', async () => {
    const fake = fakePool({ taken: true });
    expect(await correctCourtTimesOnce(fake.pool)).toMatchObject({ applied: true, links: 1 });
    expect(fake.updates().some((values) => values.includes('t1'))).toBe(false);
  });

  it('não repete, não corre sem a trava e desfaz tudo numa falha', async () => {
    const again = fakePool({ done: true });
    expect(await correctCourtTimesOnce(again.pool)).toEqual({ applied: false, consultations: 0, links: 0 });
    expect(again.updates()).toEqual([]);
    const locked = fakePool({ lock: 0 });
    await expect(correctCourtTimesOnce(locked.pool)).rejects.toThrow('outra execução');
    expect(locked.connection.release).toHaveBeenCalledOnce();
    const broken = fakePool({ failOn: /INSERT INTO law_court_time/ });
    await expect(correctCourtTimesOnce(broken.pool)).rejects.toThrow('falha sintética');
    expect(broken.connection.rollback).toHaveBeenCalledOnce();
    expect(broken.connection.commit).not.toHaveBeenCalled();
  });

  it('não mexe no andamento sem hora', () => {
    const entry = { date: '2026-12-10', title: 'Publicação' };
    expect(correctedEntry(entry, 'America/Bahia')).toBe(entry);
  });
});
