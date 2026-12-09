import { describe, expect, it, vi } from 'vitest';
import type { Pool } from 'mysql2/promise';
import type { LawSession } from '@fokus/auth';
import { CentralDeadlinesService, InvalidCentralDeadlinesError } from '../src/central-deadlines.js';

const session = {
  issuer: 'https://issuer.example', subject: 'user-1',
  tenant: { organizationId: 'org-1', unitId: 'unit-1' },
} as unknown as LawSession;

function poolWith(rows: unknown[]) {
  const execute = vi.fn()
    .mockResolvedValueOnce([[{ space_id: 'space-1' }]])
    .mockResolvedValueOnce([rows]);
  return { pool: { execute } as unknown as Pool, execute };
}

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
    // O primeiro dia começa à meia-noite de Salvador (03:00 UTC).
    const params = execute.mock.calls[1][1] as unknown[];
    expect((params[0] as Date).toISOString()).toBe('2026-11-24T03:00:00.000Z');
  });

  it('rejects a period outside 1 to 31 days', async () => {
    const { pool } = poolWith([]);
    const service = new CentralDeadlinesService(pool);
    await expect(service.deadlines(session, 'server', 'space-1', 0)).rejects.toBeInstanceOf(InvalidCentralDeadlinesError);
    await expect(service.deadlines(session, 'server', 'space-1', 32)).rejects.toBeInstanceOf(InvalidCentralDeadlinesError);
  });
});
