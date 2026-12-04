import assert from 'node:assert/strict';
import { createHmac, randomBytes } from 'node:crypto';
import { afterEach, beforeEach, describe, it } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';
import type { TenantContext } from '@fokus/auth';
import { InMemoryLawSessionStore, registerLawAuthentication } from '../src/auth.js';
import { InMemoryLegacyBridgeStore } from '../src/legacy-bridge-store.js';
import { base32Decode, base32Encode, createSecretBox, totpCode, totpStep } from '../src/totp.js';
import {
  LEGACY_BRIDGE_AUDIENCE,
  readLegacyBridgeConfig,
  registerLegacyBridge,
  verifyLegacyAssertion,
  type LegacyBridgeConfig,
} from '../src/legacy-bridge.js';

const config: LegacyBridgeConfig = {
  issuer: 'urn:ios1vcrime:legado',
  secret: 'synthetic-bridge-secret-with-at-least-32-bytes',
  legacyOrigin: 'https://dev.vara.synthetic.test',
  totpUrl: 'https://fokus-dev.vara.synthetic.test/auth/totp',
  totpEncryptionKey: randomBytes(32).toString('base64'),
  totpIssuerLabel: 'Fokus Vara DEV',
};
const webOrigin = 'https://fokus-dev.vara.synthetic.test';
const tenant: TenantContext = { organizationId: 'synthetic-org', unitId: 'synthetic-unit' };
const cpf = '52998224725';

const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
function sign(claims: Record<string, unknown>, secret = config.secret, header: Record<string, unknown> = { alg: 'HS256', typ: 'JWT' }) {
  const body = `${b64(header)}.${b64(claims)}`;
  return `${body}.${createHmac('sha256', secret).update(body).digest('base64url')}`;
}
function claims(overrides: Record<string, unknown> = {}) {
  const now = Math.floor(Date.now() / 1000);
  return {
    iss: config.issuer, aud: LEGACY_BRIDGE_AUDIENCE, sub: '42', cpf, name: 'Servidora Sintética',
    iat: now, exp: now + 60, jti: randomBytes(16).toString('base64url'), ...overrides,
  };
}

describe('verifyLegacyAssertion', () => {
  it('accepts a valid assertion', () => {
    const result = verifyLegacyAssertion(sign(claims()), config);
    assert.equal(result?.subject, '42');
    assert.equal(result?.displayName, 'Servidora Sintética');
  });

  it('rejects tampering, wrong keys, algorithms, audiences, issuers and lifetimes', () => {
    const valid = sign(claims());
    const [h, p] = valid.split('.');
    assert.equal(verifyLegacyAssertion(`${h}.${p}.${'A'.repeat(43)}`, config), null);
    assert.equal(verifyLegacyAssertion(sign(claims(), 'another-secret-that-is-at-least-32-bytes!!'), config), null);
    assert.equal(verifyLegacyAssertion(sign(claims(), config.secret, { alg: 'none' }), config), null);
    assert.equal(verifyLegacyAssertion(sign(claims({ aud: 'other' })), config), null);
    assert.equal(verifyLegacyAssertion(sign(claims({ iss: 'urn:other' })), config), null);
    const now = Math.floor(Date.now() / 1000);
    assert.equal(verifyLegacyAssertion(sign(claims({ iat: now - 120, exp: now - 1 })), config), null);
    assert.equal(verifyLegacyAssertion(sign(claims({ exp: now + 600 })), config), null);
    assert.equal(verifyLegacyAssertion(sign(claims({ cpf: '11111111111' })), config), null);
    assert.equal(verifyLegacyAssertion(sign(claims({ jti: 'short' })), config), null);
    assert.equal(verifyLegacyAssertion('not-a-token', config), null);
  });
});

describe('TOTP primitives', () => {
  it('matches the RFC 6238 SHA-1 reference vector', () => {
    const secret = base32Encode(Buffer.from('12345678901234567890'));
    // T = 59 s -> step 1 -> 94287082 (8 dígitos); os 6 finais são 287082.
    assert.equal(totpCode(secret, 1), '287082');
    assert.deepEqual(base32Decode(secret), Buffer.from('12345678901234567890'));
  });

  it('seals secrets with authenticated encryption', () => {
    const box = createSecretBox(config.totpEncryptionKey);
    const sealed = box.seal('JBSWY3DPEHPK3PXP');
    assert.notEqual(sealed.includes('JBSWY3DPEHPK3PXP'), true);
    assert.equal(box.open(sealed), 'JBSWY3DPEHPK3PXP');
    assert.throws(() => box.open(sealed.slice(0, -2) + 'AA'));
  });
});

