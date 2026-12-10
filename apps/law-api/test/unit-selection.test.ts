import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { afterEach, beforeEach, describe, it } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';
import { InMemoryLawSessionStore, registerLawAuthentication } from '../src/auth.js';
import type { LawUnitOption } from '../src/tenancy.js';

const identity = {
  issuer: 'https://fokuscloud.com.br',
  subject: 'synthetic-user-002',
  cpf: '52998224725',
  emailVerified: true as const,
  authenticatedAt: Date.now() - 1_000,
  mfaVerifiedAt: Date.now() - 500,
  mfaMethods: ['totp'] as const,
};
const unitA: LawUnitOption = { organizationId: 'org-a', unitId: 'unit-a', unitName: '1ª Vara Crime', organizationName: 'Tribunal Sintético', roleCode: 'server' };
const unitB: LawUnitOption = { organizationId: 'org-a', unitId: 'unit-b', unitName: '2ª Vara Crime', organizationName: 'Tribunal Sintético', roleCode: 'lead' };
const body = { idToken: 'synthetic-signed-id-token', nonce: 'n'.repeat(32) };

describe('Unidade escolhida no Fokus Cloud', () => {
  let app: FastifyInstance;
  let units: LawUnitOption[];
  let tokenCounter: number;
  let issuedTenants: string[];
  let selectedUnit: { organizationId: string; unitId: string } | undefined;

  beforeEach(async () => {
    units = [unitA, unitB];
    tokenCounter = 0;
    issuedTenants = [];
    selectedUnit = undefined;
    app = Fastify();
    registerLawAuthentication(app, {
      store: new InMemoryLawSessionStore(),
      csrfSecret: randomBytes(32).toString('base64url'),
      allowedOrigin: null,
      secureCookies: false,
      cpfIdentitySecret: 'test-secret-that-is-at-least-thirty-two-bytes',
      tenantContextResolver: {
        resolve: async () => null,
        listUnits: async (_issuer, _subject, cpf) => { assert.equal(cpf, identity.cpf); return units; },
      },
      profileStore: {
        saveDisplayName: async (_issuer, _subject, scope) => { issuedTenants.push(`${scope.organizationId}/${scope.unitId}`); },
        read: async () => ({ displayName: null, unitName: null, userIdentifier: 'CPF •••• 4725' }),
      },
      oidcVerifier: {
        verify: async () => ({ ...identity, displayName: 'Pessoa Sintética', ...(selectedUnit ? { selectedUnit } : {}),
          tokenId: `synthetic-token-id-${++tokenCounter}-padding`, tokenExpiresAt: Date.now() + 30_000 }),
      },
    });
    app.get('/whoami', async (request) => request.lawSession!.tenant);
    await app.ready();
  });

  afterEach(async () => app.close());

  const sessionCookie = (response: { headers: Record<string, unknown> }) =>
    (response.headers['set-cookie'] as string[]).find((value) => value.startsWith('law_session='))!.split(';')[0]!;

  it('abre a sessão direto quando há uma só unidade e o Cloud não mandou escolha', async () => {
    units = [unitA];
    const response = await app.inject({ method: 'POST', url: '/auth/exchange', payload: body });
    assert.equal(response.statusCode, 204);
    assert.deepEqual(await tenantOf(response), { organizationId: 'org-a', unitId: 'unit-a' });
  });

  const tenantOf = async (response: { headers: Record<string, unknown> }) =>
    (await app.inject({ url: '/whoami', headers: { cookie: sessionCookie(response) } })).json();

  it('abre a sessão na unidade escolhida no Cloud quando ela está entre as lotações', async () => {
    selectedUnit = { organizationId: 'org-a', unitId: 'unit-b' };
    const response = await app.inject({ method: 'POST', url: '/auth/exchange', payload: body });
    assert.equal(response.statusCode, 204);
    assert.deepEqual(await tenantOf(response), { organizationId: 'org-a', unitId: 'unit-b' });
    assert.deepEqual(issuedTenants, ['org-a/unit-b']);
  });

  it('recusa a unidade escolhida que não está entre as lotações ativas, mesmo com uma só', async () => {
    units = [unitA];
    selectedUnit = { organizationId: 'org-a', unitId: 'unit-b' };
    const response = await app.inject({ method: 'POST', url: '/auth/exchange', payload: body });
    assert.equal(response.statusCode, 403);
    assert.deepEqual(response.json(), { error: 'unit_context_unavailable' });
    assert.equal(response.headers['set-cookie'], undefined);
  });

  it('recusa quem tem mais de uma unidade sem a escolha do Cloud', async () => {
    const response = await app.inject({ method: 'POST', url: '/auth/exchange', payload: body });
    assert.equal(response.statusCode, 403);
    assert.deepEqual(response.json(), { error: 'unit_selection_required' });
    assert.equal(response.headers['set-cookie'], undefined);
  });

  it('recusa quem não tem lotação ativa', async () => {
    units = [];
    const response = await app.inject({ method: 'POST', url: '/auth/exchange', payload: body });
    assert.equal(response.statusCode, 403);
    assert.deepEqual(response.json(), { error: 'unit_context_unavailable' });
  });
});
