import { describe, expect, it } from 'vitest';
import type { Pool } from 'mysql2/promise';
import type { LawSession } from '@fokus/auth';
import { ProcessListService, summarizeProcesses, type SummaryRow } from '../src/processes.js';

const session = {
  issuer: 'https://cloud.synthetic.test', subject: 'synthetic-server', cpfHash: 'a'.repeat(64),
  issuedAt: Date.now(), authenticatedAt: Date.now(), mfaVerifiedAt: Date.now(), mfaMethods: ['totp'],
  tenant: { organizationId: 'synthetic-org', unitId: 'synthetic-unit' },
} as LawSession;

const now = new Date('2026-12-10T12:00:00.000Z');
const row = (overrides: Partial<SummaryRow>): SummaryRow => ({
  className: 'Ação penal', confidentialityLevel: 0, createdAt: '2026-01-01T00:00:00.000Z',
  manualSituation: null, datajudEntries: null, hasNews: 0, ...overrides,
});

describe('painel de Gestão de Processos (REI-700)', () => {
  it('conta todos os processos, sem o limite da lista', () => {
    const rows = Array.from({ length: 180 }, (_, index) => row({ hasNews: index % 3 === 0 ? 1 : 0 }));
    const summary = summarizeProcesses(rows, now);
    expect(summary.total).toBe(180);
    expect(summary.withNews).toBe(60);
    expect(summary.generatedAt).toBe(now.toISOString());
  });

  it('usa a situação da unidade e, sem ela, a derivada do último andamento do DataJud', () => {
    const summary = summarizeProcesses([
      row({ manualSituation: 'Suspenso', datajudEntries: [{ date: '2026-12-01', title: 'Remetidos os autos' }] }),
      row({ datajudEntries: JSON.stringify([{ date: '2026-11-01', title: 'Juntada' }, { date: '2026-12-01', title: 'Remetidos os autos' }]) }),
      row({ datajudEntries: [{ date: '2026-12-01', title: 'Remetidos os autos' }] }),
      row({}),
      row({ datajudEntries: 'não é json' }),
    ], now);
    expect(summary.situations).toEqual([
      { label: 'Em Grau de Recurso', value: 2 },
      { label: null, value: 2 },
      { label: 'Suspenso', value: 1 },
    ]);
    expect(summary.noSituation).toBe(2);
  });

  it('conta restritos a partir do sigilo 2, os cadastrados em 30 dias e ordena as classes', () => {
    const summary = summarizeProcesses([
      row({ confidentialityLevel: '2', createdAt: new Date('2026-12-01T00:00:00.000Z') }),
      row({ confidentialityLevel: 1, className: 'Inquérito policial', createdAt: '2026-11-10T12:00:00.000Z' }),
      row({ confidentialityLevel: 5, className: '  ' }),
      row({ className: 'Inquérito policial' }),
    ], now);
    expect(summary.restricted).toBe(2);
    expect(summary.recent).toBe(2);
    expect(summary.classes).toEqual([
      { label: 'Inquérito policial', value: 2 },
      { label: 'Ação penal', value: 1 },
      { label: null, value: 1 },
    ]);
  });

  it('lê só a unidade da sessão e aplica a visibilidade do perfil', async () => {
    const calls: Array<{ sql: string; values: unknown[] }> = [];
    const pool = { execute: async (sql: string, values: unknown[]) => {
      calls.push({ sql, values });
      return [[row({ hasNews: 1 })], []];
    } } as unknown as Pool;
    const summary = await new ProcessListService(pool).summary(session, 'server', now);
    expect(summary.total).toBe(1);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.sql).not.toMatch(/LIMIT/);
    expect(calls[0]!.sql).toMatch(/law_process_inclusions/);
    expect(calls[0]!.values.slice(0, 4)).toEqual(['synthetic-org', 'synthetic-unit', 'server', 'server']);
  });
});