describe('readLegacyBridgeConfig', () => {
  const env = {
    LAW_LEGACY_BRIDGE_ENABLED: 'true',
    LAW_LEGACY_BRIDGE_ISSUER: config.issuer,
    LAW_LEGACY_BRIDGE_SECRET: config.secret,
    LAW_LEGACY_BRIDGE_ORIGIN: config.legacyOrigin,
    LAW_LEGACY_BRIDGE_TOTP_URL: config.totpUrl,
    LAW_TOTP_ENCRYPTION_KEY: config.totpEncryptionKey,
    LAW_TOTP_ISSUER_LABEL: config.totpIssuerLabel,
  };

  it('stays off unless explicitly enabled', () => {
    assert.equal(readLegacyBridgeConfig({}), null);
    assert.equal(readLegacyBridgeConfig({ ...env, LAW_LEGACY_BRIDGE_ENABLED: '1' }), null);
  });

  it('validates secrets, keys and origins', () => {
    assert.deepEqual(readLegacyBridgeConfig(env), config);
    assert.throws(() => readLegacyBridgeConfig({ ...env, LAW_LEGACY_BRIDGE_SECRET: 'short' }), /32 bytes/);
    assert.throws(() => readLegacyBridgeConfig({ ...env, LAW_TOTP_ENCRYPTION_KEY: 'c2hvcnQ=' }), /32 bytes/);
    assert.throws(() => readLegacyBridgeConfig({ ...env, LAW_LEGACY_BRIDGE_ORIGIN: 'https://x.test/path' }), /origem/);
  });
});

