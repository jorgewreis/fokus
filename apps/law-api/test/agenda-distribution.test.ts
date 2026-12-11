import type { LawSession } from '@fokus/auth';
import { describe, expect, it, vi } from 'vitest';
import { drawLottery } from '../src/allocation.js';

const session = { issuer: 'https://issuer.synthetic', subject: 'lead', tenant: { organizationId: 'org', unitId: 'unit' } } as LawSession;

describe('sorteio e afastamentos (REI-718)', () => {
  it('deixa de fora quem está afastado hoje, mesmo com menos tarefas', async () => {
    const execute = vi.fn(async (sql: string) => {
      if (sql.includes('FROM law_staff_absences')) return [[{ subject: 'maria' }], []];
      if (sql.includes('FROM law_user_unit_roles AS r')) return [[{ subject: 'jose', openTasks: 5 }, { subject: 'maria', openTasks: 0 }], []];
      return [[{ ok: 1 }], []];
    });
    const result = await drawLottery({ execute } as never, session, { processId: 'p', confidentialityLevel: 0 });
    expect(result?.subject).toBe('jose');
    expect(result?.draw.candidates.map((candidate) => candidate.subject)).toEqual(['jose']);
  });

  it('sem ninguém disponível, não sorteia', async () => {
    const execute = vi.fn(async (sql: string) => {
      if (sql.includes('FROM law_staff_absences')) return [[{ subject: 'maria' }], []];
      if (sql.includes('FROM law_user_unit_roles AS r')) return [[{ subject: 'maria', openTasks: 0 }], []];
      return [[{ ok: 1 }], []];
    });
    await expect(drawLottery({ execute } as never, session, { processId: 'p', confidentialityLevel: 0 })).resolves.toBeUndefined();
  });
});
