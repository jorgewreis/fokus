import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'mysql2/promise';
import {
  CourtConsultationRestrictedError, CourtConsultationService, CourtProcessNotFoundError, registerCourtConsultationRoutes,
} from '../src/court-consultations.js';
import { buildRouteTestApp, syntheticAuthorization } from './helpers/route-app.js';

/** O serviço entra substituído: estas rotas só traduzem permissão, CNJ e erros; o ciclo de consulta fica em court-consultations-cycle.test.ts. */
describe('rotas de consulta ao tribunal', () => {
  let app: FastifyInstance;
  const pool = { query: vi.fn(), execute: vi.fn() } as unknown as Pool;
  const cnj = '0000832-36.1997.8.19.0001';
  const list = vi.fn();
  const request = vi.fn();
  const markSeen = vi.fn();
  const service = { list, request, markSeen } as unknown as CourtConsultationService;
  const build = (authorization = syntheticAuthorization(['process.read'])) => {
    app = buildRouteTestApp({ authorization });
    registerCourtConsultationRoutes(app, pool, service);
  };
  afterEach(async () => { vi.clearAllMocks(); await app?.close(); });

  it('recusa quem não lê processos em todas as rotas, sem chamar o serviço', async () => {
    build(syntheticAuthorization(['work.read']));
    for (const [method, url] of [['GET', `/processes/${cnj}/consultations`], ['POST', `/processes/${cnj}/consultations`], ['POST', `/processes/${cnj}/consultations/seen`]] as const) {
      const response = await app.inject({ method, url });
      expect(response.statusCode).toBe(403);
      expect(response.json()).toEqual({ error: 'permission_denied' });
    }
    expect(list).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
    expect(markSeen).not.toHaveBeenCalled();
  });

  it('lista com sessão, papel e CNJ; pedir e marcar como visto respondem 202 sem corpo', async () => {
    build();
    const consultations = { available: true, consultations: [], refresh: { enabled: true, maxAgeHours: 24, workerIntervalMs: 60_000 } };
    list.mockResolvedValue(consultations);
    const listed = await app.inject({ method: 'GET', url: `/processes/${cnj}/consultations` });
    expect(listed.statusCode).toBe(200);
    expect(listed.json()).toEqual(consultations);
    expect(list).toHaveBeenCalledWith(expect.objectContaining({ subject: 'synthetic-server' }), 'server', cnj);
    expect((await app.inject({ method: 'POST', url: `/processes/${cnj}/consultations` })).statusCode).toBe(202);
    expect((await app.inject({ method: 'POST', url: `/processes/${cnj}/consultations/seen` })).statusCode).toBe(202);
    expect(request).toHaveBeenCalledWith(expect.anything(), 'server', cnj);
    expect(markSeen).toHaveBeenCalledWith(expect.anything(), 'server', cnj);
  });

  it('recusa CNJ inválido com 422 e traduz os erros do serviço', async () => {
    build();
    const invalid = await app.inject({ method: 'GET', url: '/processes/1234567-89.2026.8.05.0001/consultations' });
    expect(invalid.statusCode).toBe(422);
    expect(invalid.json()).toEqual({ error: 'invalid_cnj' });
    expect(list).not.toHaveBeenCalled();
    list.mockRejectedValueOnce(new CourtProcessNotFoundError());
    const missing = await app.inject({ method: 'GET', url: `/processes/${cnj}/consultations` });
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toEqual({ error: 'process_not_found' });
    request.mockRejectedValueOnce(new CourtConsultationRestrictedError());
    const restricted = await app.inject({ method: 'POST', url: `/processes/${cnj}/consultations` });
    expect(restricted.statusCode).toBe(409);
    expect(restricted.json()).toEqual({ error: 'court_consultation_restricted' });
    expect(restricted.headers['cache-control']).toBe('no-store');
  });
});
