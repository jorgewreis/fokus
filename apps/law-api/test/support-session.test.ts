import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { afterEach, beforeEach, describe, it } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';
import { InMemoryLawSessionStore, registerLawAuthentication, SUPPORT_ROUTES } from '../src/auth.js';

const origin = 'http://127.0.0.1:3400';
const base = {
  issuer: 'https://fokuscloud.com.br', subject: 'platform-admin-user', cpf: '52998224725', emailVerified: true as const,
  authenticatedAt: Date.now() - 1_000, mfaVerifiedAt: Date.now() - 500, mfaMethods: ['totp'] as const,
};
const cpfIdentitySecret = 'test-secret-that-is-at-least-thirty-two-bytes';
const body = { idToken: 'synthetic', nonce: 'n'.repeat(32), organizationId: 'org-a', unitId: 'unit-a', reason: 'Ajustar a tabela de transições' };

describe('Sessão de suporte da plataforma (ADR-0003)', () => {
  let app: FastifyInstance;
  let supportClaim: boolean;
  let tokenSeq: number;
  let knownUnits: string[];

  beforeEach(async () => {
    supportClaim = true;
    tokenSeq = 0;
    knownUnits = ['org-a/unit-a'];
    app = Fastify();
    registerLawAuthentication(app, {
      store: new InMemoryLawSessionStore(), csrfSecret: randomBytes(32).toString('base64url'), allowedOrigin: origin,
      secureCookies: false, cpfIdentitySecret,
      tenantContextResolver: { resolve: async () => null },
      profileStore: { saveDisplayName: async () => undefined, read: async () => ({ displayName: null, unitName: null, userIdentifier: 'CPF •••• 4725' }) },
      supportUnitResolver: async (tenant) => knownUnits.includes(`${tenant.organizationId}/${tenant.unitId}`),
      oidcVerifier: {
        verify: async () => ({ ...base, ...(supportClaim ? { platformSupport: true as const } : {}),
          tokenId: `synthetic-token-id-${++tokenSeq}-1234567890`, tokenExpiresAt: Date.now() + 30_000 }),
      },
    });
    app.get('/workspaces', async () => ({ ok: true }));
    app.get('/people', async () => ({ ok: true }));
    await app.ready();
  });

  afterEach(async () => app.close());

  const exchange = (payload: Record<string, unknown> = body) => app.inject({ method: 'POST', url: '/auth/support-exchange', payload });
  const cookieOf = (response: Awaited<ReturnType<typeof exchange>>) =>
    (response.headers['set-cookie'] as string[]).map((cookie) => cookie.split(';')[0]).join('; ');

  it('exige o claim de suporte assinado, nunca um parâmetro do cliente', async () => {
    supportClaim = false;
    const response = await exchange();
    assert.equal(response.statusCode, 403);
    assert.deepEqual(response.json(), { error: 'support_not_authorized' });
  });

  it('exige motivo e unidade existente', async () => {
    assert.equal((await exchange({ ...body, reason: 'curto' })).statusCode, 400);
    assert.equal((await exchange({ ...body, unitId: 'unit-z' })).statusCode, 404);
  });

  it('abre sessão presa à unidade e só alcança as rotas da lista', async () => {
    const response = await exchange();
    assert.equal(response.statusCode, 204);
    const cookie = cookieOf(response);
    assert.equal((await app.inject({ url: '/workspaces', headers: { cookie } })).statusCode, 200);
    const denied = await app.inject({ url: '/people', headers: { cookie } });
    assert.equal(denied.statusCode, 403);
    assert.deepEqual(denied.json(), { error: 'support_scope_exceeded' });
  });

  it('a lista de rotas de suporte é fixa e mínima', () => {
    assert.deepEqual([...SUPPORT_ROUTES].sort(), [
      'GET /auth/csrf', 'GET /auth/session', 'GET /workspaces', 'GET /workspaces/:spaceId/configuration',
      'POST /auth/logout', 'PUT /workspaces/:spaceId/workflows/:workflowId/transitions',
    ]);
  });
});
