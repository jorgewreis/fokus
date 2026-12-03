import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { afterEach, beforeEach, describe, it } from 'node:test';
import Fastify, { type FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import { InMemoryLawSessionStore, registerLawAuthentication } from '../src/auth.js';

const origin = 'http://127.0.0.1:3400';
const identity = {
  issuer: 'https://fokuscloud.com.br',
  subject: 'synthetic-user-001',
  emailVerified: true as const,
  authenticatedAt: Date.now() - 1_000,
  mfaVerifiedAt: Date.now() - 500,
  mfaMethods: ['totp'] as const,
};

describe('Law API session boundary', () => {
  let app: FastifyInstance;

  beforeEach(async () => {
    app = Fastify();
    await app.register(cors, {
      origin,
      credentials: true,
      methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['content-type', 'x-csrf-token'],
    });
    registerLawAuthentication(app, {
      store: new InMemoryLawSessionStore(),
      csrfSecret: randomBytes(32).toString('base64url'),
      allowedOrigin: origin,
      secureCookies: false,
      oidcVerifier: {
        verify: async () => ({ ...identity, tokenId: 'synthetic-token-id-1234567890', tokenExpiresAt: Date.now() + 30_000 }),
      },
    });
    app.get('/health', { config: { auth: 'public' } }, async () => ({ status: 'ok' }));
    app.get('/private', async (request) => ({ subject: request.lawSession!.subject }));
    app.post('/private', async (request) => ({ subject: request.lawSession!.subject }));
    app.post('/__test/issue', { config: { auth: 'public' } }, async (_request, reply) => {
      const session = await app.lawSessionAuthority.issue(identity, reply);
      return { subject: session.subject };
    });
    app.post('/__test/issue-invalid', { config: { auth: 'public' } }, async (_request, reply) => {
      await app.lawSessionAuthority.issue({ ...identity, mfaMethods: [] }, reply);
      return { ok: true };
    });
    await app.ready();
  });

  afterEach(async () => app.close());

  async function issueSession() {
    const response = await app.inject({ method: 'POST', url: '/__test/issue' });
    assert.equal(response.statusCode, 200);
    const cookies = response.headers['set-cookie'];
    assert.ok(Array.isArray(cookies));
    return {
      session: cookies.find((cookie) => cookie.startsWith('law_session='))!,
      csrf: cookies.find((cookie) => cookie.startsWith('law_csrf='))!,
      csrfValue: cookies.find((cookie) => cookie.startsWith('law_csrf='))!.split(';')[0]!.split('=')[1]!,
    };
  }

  it('keeps health public and denies all other routes without a server session', async () => {
    assert.equal((await app.inject('/health')).statusCode, 200);
    const response = await app.inject('/private');
    assert.equal(response.statusCode, 401);
    assert.deepEqual(response.json(), { error: 'unauthenticated' });
    assert.equal(response.headers['cache-control'], 'no-store');
  });

  it('requires an exact trusted origin and a session-bound double-submit CSRF token', async () => {
    const cookies = await issueSession();
    const cookieHeader = `${cookies.session.split(';')[0]}; ${cookies.csrf.split(';')[0]}`;

    const wrongOrigin = await app.inject({
      method: 'POST', url: '/private', headers: {
        cookie: cookieHeader, origin: 'https://evil.example', 'x-csrf-token': cookies.csrfValue,
      },
    });
    assert.equal(wrongOrigin.statusCode, 403);

    const missingHeader = await app.inject({
      method: 'POST', url: '/private', headers: { cookie: cookieHeader, origin },
    });
    assert.equal(missingHeader.statusCode, 403);

    const accepted = await app.inject({
      method: 'POST', url: '/private', headers: {
        cookie: cookieHeader, origin, 'x-csrf-token': cookies.csrfValue,
      },
    });
    assert.equal(accepted.statusCode, 200);
    assert.deepEqual(accepted.json(), { subject: identity.subject });
  });

  it('does not accept duplicate cookies or frontend-supplied identity', async () => {
    const cookies = await issueSession();
    const sessionPair = cookies.session.split(';')[0]!;
    const duplicate = await app.inject({
      url: '/private', headers: { cookie: `${sessionPair}; ${sessionPair}` },
    });
    assert.equal(duplicate.statusCode, 401);

    const spoofed = await app.inject({
      method: 'POST', url: '/private', payload: { subject: 'attacker' },
    });
    assert.equal(spoofed.statusCode, 401);
  });

  it('revokes the server session and clears both cookies on logout', async () => {
    const cookies = await issueSession();
    const cookieHeader = `${cookies.session.split(';')[0]}; ${cookies.csrf.split(';')[0]}`;
    const response = await app.inject({
      method: 'POST', url: '/auth/logout', headers: {
        cookie: cookieHeader, origin, 'x-csrf-token': cookies.csrfValue,
      },
    });
    assert.equal(response.statusCode, 204);
    assert.match(response.headers['set-cookie']!.toString(), /law_session=; Path=\/; Max-Age=0/);
    assert.match(response.headers['set-cookie']!.toString(), /law_csrf=; Path=\/; Max-Age=0/);
    assert.equal((await app.inject({ url: '/private', headers: { cookie: cookieHeader } })).statusCode, 401);
  });

  it('refuses to create sessions without verified email and completed MFA', async () => {
    const response = await app.inject({ method: 'POST', url: '/__test/issue-invalid' });
    assert.equal(response.statusCode, 500);
    assert.deepEqual(response.headers['set-cookie'], undefined);
  });

  it('exchanges a verified OIDC token once and creates a Law-owned session', async () => {
    const body = { idToken: 'synthetic-signed-id-token', nonce: 'n'.repeat(32) };
    const first = await app.inject({ method: 'POST', url: '/auth/exchange', payload: body });
    assert.equal(first.statusCode, 204);
    assert.match(first.headers['set-cookie']!.toString(), /law_session=/);
    const replay = await app.inject({ method: 'POST', url: '/auth/exchange', payload: body });
    assert.equal(replay.statusCode, 401);
    assert.deepEqual(replay.json(), { error: 'invalid_identity_token' });
  });
});
