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

describe('Escolha de unidade depois do login', () => {
  let app: FastifyInstance;
  let units: LawUnitOption[];
  let tokenCounter: number;
  let issuedTenants: string[];

  beforeEach(async () => {
    units = [unitA, unitB];
    tokenCounter = 0;
    issuedTenants = [];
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
        verify: async () => ({ ...identity, displayName: 'Pessoa Sintética',
          tokenId: `synthetic-token-id-${++tokenCounter}-padding`, tokenExpiresAt: Date.now() + 30_000 }),
      },
    });
    app.get('/whoami', async (request) => request.lawSession!.tenant);
    await app.ready();
  });

  afterEach(async () => app.close());

  const sessionCookie = (response: { headers: Record<string, unknown> }) =>
    (response.headers['set-cookie'] as string[]).find((value) => value.startsWith('law_session='))!.split(';')[0]!;

  it('abre a sessão direto quando há uma só unidade', async () => {
    units = [unitA];
    const response = await app.inject({ method: 'POST', url: '/auth/exchange', payload: body });
    assert.equal(response.statusCode, 204);
    const whoami = await app.inject({ url: '/whoami', headers: { cookie: sessionCookie(response) } });
    assert.deepEqual(whoami.json(), { organizationId: 'org-a', unitId: 'unit-a' });
  });

  it('pede a escolha quando há mais de uma unidade, sem abrir sessão nem expor a identidade', async () => {
    const response = await app.inject({ method: 'POST', url: '/auth/exchange', payload: body });
    assert.equal(response.statusCode, 409);
    assert.equal(response.headers['set-cookie'], undefined);
    const payload = response.json();
    assert.equal(payload.error, 'unit_selection_required');
    assert.deepEqual(payload.units.map((unit: LawUnitOption) => unit.unitName), ['1ª Vara Crime', '2ª Vara Crime']);
    assert.doesNotMatch(payload.selectionToken, /52998224725/);
    assert.doesNotMatch(Buffer.from(payload.selectionToken, 'base64url').toString('latin1'), /52998224725|synthetic-user-002/);
  });

  it('abre a sessão na unidade escolhida e aceita o bilhete uma única vez', async () => {
    const { selectionToken } = (await app.inject({ method: 'POST', url: '/auth/exchange', payload: body })).json();
    const chosen = await app.inject({ method: 'POST', url: '/auth/select-unit', payload: { selectionToken, organizationId: 'org-a', unitId: 'unit-b' } });
    assert.equal(chosen.statusCode, 204);
    const whoami = await app.inject({ url: '/whoami', headers: { cookie: sessionCookie(chosen) } });
    assert.deepEqual(whoami.json(), { organizationId: 'org-a', unitId: 'unit-b' });
    assert.deepEqual(issuedTenants, ['org-a/unit-b']);

    const replay = await app.inject({ method: 'POST', url: '/auth/select-unit', payload: { selectionToken, organizationId: 'org-a', unitId: 'unit-b' } });
    assert.equal(replay.statusCode, 401);
    assert.deepEqual(replay.json(), { error: 'unit_selection_expired' });
  });

  it('recusa unidade fora do bilhete, bilhete adulterado e lotação suspensa durante a escolha', async () => {
    const { selectionToken } = (await app.inject({ method: 'POST', url: '/auth/exchange', payload: body })).json();
    const outside = await app.inject({ method: 'POST', url: '/auth/select-unit', payload: { selectionToken, organizationId: 'org-x', unitId: 'unit-x' } });
    assert.equal(outside.statusCode, 403);

    const tampered = `${selectionToken.slice(0, -4)}AAAA`;
    const forged = await app.inject({ method: 'POST', url: '/auth/select-unit', payload: { selectionToken: tampered, organizationId: 'org-a', unitId: 'unit-a' } });
    assert.equal(forged.statusCode, 401);

    units = [unitB];
    const suspended = await app.inject({ method: 'POST', url: '/auth/select-unit', payload: { selectionToken, organizationId: 'org-a', unitId: 'unit-a' } });
    assert.equal(suspended.statusCode, 403);
    assert.equal(suspended.headers['set-cookie'], undefined);
  });

  it('usa a unidade lembrada no dispositivo só se ela ainda for uma lotação ativa', async () => {
    const remembered = await app.inject({ method: 'POST', url: '/auth/exchange', payload: { ...body, preferredUnit: { organizationId: 'org-a', unitId: 'unit-b' } } });
    assert.equal(remembered.statusCode, 204);
    const whoami = await app.inject({ url: '/whoami', headers: { cookie: sessionCookie(remembered) } });
    assert.deepEqual(whoami.json(), { organizationId: 'org-a', unitId: 'unit-b' });

    const stale = await app.inject({ method: 'POST', url: '/auth/exchange', payload: { ...body, preferredUnit: { organizationId: 'org-z', unitId: 'unit-z' } } });
    assert.equal(stale.statusCode, 409);
  });

  it('nega a troca quando não há lotação ativa', async () => {
    units = [];
    const response = await app.inject({ method: 'POST', url: '/auth/exchange', payload: body });
    assert.equal(response.statusCode, 403);
    assert.deepEqual(response.json(), { error: 'unit_context_unavailable' });
  });
});
