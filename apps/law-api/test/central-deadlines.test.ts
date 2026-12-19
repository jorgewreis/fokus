import { describe, expect, it, vi } from 'vitest';
import type { Pool } from 'mysql2/promise';
import type { LawSession } from '@fokus/auth';
import { CentralDeadlinesService, InvalidCentralDeadlinesError } from '../src/central-deadlines.js';
import { fixedTimeZone } from '../src/unit-time-zone.js';

const session = {
  issuer: 'https://issuer.example', subject: 'user-1',
  tenant: { organizationId: 'org-1', unitId: 'unit-1' },
} as unknown as LawSession;

/** Espaço, fuso da unidade (law_units.time_zone) e contagens, nessa ordem. */
function poolWith(rows: unknown[], spaces: unknown[] = [{ id: 'space-1', name: 'Espaço 1' }], zone: string | null = 'America/Bahia') {
  const execute = vi.fn()
    .mockResolvedValueOnce([spaces])
    .mockResolvedValueOnce([zone === null ? [] : [{ timeZone: zone }]])
    .mockResolvedValueOnce([rows]);
  return { pool: { execute } as unknown as Pool, execute };
}

const params = (execute: ReturnType<typeof vi.fn>, call = 2) => execute.mock.calls[call]![1] as unknown[];

describe('central deadlines', () => {
  it('fills the 15 Salvador days, with zero where no task is due', async () => {
    const { pool, execute } = poolWith([{ bucket: 1, due: '2', open: '1' }, { bucket: 14, due: 3, open: 3 }]);
    const service = new CentralDeadlinesService(pool, () => new Date('2026-12-08T14:47:00Z'));
    const result = await service.deadlines(session, 'server', 'space-1', 15);
    expect(result.from).toBe('2026-11-24');
    expect(result.to).toBe('2026-12-08');
    expect(result.days).toHaveLength(15);
    expect(result.days[0]).toEqual({ day: '2026-11-24', due: 0, open: 0 });
    expect(result.days[1]).toEqual({ day: '2026-11-25', due: 2, open: 1 });
    expect(result.days[14]).toEqual({ day: '2026-12-08', due: 3, open: 3 });
    expect(result).toMatchObject({ spaceId: 'space-1', spaces: 1, timeZone: 'America/Bahia' });
    // O primeiro dia começa à meia-noite de Salvador (03:00 UTC); o último termina na meia-noite seguinte.
    const values = params(execute);
    expect((values.at(-2) as Date).toISOString()).toBe('2026-11-24T03:00:00.000Z');
    expect((values.at(-1) as Date).toISOString()).toBe('2026-12-09T03:00:00.000Z');
    // Cada dia termina na meia-noite seguinte de Salvador: 24 h exatas, sem horário de verão.
    expect((values[0] as Date).toISOString()).toBe('2026-11-25T03:00:00.000Z');
    expect((values[14] as Date).toISOString()).toBe('2026-12-09T03:00:00.000Z');
  });

  it('falls back to Salvador when the unit has no valid zone', async () => {
    const { pool, execute } = poolWith([], undefined, 'Mars/Olympus');
    const result = await new CentralDeadlinesService(pool, () => new Date('2026-12-08T02:30:00Z')).deadlines(session, 'server', 'space-1', 1);
    // 02:30 UTC ainda é 7/12 em Salvador.
    expect(result).toMatchObject({ from: '2026-12-07', to: '2026-12-07', timeZone: 'America/Bahia' });
    expect((params(execute).at(-2) as Date).toISOString()).toBe('2026-12-07T03:00:00.000Z');
  });

  it('cuts the days in the zone of the unit, with a 23-hour day when daylight saving starts', async () => {
    const execute = vi.fn()
      .mockResolvedValueOnce([[{ id: 'space-1', name: 'Espaço 1' }]])
      .mockResolvedValueOnce([[{ bucket: 1, due: 4, open: 4 }]]);
    const service = new CentralDeadlinesService({ execute } as unknown as Pool, () => new Date('2026-03-09T15:00:00Z'), fixedTimeZone('America/New_York'));
    const result = await service.deadlines(session, 'server', 'space-1', 3);
    expect(result.days.map((day) => day.day)).toEqual(['2026-03-07', '2026-03-08', '2026-03-09']);
    expect(result.days[1]).toEqual({ day: '2026-03-08', due: 4, open: 4 });
    const values = execute.mock.calls[1]![1] as Date[];
    // 7/3 começa às 05:00 UTC (EST); 8/3 tem 23 h e 9/3 já começa às 04:00 UTC (EDT).
    expect(values.at(-2)!.toISOString()).toBe('2026-03-07T05:00:00.000Z');
    expect(values[0]!.toISOString()).toBe('2026-03-08T05:00:00.000Z');
    expect(values[1]!.toISOString()).toBe('2026-03-09T04:00:00.000Z');
    expect(values.at(-1)!.toISOString()).toBe('2026-03-10T04:00:00.000Z');
  });

  it('adds every active space of the unit for the space `all`', async () => {
    const { pool, execute } = poolWith([{ bucket: 0, due: 5, open: 2 }],
      [{ id: 'space-a', name: 'A' }, { id: 'space-b', name: 'B' }]);
    const result = await new CentralDeadlinesService(pool, () => new Date('2026-12-08T14:47:00Z')).deadlines(session, 'server', 'all', 1);
    expect(result).toMatchObject({ spaceId: 'all', spaces: 2, days: [{ day: '2026-12-08', due: 5, open: 2 }] });
    // O escopo dos espaços vem da unidade da sessão e só troca o predicado do espaço.
    expect(execute.mock.calls[0]![1]).toEqual(['org-1', 'unit-1']);
    const [sql, values] = execute.mock.calls[2]! as [string, unknown[]];
    expect(sql).toContain('wi.organization_id = ? AND wi.unit_id = ? AND wi.space_id IN (?, ?)');
    expect(values).toEqual(expect.arrayContaining(['org-1', 'unit-1', 'space-a', 'space-b']));
  });

  it('rejects a period outside 1 to 31 days', async () => {
    const { pool } = poolWith([]);
    const service = new CentralDeadlinesService(pool);
    await expect(service.deadlines(session, 'server', 'space-1', 0)).rejects.toBeInstanceOf(InvalidCentralDeadlinesError);
    await expect(service.deadlines(session, 'server', 'space-1', 32)).rejects.toBeInstanceOf(InvalidCentralDeadlinesError);
  });
});
