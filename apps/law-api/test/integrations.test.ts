import type { Pool, RowDataPacket } from 'mysql2/promise';
import { describe, expect, it } from 'vitest';
import type { LawSession } from '@fokus/auth';
import { CnjTableService, syncErrorText, tableVersionOf } from '../src/cnj-tables.js';
import { CourtConsultationService, type CourtSource } from '../src/court-consultations.js';
import { courtRefreshPolicy, registerIntegrationRoutes } from '../src/integrations.js';
import { buildRouteTestApp, syntheticAuthorization } from './helpers/route-app.js';

const source: CourtSource = { code: 'datajud', consult: async () => [] };
const session: LawSession = {
  issuer: 'https://cloud.synthetic.test', subject: 'admin', cpfHash: 'a'.repeat(64), issuedAt: Date.now(), authenticatedAt: Date.now(),
  mfaVerifiedAt: Date.now(), mfaMethods: ['totp'], tenant: { organizationId: 'org', unitId: 'unit' },
};

describe('política da consulta externa (REI-843)', () => {
  it('liga o worker e a nova consulta diária em produção, e desliga fora dela sem variável', () => {
    expect(courtRefreshPolicy({}, 'production')).toEqual({ enabled: true, maxAgeHours: 24, workerIntervalMs: 60_000 });
    expect(courtRefreshPolicy({}, 'development')).toEqual({ enabled: false, maxAgeHours: 24, workerIntervalMs: 0 });
    expect(courtRefreshPolicy({ LAW_COURT_WORKER_INTERVAL_MS: '0' }, 'production').enabled).toBe(false);
    expect(courtRefreshPolicy({ LAW_COURT_REFRESH_HOURS: '0' }, 'production')).toEqual({ enabled: false, maxAgeHours: 0, workerIntervalMs: 60_000 });
    expect(courtRefreshPolicy({ LAW_COURT_WORKER_INTERVAL_MS: '30000', LAW_COURT_REFRESH_HOURS: '12' }, 'development'))
      .toEqual({ enabled: true, maxAgeHours: 12, workerIntervalMs: 30_000 });
    // Valor inválido volta ao padrão; menos de 1 s desliga o worker.
    expect(courtRefreshPolicy({ LAW_COURT_WORKER_INTERVAL_MS: 'x' }, 'production').workerIntervalMs).toBe(60_000);
    expect(courtRefreshPolicy({ LAW_COURT_WORKER_INTERVAL_MS: '500' }, 'production').workerIntervalMs).toBe(0);
  });
});

describe('nova consulta periódica (REI-843)', () => {
  function fake(due: Array<Record<string, unknown>>, updated: number[]) {
    const sql: Array<{ statement: string; values: unknown[] }> = [];
    const execute = async (statement: string, values: unknown[] = []) => {
      sql.push({ statement, values });
      if (/^\s*SELECT c\.organization_id/.test(statement)) return [due as RowDataPacket[], []];
      if (/UPDATE law_court_consultations SET status = 'pending'/.test(statement)) return [{ affectedRows: updated.shift() ?? 0 }, []];
      return [[], []];
    };
    return { pool: { execute } as unknown as Pool, sql };
  }

  it('volta à fila as consultas de processos ativos vencidas na política, sem tocar a que já está na fila', async () => {
    const now = new Date('2026-12-16T12:00:00.000Z');
    const due = [
      { organizationId: 'org', unitId: 'unit', processId: 'p1', source: 'datajud' },
      { organizationId: 'org', unitId: 'unit', processId: 'p2', source: 'datajud' },
    ];
    // p2 entrou na fila por pedido manual entre a leitura e a gravação: a gravação não pega.
    const { pool, sql } = fake(due, [1, 0]);
    const service = new CourtConsultationService(pool, [source]);
    expect(await service.scheduleRefresh(now, 24 * 60 * 60 * 1000, 50)).toBe(1);
    const select = sql[0]!;
    expect(select.statement).toContain('p.confidentiality_level = 0');
    expect(select.statement).toMatch(/NOT LIKE '%arquiv%'/);
    expect(select.statement).toContain('LIMIT 50');
    expect(select.values).toEqual(['datajud', new Date('2026-12-15T12:00:00.000Z'), new Date('2026-12-15T12:00:00.000Z')]);
    const updates = sql.filter((entry) => entry.statement.includes("SET status = 'pending'"));
    expect(updates).toHaveLength(2);
    expect(updates[0]!.statement).toContain("status IN ('done', 'failed')");
    expect(updates[0]!.values).toEqual([now, now, 'org', 'unit', 'p1', 'datajud']);
  });

  it('não faz nada sem fonte configurada ou com a política desligada', async () => {
    const { pool, sql } = fake([], []);
    expect(await new CourtConsultationService(pool, []).scheduleRefresh()).toBe(0);
    expect(await new CourtConsultationService(pool, [source]).scheduleRefresh(new Date(), 0)).toBe(0);
    expect(sql).toHaveLength(0);
  });
});

