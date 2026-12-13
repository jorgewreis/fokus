import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { lawContext, lawSessionOf, requiredPermissions } from '../src/permission-gate.js';
import { buildRouteTestApp, syntheticAuthorization } from './helpers/route-app.js';

describe('gate de permissão por rota', () => {
  let app: FastifyInstance;
  afterEach(async () => app?.close());

  it('traduz o valor de config.permission nas permissões exigidas', () => {
    expect(requiredPermissions('work.read')).toEqual(['work.read']);
    expect(requiredPermissions(['work.read', 'work.update'])).toEqual(['work.read', 'work.update']);
    expect(requiredPermissions('authorized')).toEqual([]);
    expect(requiredPermissions('session')).toEqual([]);
  });

  it('resolve a autorização uma vez e entrega sessão e snapshot ao handler', async () => {
    let resolved = 0;
    app = buildRouteTestApp({ authorization: async () => { resolved += 1; return syntheticAuthorization(['work.read']); } });
    app.get('/read', { config: { permission: 'work.read' } }, async (request) => {
      const { session, authorization } = lawContext(request);
      return { subject: session.subject, role: authorization.role };
    });
    const response = await app.inject('/read');
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ subject: 'synthetic-server', role: 'server' });
    expect(resolved).toBe(1);
  });

  it('recusa com 403 permission_denied e no-store quando falta uma das permissões ou não há perfil', async () => {
    app = buildRouteTestApp({ authorization: syntheticAuthorization(['work.read']) });
    app.get('/both', { config: { permission: ['work.read', 'work.update'] } }, async () => ({ ok: true }));
    const denied = await app.inject('/both');
    expect(denied.statusCode).toBe(403);
    expect(denied.headers['cache-control']).toBe('no-store');
    expect(denied.json()).toEqual({ error: 'permission_denied' });

    const none = buildRouteTestApp({ authorization: null });
    none.get('/any', { config: { permission: 'authorized' } }, async () => ({ ok: true }));
    expect((await none.inject('/any')).statusCode).toBe(403);
    await none.close();
  });

  it('com o módulo desligado nenhuma permissão vale', async () => {
    app = buildRouteTestApp({ authorization: syntheticAuthorization(['work.read'], { moduleEnabled: false }) });
    app.get('/read', { config: { permission: 'work.read' } }, async () => ({ ok: true }));
    expect((await app.inject('/read')).statusCode).toBe(403);
  });

  it("'authorized' só exige perfil e 'session' nem resolve a autorização", async () => {
    let resolved = 0;
    app = buildRouteTestApp({ authorization: async () => { resolved += 1; return syntheticAuthorization([]); } });
    app.get('/authorized', { config: { permission: 'authorized' } }, async (request) => ({ permissions: lawContext(request).authorization.permissions }));
    app.get('/session', { config: { permission: 'session' } }, async (request) => ({ subject: lawSessionOf(request).subject }));
    expect((await app.inject('/authorized')).json()).toEqual({ permissions: [] });
    expect((await app.inject('/session')).json()).toEqual({ subject: 'synthetic-server' });
    expect(resolved).toBe(1);
  });

  it('ler a autorização sem config.permission é erro de montagem, não 403', async () => {
    app = buildRouteTestApp();
    app.get('/wrong', async (request) => lawContext(request));
    expect((await app.inject('/wrong')).statusCode).toBe(500);
  });
});