describe('legacy bridge with TOTP', () => {
  let app: FastifyInstance;
  let store: InMemoryLawSessionStore;
  let bridgeStore: InMemoryLegacyBridgeStore;
  let tenantContext: TenantContext | null;

  beforeEach(async () => {
    store = new InMemoryLawSessionStore();
    bridgeStore = new InMemoryLegacyBridgeStore();
    tenantContext = tenant;
    app = Fastify();
    const resolver = { resolve: async (_issuer: string, _subject: string, claimed: string) => (claimed === cpf ? tenantContext : null) };
    const profileStore = {
      saveDisplayName: async () => {},
      read: async () => ({ displayName: null, unitName: null, userIdentifier: 'CPF •••• 4725' }),
    };
    const cpfIdentitySecret = 'test-secret-that-is-at-least-thirty-two-bytes';
    registerLawAuthentication(app, {
      store, csrfSecret: randomBytes(32).toString('base64url'), allowedOrigin: webOrigin,
      secureCookies: false, cpfIdentitySecret, tenantContextResolver: resolver, profileStore,
    });
    registerLegacyBridge(app, {
      config, store, bridgeStore, secretBox: createSecretBox(config.totpEncryptionKey),
      tenantContextResolver: resolver, profileStore, cpfIdentitySecret, webOrigin, secureCookies: false,
    });
    app.get('/private', async (request) => ({ subject: request.lawSession!.subject, mfaMethods: request.lawSession!.mfaMethods }));
    await app.ready();
  });
  afterEach(async () => app.close());

  const bridge = (assertion: string, origin = config.legacyOrigin) => app.inject({
    method: 'POST', url: '/auth/legacy-bridge',
    headers: { 'content-type': 'application/x-www-form-urlencoded', origin },
    payload: new URLSearchParams({ assertion }).toString(),
  });
  const cookieFrom = (setCookie: string | string[] | undefined, name: string) =>
    [setCookie].flat().find((value) => value?.startsWith(`${name}=`) && !value.includes('Max-Age=0'))?.split(';')[0];
  const submit = (pendingCookie: string, code: string, origin = webOrigin) => app.inject({
    method: 'POST', url: '/auth/legacy-bridge/totp', headers: { cookie: pendingCookie, origin }, payload: { code },
  });

  async function startPending() {
    const response = await bridge(sign(claims()));
    assert.equal(response.statusCode, 303);
    assert.equal(response.headers.location, config.totpUrl);
    assert.equal(cookieFrom(response.headers['set-cookie'], 'law_session'), undefined, 'no session before TOTP');
    return cookieFrom(response.headers['set-cookie'], 'law_bridge_pending')!;
  }

  it('enrolls on first access and only then issues an MFA session', async () => {
    const pending = await startPending();
    const enrollment = await app.inject({ method: 'GET', url: '/auth/legacy-bridge/totp', headers: { cookie: pending } });
    const body = enrollment.json();
    assert.equal(body.enrollmentRequired, true);
    assert.match(body.otpauthUri, /^otpauth:\/\/totp\//);
    assert.match(body.qrSvg, /<svg/);
    // O segredo não muda entre recarregamentos da tela.
    const again = (await app.inject({ method: 'GET', url: '/auth/legacy-bridge/totp', headers: { cookie: pending } })).json();
    assert.equal(again.secret, body.secret);

    assert.equal((await submit(pending, '000000')).statusCode, 401);
    const ok = await submit(pending, totpCode(body.secret, totpStep()));
    assert.equal(ok.statusCode, 204);
    const session = cookieFrom(ok.headers['set-cookie'], 'law_session')!;
    const me = await app.inject({ method: 'GET', url: '/private', headers: { cookie: session } });
    assert.deepEqual(me.json(), { subject: '42', mfaMethods: ['totp'] });
    // A etapa pendente foi consumida.
    assert.equal((await submit(pending, totpCode(body.secret, totpStep()))).statusCode, 401);
  });

  it('asks only for the code once enrolled and refuses a reused code', async () => {
    const first = await startPending();
    const { secret } = (await app.inject({ method: 'GET', url: '/auth/legacy-bridge/totp', headers: { cookie: first } })).json();
    const code = totpCode(secret, totpStep());
    assert.equal((await submit(first, code)).statusCode, 204);

    const second = await startPending();
    const status = (await app.inject({ method: 'GET', url: '/auth/legacy-bridge/totp', headers: { cookie: second } })).json();
    assert.equal(status.enrollmentRequired, false);
    assert.equal(status.secret, undefined);
    assert.equal((await submit(second, code)).statusCode, 401, 'same step cannot be reused');
  });

  it('limits attempts, checks origins and rejects replays or unknown users', async () => {
    const pending = await startPending();
    await app.inject({ method: 'GET', url: '/auth/legacy-bridge/totp', headers: { cookie: pending } });
    assert.equal((await submit(pending, '000000', 'https://evil.test')).statusCode, 403);
    for (let attempt = 0; attempt < 5; attempt += 1) assert.equal((await submit(pending, '000000')).statusCode, 401);
    assert.equal((await submit(pending, '000000')).statusCode, 429);

    const assertion = sign(claims());
    assert.equal((await bridge(assertion)).statusCode, 303);
    assert.equal((await bridge(assertion)).statusCode, 401);
    assert.equal((await bridge(sign(claims()), 'https://evil.test')).statusCode, 403);
    tenantContext = null;
    assert.equal((await bridge(sign(claims()))).statusCode, 403);
  });
});

describe('cookies for the cross-site iframe', () => {
  it('uses partitioned SameSite=None cookies only over HTTPS', async () => {
    const { sameSiteAttributes } = await import('../src/auth.js');
    assert.equal(sameSiteAttributes('cross-site-embed', true), 'SameSite=None; Secure; Partitioned');
    assert.throws(() => sameSiteAttributes('cross-site-embed', false), /HTTPS/);
    assert.equal(sameSiteAttributes('strict', true), 'SameSite=Strict; Secure');
  });

  it('issues the pending and session cookies partitioned', async () => {
    const app = Fastify();
    const store = new InMemoryLawSessionStore();
    const bridgeStore = new InMemoryLegacyBridgeStore();
    const resolver = { resolve: async () => tenant };
    const profileStore = { saveDisplayName: async () => {}, read: async () => ({ displayName: null, unitName: null, userIdentifier: 'x' }) };
    const cpfIdentitySecret = 'test-secret-that-is-at-least-thirty-two-bytes';
    registerLawAuthentication(app, {
      store, csrfSecret: randomBytes(32).toString('base64url'), allowedOrigin: webOrigin, secureCookies: true,
      cookieSite: 'cross-site-embed', cpfIdentitySecret, tenantContextResolver: resolver, profileStore,
    });
    const secretBox = createSecretBox(config.totpEncryptionKey);
    registerLegacyBridge(app, {
      config, store, bridgeStore, secretBox, tenantContextResolver: resolver, profileStore, cpfIdentitySecret,
      webOrigin, secureCookies: true, cookieSite: 'cross-site-embed',
    });
    await app.ready();
    const started = await app.inject({
      method: 'POST', url: '/auth/legacy-bridge',
      headers: { 'content-type': 'application/x-www-form-urlencoded', origin: config.legacyOrigin },
      payload: new URLSearchParams({ assertion: sign(claims()) }).toString(),
    });
    const pendingHeader = [started.headers['set-cookie']].flat().find((v) => v?.startsWith('__Host-law_bridge_pending='))!;
    assert.match(pendingHeader, /SameSite=None; Secure; Partitioned; HttpOnly/);
    const pending = pendingHeader.split(';')[0]!;
    const { secret } = (await app.inject({ method: 'GET', url: '/auth/legacy-bridge/totp', headers: { cookie: pending } })).json();
    const done = await app.inject({
      method: 'POST', url: '/auth/legacy-bridge/totp', headers: { cookie: pending, origin: webOrigin },
      payload: { code: totpCode(secret, totpStep()) },
    });
    assert.equal(done.statusCode, 204);
    const cookies = [done.headers['set-cookie']].flat().map(String);
    assert.ok(cookies.some((v) => v.startsWith('__Host-law_session=') && v.includes('Partitioned')));
    assert.ok(cookies.some((v) => v.startsWith('__Host-law_csrf=') && v.includes('Partitioned')));
    await app.close();
  });
});