describe('TPU com histórico e desativação (REI-843)', () => {
  type Item = { kind: string; code: number; active: boolean; synced: Date; removed: Date | null };
  function tpuPool(seed: Array<Omit<Item, 'synced' | 'removed'>> = []) {
    const items: Item[] = seed.map((item) => ({ ...item, synced: new Date('2026-01-01T00:00:00Z'), removed: null }));
    const runs: Array<Record<string, unknown>> = [];
    const execute = async (statement: string, values: unknown[] = []) => {
      if (statement.startsWith('INSERT INTO law_cnj_sync_runs')) {
        runs.push({ run_id: runs.length + 1, kind: values[0], status: 'running', started: values[1] });
        return [{ insertId: runs.length }, []];
      }
      if (statement.startsWith('UPDATE law_cnj_sync_runs')) {
        const [status, count, deactivated, version, error, id] = values;
        Object.assign(runs[(id as number) - 1]!, { status, items: count, deactivated, version, error });
        return [{ affectedRows: 1 }, []];
      }
      if (statement.includes('INSERT INTO law_cnj_table_items')) {
        for (let at = 0; at < values.length; at += 7) {
          const [kind, code, , , active, , synced] = values.slice(at, at + 7) as [string, number, string, null, boolean, null, Date];
          const found = items.find((item) => item.kind === kind && item.code === code);
          if (found) Object.assign(found, { active, synced, removed: null });
          else items.push({ kind, code, active, synced, removed: null });
        }
        return [{ affectedRows: 1 }, []];
      }
      const stale = (kind: unknown, since: unknown) => items.filter((item) => item.kind === kind && item.active && item.synced < (since as Date));
      if (statement.includes('SELECT COUNT(*) AS total FROM law_cnj_table_items')) return [[{ total: stale(values[0], values[1]).length }], []];
      if (statement.startsWith('UPDATE law_cnj_table_items SET active = FALSE')) {
        const rows = stale(values[0], values[1]);
        for (const row of rows) Object.assign(row, { active: false, removed: new Date() });
        return [{ affectedRows: rows.length }, []];
      }
      return [[], []];
    };
    return { pool: { execute } as unknown as Pool, items, runs };
  }
  const answer = (body: unknown, status = 200) => async () => ({ ok: status === 200, status, json: async () => body });

  it('registra a execução com a versão, desativa o que saiu da fonte e reativa o que voltou', async () => {
    const { pool, items, runs } = tpuPool([{ kind: 'class', code: 1, active: true }, { kind: 'class', code: 2, active: true }, { kind: 'class', code: 3, active: true }]);
    const body = [{ cod_item: 1, nome: 'Um', data_versao: '2026-10-01' }, { cod_item: 2, nome: 'Dois', data_versao: '2026-11-01' }];
    await new CnjTableService(pool, 'https://cnj.example.test', answer(body)).sync('class');
    expect(runs[0]).toMatchObject({ kind: 'class', status: 'ok', items: 2, deactivated: 1, version: '2026-11-01', error: null });
    expect(items.find((item) => item.code === 3)).toMatchObject({ active: false });
    expect(items.find((item) => item.code === 3)!.removed).toBeInstanceOf(Date);
    await new CnjTableService(pool, 'https://cnj.example.test', answer([...body, { cod_item: 3, nome: 'Três' }])).sync('class');
    expect(items.find((item) => item.code === 3)).toMatchObject({ active: true, removed: null });
  });

  it('não desativa nada quando a fonte traz menos da metade da tabela', async () => {
    const { pool, items, runs } = tpuPool([1, 2, 3, 4, 5].map((code) => ({ kind: 'subject', code, active: true })));
    await new CnjTableService(pool, 'https://cnj.example.test', answer([{ cod_item: 1, nome: 'Só um' }])).sync('subject');
    expect(runs[0]).toMatchObject({ status: 'ok', items: 1, deactivated: 0 });
    expect(items.filter((item) => item.active)).toHaveLength(5);
  });

  it('a falha fica registrada com a causa, sem endereço nem corpo, e as outras tabelas seguem', async () => {
    const { pool, runs } = tpuPool();
    const service = new CnjTableService(pool, 'https://cnj.example.test/secreto', answer({}, 503));
    await expect(service.syncDue()).rejects.toThrow('HTTP 503');
    expect(runs.map((run) => run.kind)).toEqual(['class', 'subject', 'movement']);
    expect(runs.every((run) => run.status === 'failed' && run.error === 'tabela do CNJ: HTTP 503')).toBe(true);
    expect(syncErrorText(new TypeError('fetch failed https://cnj.example.test/secreto'))).toBe('tabela do CNJ: falha de rede ou de leitura');
    expect(syncErrorText(Object.assign(new Error('aborted'), { name: 'AbortError' }))).toBe('tabela do CNJ: tempo esgotado');
    expect(tableVersionOf([{ code: 1, name: 'a', parentCode: null, active: true, version: null }])).toBeNull();
  });
});

