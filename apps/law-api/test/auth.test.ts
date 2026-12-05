import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { afterEach, beforeEach, describe, it } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import { InMemoryLawSessionStore, registerLawAuthentication } from '../src/auth.js';
import type { TenantContext } from '@fokus/auth';

const origin = 'http://127.0.0.1:3400';
const identity = {
  issuer: 'https://fokuscloud.com.br',
  subject: 'synthetic-user-001',
  cpf: '52998224725',
  emailVerified: true as const,
  authenticatedAt: Date.now() - 1_000,
  mfaVerifiedAt: Date.now() - 500,
  mfaMethods: ['totp'] as const,
};
const tenant: TenantContext = { organizationId: 'synthetic-org-a', unitId: 'synthetic-unit-a' };
const cpfIdentitySecret = 'test-secret-that-is-at-least-thirty-two-bytes';

describe('Law API session boundary', () => {
  let app: FastifyInstance;
  let tenantContext: TenantContext | null;
  let resolvedIdentity: { issuer: string; subject: string } | null;
  let claimedName: string | undefined;
  let savedNames: { subject: string; tenant: TenantContext; displayName: string }[];

  beforeEach(async () => {
    tenantContext = tenant;
    resolvedIdentity = null;
    claimedName = undefined;
    savedNames = [];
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
      cpfIdentitySecret,
      tenantContextResolver: {
        resolve: async (issuer, subject, cpf) => {
          resolvedIdentity = { issuer, subject };
          assert.equal(cpf, identity.cpf);
          return tenantContext;
        },
      },
      profileStore: {
        saveDisplayName: async (_issuer, subject, scope, displayName) => { savedNames.push({ subject, tenant: scope, displayName }); },
        read: async () => ({ displayName: savedNames.at(-1)?.displayName ?? null, unitName: 'Unidade sintética', userIdentifier: 'CPF •••• 4725' }),
      },
      oidcVerifier: {
        verify: async () => ({ ...identity, ...(claimedName ? { displayName: claimedName } : {}),
          tokenId: 'synthetic-token-id-1234567890', tokenExpiresAt: Date.now() + 30_000 }),
      },
    });
    app.get('/health', { config: { auth: 'public' } }, async () => ({ status: 'ok' }));
    app.get('/private', async (request) => ({ subject: request.lawSession!.subject }));
    app.post('/private', async (request) => ({ subject: request.lawSession!.subject }));
    app.post('/__test/issue', { config: { auth: 'public' } }, async (_request, reply) => {
      const session = await app.lawSessionAuthority.issue(identity, tenant, reply);
      return { subject: session.subject, tenant: session.tenant };
    });
    app.post('/__test/issue-invalid', { config: { auth: 'public' } }, async (_request, reply) => {
      await app.lawSessionAuthority.issue({ ...identity, mfaMethods: [] }, tenant, reply);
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
    assert.deepEqual(resolvedIdentity, { issuer: identity.issuer, subject: identity.subject });
    const cookies = first.headers['set-cookie'] as string[];
    const sessionCookie = cookies.find((cookie) => cookie.startsWith('law_session='))!.split(';')[0]!;
    const sessionResponse = await app.inject({ url: '/auth/session', headers: { cookie: sessionCookie } });
    assert.equal(sessionResponse.statusCode, 200);
    assert.deepEqual(sessionResponse.json().tenant, tenant);
    const replay = await app.inject({ method: 'POST', url: '/auth/exchange', payload: body });
    assert.equal(replay.statusCode, 401);
    assert.deepEqual(replay.json(), { error: 'invalid_identity_token' });
  });

  it('stores the Cloud name in the resolved unit and returns it with the session', async () => {
    claimedName = 'Pessoa Sintética';
    const exchange = await app.inject({
      method: 'POST', url: '/auth/exchange', payload: { idToken: 'synthetic-signed-id-token', nonce: 'n'.repeat(32) },
    });
    assert.equal(exchange.statusCode, 204);
    assert.deepEqual(savedNames, [{ subject: identity.subject, tenant, displayName: 'Pessoa Sintética' }]);
    const cookie = (exchange.headers['set-cookie'] as string[]).find((value) => value.startsWith('law_session='))!.split(';')[0]!;
    const session = await app.inject({ url: '/auth/session', headers: { cookie } });
    assert.equal(session.json().displayName, 'Pessoa Sintética');
    assert.equal(session.json().unitName, 'Unidade sintética');
  });

  it('signs in without a Cloud name and keeps any stored name untouched', async () => {
    const exchange = await app.inject({
      method: 'POST', url: '/auth/exchange', payload: { idToken: 'synthetic-signed-id-token', nonce: 'n'.repeat(32) },
    });
    assert.equal(exchange.statusCode, 204);
    assert.deepEqual(savedNames, []);
  });

  it('fails closed when there is no unique server-assigned unit and ignores tenant request data', async () => {
    tenantContext = null;
    const denied = await app.inject({
      method: 'POST', url: '/auth/exchange',
      payload: { idToken: 'synthetic-signed-id-token', nonce: 'n'.repeat(32), tenant },
    });
    assert.equal(denied.statusCode, 403);
    assert.deepEqual(denied.json(), { error: 'unit_context_unavailable' });

    const noAssignment = await app.inject({
      method: 'POST', url: '/auth/exchange',
      payload: { idToken: 'synthetic-signed-id-token', nonce: 'n'.repeat(32) },
      headers: { 'x-law-unit': 'synthetic-unit-attacker' },
    });
    assert.equal(noAssignment.statusCode, 403);
    assert.deepEqual(noAssignment.json(), { error: 'unit_context_unavailable' });
    assert.deepEqual(noAssignment.headers['set-cookie'], undefined);

    tenantContext = tenant;
    const assigned = await app.inject({
      method: 'POST', url: '/auth/exchange',
      payload: { idToken: 'synthetic-signed-id-token', nonce: 'n'.repeat(32) },
    });
    assert.equal(assigned.statusCode, 204);
  });
});
