import { randomBytes } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';
import { InMemoryLawSessionStore, registerLawAuthentication } from '../src/auth.js';

const origin = 'http://127.0.0.1:3400';
let tokenCounter = 0;
const body = { idToken: 'synthetic-id-token', nonce: 'synthetic-nonce-0123456789' };

function build(subject: () => string, perIp = 2, perAccount = 2, trustProxy: string | false = false): FastifyInstance {
  const app = Fastify({ trustProxy });
  registerLawAuthentication(app, {
    store: new InMemoryLawSessionStore(),
    csrfSecret: randomBytes(32).toString('base64url'),
    allowedOrigin: origin,
    secureCookies: false,
    cpfIdentitySecret: 'test-secret-that-is-at-least-thirty-two-bytes',
    rateLimits: { perIp: { max: perIp, windowMs: 60_000 }, perAccount: { max: perAccount, windowMs: 60_000 } },
    tenantContextResolver: { resolve: async () => ({ organizationId: 'synthetic-org-a', unitId: 'synthetic-unit-a' }) },
    profileStore: { saveDisplayName: async () => undefined, read: async () => ({ displayName: null, unitName: null, userIdentifier: null }) },
    oidcVerifier: {
      verify: async () => ({
        issuer: 'https://fokuscloud.com.br', subject: subject(), cpf: '52998224725', emailVerified: true as const,
        authenticatedAt: Date.now() - 1_000, mfaVerifiedAt: Date.now() - 500, mfaMethods: ['totp'] as const,
        tokenId: `synthetic-token-${(tokenCounter += 1)}-0123456789`, tokenExpiresAt: Date.now() + 30_000,
      }),
    },
  });
  return app;
}

describe('rate limit on the auth routes', () => {
  let app: FastifyInstance;
  let subject = 'synthetic-user-001';
  const exchange = (remoteAddress: string) => app.inject({ method: 'POST', url: '/auth/exchange', remoteAddress, payload: body });

  beforeEach(() => { subject = 'synthetic-user-001'; app = build(() => subject); });
  afterEach(async () => { await app.close(); });

  it('refuses the request after the per-address limit, with 429 and Retry-After', async () => {
    expect((await exchange('10.0.0.1')).statusCode).toBe(204);
    subject = 'synthetic-user-002';
    expect((await exchange('10.0.0.1')).statusCode).toBe(204);
    subject = 'synthetic-user-003';
    const refused = await exchange('10.0.0.1');
    expect(refused.statusCode).toBe(429);
    expect(refused.json()).toEqual({ error: 'too_many_requests' });
    expect(Number(refused.headers['retry-after'])).toBeGreaterThan(0);
    expect(refused.headers['cache-control']).toBe('no-store');
  });

  it('does not let one address use up the allowance of another', async () => {
    await exchange('10.0.0.1'); await exchange('10.0.0.1');
    expect((await exchange('10.0.0.1')).statusCode).toBe(429);
    subject = 'synthetic-user-002'; // outra conta: aqui só o endereço está em jogo
    expect((await exchange('10.0.0.2')).statusCode).toBe(204);
  });

  it('limits one account even when the requests come from different addresses', async () => {
    expect((await exchange('10.0.0.1')).statusCode).toBe(204);
    expect((await exchange('10.0.0.2')).statusCode).toBe(204);
    expect((await exchange('10.0.0.3')).statusCode).toBe(429);
    subject = 'synthetic-user-009';
    expect((await exchange('10.0.0.4')).statusCode).toBe(204);
  });

  it('counts the support exchange against the same address allowance', async () => {
    await exchange('10.0.0.1'); subject = 'synthetic-user-002'; await exchange('10.0.0.1');
    const support = await app.inject({
      method: 'POST', url: '/auth/support-exchange', remoteAddress: '10.0.0.1',
      payload: { ...body, organizationId: 'synthetic-org-a', unitId: 'synthetic-unit-a', reason: 'Chamado de teste sintético', ticket: 'TCK-001' },
    });
    expect(support.statusCode).toBe(429);
  });

  it('behind a trusted proxy, counts each client from X-Forwarded-For instead of the proxy address', async () => {
    await app.close();
    app = build(() => `synthetic-user-${(tokenCounter += 1)}`, 2, 100, 'loopback');
    // O servidor Next e o nginx chegam por 127.0.0.1; quem distingue as pessoas é a cadeia de X-Forwarded-For.
    const via = (client: string) => app.inject({ method: 'POST', url: '/auth/exchange', remoteAddress: '127.0.0.1', headers: { 'x-forwarded-for': client }, payload: body });
    expect((await via('203.0.113.1')).statusCode).toBe(204);
    expect((await via('203.0.113.1')).statusCode).toBe(204);
    expect((await via('203.0.113.1')).statusCode).toBe(429);
    expect((await via('203.0.113.2')).statusCode).toBe(204);
    // Um endereço falso à esquerda não troca o balde: vale o último salto que não é de confiança.
    expect((await via('198.51.100.9, 203.0.113.1')).statusCode).toBe(429);
  });

  it('does not limit the session routes that have no password-like input', async () => {
    for (let index = 0; index < 5; index += 1) {
      expect((await app.inject({ method: 'GET', url: '/auth/session', remoteAddress: '10.0.0.1' })).statusCode).toBe(401);
    }
  });
});
