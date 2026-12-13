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
