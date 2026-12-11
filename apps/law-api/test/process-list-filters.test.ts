import { describe, expect, it } from 'vitest';
import type { Pool } from 'mysql2/promise';
import type { LawSession } from '@fokus/auth';
import { ProcessListService } from '../src/processes.js';

const session = {
  issuer: 'https://cloud.synthetic.test', subject: 'synthetic-server', cpfHash: 'a'.repeat(64),
  issuedAt: Date.now(), authenticatedAt: Date.now(), mfaVerifiedAt: Date.now(), mfaMethods: ['totp'],
  tenant: { organizationId: 'synthetic-org', unitId: 'synthetic-unit' },
} as LawSession;

function recordingPool() {
  const calls: Array<{ sql: string; values: unknown[] }> = [];
  const pool = { execute: async (sql: string, values: unknown[] = []) => { calls.push({ sql, values }); return [[], []]; } } as unknown as Pool;
  return { pool, calls };
}

const listQuery = (calls: Array<{ sql: string; values: unknown[] }>) => calls.find((call) => call.sql.includes('FROM law_processes p'))!;

describe('filtros do Acervo (REI-736)', () => {
  it('filtra pela classe exata e pela prioridade legal declarada no processo, na ordem dos parâmetros', async () => {
    const { pool, calls } = recordingPool();
    await new ProcessListService(pool).list(session, 'lead', { limit: 50, query: '0000001', className: 'Ação Penal', priority: 'detained_defendant' });
    const { sql, values } = listQuery(calls);
    expect(sql).toContain('AND p.class_name = ?');
    expect(sql).toContain('law_process_legal_priorities lp');
    expect(values.slice(-3)).toEqual(['0000001%', 'Ação Penal', 'detained_defendant']);
  });

  it('não acrescenta condição quando os filtros não são informados', async () => {
    const { pool, calls } = recordingPool();
    await new ProcessListService(pool).list(session, 'lead', { limit: 50 });
    const { sql } = listQuery(calls);
    expect(sql).not.toContain('p.class_name = ?');
    expect(sql).not.toContain('law_process_legal_priorities lp');
  });
});
