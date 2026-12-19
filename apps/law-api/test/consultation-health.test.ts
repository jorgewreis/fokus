import type { Pool } from 'mysql2/promise';
import { describe, expect, it } from 'vitest';
import type { LawSession } from '@fokus/auth';
import { consultationHealthFromQueue, registerProcessRoutes } from '../src/process-routes.js';
import { buildRouteTestApp, syntheticAuthorization } from './helpers/route-app.js';

const session: LawSession = {
  issuer: 'https://cloud.synthetic.test', subject: 'server', cpfHash: 'a'.repeat(64), issuedAt: Date.now(), authenticatedAt: Date.now(),
  mfaVerifiedAt: Date.now(), mfaMethods: ['totp'], tenant: { organizationId: 'org', unitId: 'unit' },
};

describe('saúde da fila no módulo Processos (REI-853)', () => {
  it('soma pendentes, em execução e esgotadas a partir da fila', () => {
    expect(consultationHealthFromQueue({
      available: true,
      sources: ['datajud', 'djen'],
      counts: [
        { source: 'datajud', status: 'pending', total: 2 },
        { source: 'djen', status: 'pending', total: 1 },
        { source: 'datajud', status: 'running', total: 1 },
        { source: 'datajud', status: 'failed', total: 4 },
        { source: 'datajud', status: 'done', total: 99 },
      ],
      failures: [],
      failed: [],
      oldestPendingAt: '2026-12-16T12:00:00.000Z',
      restrictedProcesses: 0,
    })).toEqual({
      available: true, pending: 3, running: 1, failed: 4, oldestPendingAt: '2026-12-16T12:00:00.000Z',
    });
  });

  it('expõe o resumo a quem lê processos, sem exigir administrar a unidade', async () => {
    const status = {
      available: true, sources: ['datajud' as const],
      counts: [{ source: 'datajud' as const, status: 'failed' as const, total: 2 }],
      failures: [], failed: [], oldestPendingAt: null, restrictedProcesses: 0,
    };
    const denied = buildRouteTestApp({ session, authorization: syntheticAuthorization([]) });
    registerProcessRoutes(denied, { execute: async () => { throw new Error('pool'); } } as unknown as Pool, 'x'.repeat(32), {
      tables: { resolve: async () => null },
      court: { describe: async () => null, queueStatus: async () => status },
    });
    expect((await denied.inject('/processes/consultation-health')).statusCode).toBe(403);
    await denied.close();

    const app = buildRouteTestApp({ session, authorization: syntheticAuthorization(['process.read']) });
    registerProcessRoutes(app, { execute: async () => { throw new Error('pool'); } } as unknown as Pool, 'x'.repeat(32), {
      tables: { resolve: async () => null },
      court: { describe: async () => null, queueStatus: async () => status },
    });
    const response = await app.inject('/processes/consultation-health');
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ available: true, pending: 0, running: 0, failed: 2, oldestPendingAt: null });
    await app.close();
  });
});