describe('rotas de Sistema › Integrações (REI-843)', () => {
  const status = { available: true, sources: ['datajud' as const], counts: [{ source: 'datajud' as const, status: 'failed' as const, total: 2 }],
    failures: [{ reason: 'timeout' as const, total: 2 }], failed: [], oldestPendingAt: null, restrictedProcesses: 3 };
  const tpu = [{ kind: 'class' as const, active: 10, removed: 1, lastSuccessAt: null,
    lastRun: { status: 'failed' as const, startedAt: '2026-12-16T03:00:00.000Z', finishedAt: '2026-12-16T03:00:01.000Z', items: null, deactivated: null, version: null, error: 'tabela do CNJ: HTTP 503' } }];
  const build = (permissions: Parameters<typeof syntheticAuthorization>[0]) => {
    const app = buildRouteTestApp({ session, authorization: syntheticAuthorization(permissions) });
    let retried = 0;
    registerIntegrationRoutes(app, {
      court: { queueStatus: async () => status, retryFailed: async () => { retried += 1; return 2; } } as never,
      tables: { status: async () => tpu } as never,
      tpuConfigured: true, refresh: { enabled: true, maxAgeHours: 24, workerIntervalMs: 60_000 },
    });
    return { app, retried: () => retried };
  };

  it('mostra a fila, as falhas e o erro da TPU a quem administra a unidade, e reprocessa em lote', async () => {
    const denied = build([]);
    expect((await denied.app.inject('/unit/integrations')).statusCode).toBe(403);
    expect((await denied.app.inject({ method: 'POST', url: '/unit/integrations/consultations/retry' })).statusCode).toBe(403);
    await denied.app.close();

    const { app, retried } = build(['unit.policies.manage']);
    const response = await app.inject('/unit/integrations');
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ consultations: { restrictedProcesses: 3, refresh: { enabled: true } },
      tpu: { configured: true, tables: [{ kind: 'class', lastRun: { status: 'failed', error: 'tabela do CNJ: HTTP 503' } }] } });
    const retry = await app.inject({ method: 'POST', url: '/unit/integrations/consultations/retry' });
    expect(retry.json()).toEqual({ retried: 2 });
    expect(retried()).toBe(1);
    await app.close();
  });
});
