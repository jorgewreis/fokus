import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';
import { registerGlobalRateLimit } from '../src/rate-limit.js';

describe('teto global de requisições', () => {
  it('responde 429 com corpo próprio ao passar do teto e deixa a saúde fora do limite', async () => {
    const app = Fastify();
    await registerGlobalRateLimit(app, { max: 2, windowMs: 60_000 });
    app.get('/work', async () => ({ ok: true }));
    app.get('/health/live', async () => ({ status: 'ok' }));
    await app.ready();

    expect((await app.inject({ method: 'GET', url: '/work' })).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/work' })).statusCode).toBe(200);
    const limited = await app.inject({ method: 'GET', url: '/work' });
    expect(limited.statusCode).toBe(429);
    expect(limited.headers['retry-after']).toBeDefined();
    expect(limited.json()).toMatchObject({ statusCode: 429, code: 'rate_limited', message: expect.stringContaining('60 s') });

    for (let i = 0; i < 5; i += 1) expect((await app.inject({ method: 'GET', url: '/health/live' })).statusCode).toBe(200);
    await app.close();
  });
});

describe('teto global antes da sessão', () => {
  // Como em server.ts: o limitador entra antes do gancho de autenticação, que consulta o banco a cada requisição.
  async function appWithSession(max: number) {
    const app = Fastify();
    let lookups = 0;
    app.get('/before', async () => ({ ok: true }));
    await registerGlobalRateLimit(app, { max, windowMs: 60_000 });
    app.addHook('onRequest', async (request, reply) => {
      if (request.url.startsWith('/health')) return;
      lookups += 1;
      return reply.code(401).send({ error: 'unauthenticated' });
    });
    app.get('/work', async () => ({ ok: true }));
    await app.ready();
    return { app, lookups: () => lookups };
  }

  it('conta e barra a requisição com sessão inválida antes de ela chegar ao banco', async () => {
    const { app, lookups } = await appWithSession(2);
    const codes = [];
    for (let i = 0; i < 5; i += 1) {
      codes.push((await app.inject({ method: 'GET', url: '/work', headers: { cookie: 'law_session=forjado' } })).statusCode);
    }
    expect(codes).toEqual([401, 401, 429, 429, 429]);
    expect(lookups()).toBe(2);
    await app.close();
  });

  it('limita também endereço inexistente e rota registrada antes do limitador', async () => {
    const { app, lookups } = await appWithSession(2);
    const codes = [];
    for (const url of ['/nao-existe', '/before', '/before', '/nao-existe']) codes.push((await app.inject({ method: 'GET', url })).statusCode);
    expect(codes).toEqual([401, 401, 429, 429]);
    expect(lookups()).toBe(2);
    for (let i = 0; i < 5; i += 1) expect((await app.inject({ method: 'GET', url: '/health/live' })).statusCode).toBe(404);
    await app.close();
  });
});
