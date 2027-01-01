import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { describe, it } from 'vitest';
import { createCloudOidcVerifier } from '@fokus/auth/oidc';

const issuer = 'http://127.0.0.1:8000';
const audience = 'fokus-law-web';
const nonce = 'n'.repeat(32);
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'test-key', alg: 'RS256', use: 'sig' };
const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');

function signedIdToken(overrides: Record<string, unknown> = {}) {
  const now = Math.floor(Date.now() / 1000);
  const head = encode({ alg: 'RS256', typ: 'JWT', kid: 'test-key' });
  const payload = encode({
    iss: issuer, sub: 'synthetic-subject-1', aud: audience, iat: now, exp: now + 60,
    auth_time: now, nonce, jti: 'synthetic-token-id-1234567890', email_verified: true,
    cpf: '52998224725',
    acr: 'urn:fokus:loa:2', amr: ['pwd', 'otp'], fokus_mfa_method: 'totp', ...overrides,
  });
  const input = `${head}.${payload}`;
  return `${input}.${sign('RSA-SHA256', Buffer.from(input), privateKey).toString('base64url')}`;
}

function createVerifier(options: { now?: () => number } = {}) {
  return createCloudOidcVerifier({
    issuer, audience, allowLoopbackHttp: true,
    ...options,
    fetcher: async (url) => new Response(JSON.stringify(url.endsWith('openid-configuration')
      ? { issuer, jwks_uri: `${issuer}/oauth/jwks` }
      : { keys: [jwk] }), { status: 200, headers: { 'content-type': 'application/json' } }),
  });
}

describe('Fokus Cloud OIDC token verifier', () => {
  it('accepts an RS256 identity with exact issuer, audience, nonce, email, and TOTP claims', async () => {
    const identity = await createVerifier().verify(signedIdToken(), nonce);
    assert.equal(identity.subject, 'synthetic-subject-1');
    assert.equal(identity.cpf, '52998224725');
    assert.deepEqual(identity.mfaMethods, ['totp']);
    assert.equal(identity.emailVerified, true);
  });

  it('exposes a cleaned display name and drops unusable ones without blocking sign-in', async () => {
    const named = await createVerifier().verify(signedIdToken({ name: '  Pessoa\u202e \n Sintética  ' }), nonce);
    assert.equal(named.displayName, 'Pessoa Sintética');
    for (const name of [undefined, 42, '   ', 'a'.repeat(161)]) {
      const identity = await createVerifier().verify(signedIdToken({ name }), nonce);
      assert.equal(identity.displayName, undefined);
    }
  });

  it('exposes the account e-mail for the notices and drops an unusable one without blocking sign-in', async () => {
    assert.equal((await createVerifier().verify(signedIdToken({ email: ' Ana@Example.test ' }), nonce)).email, 'ana@example.test');
    for (const email of [undefined, 42, '', 'sem-arroba', 'a@b', 'a@example.test\r\nBcc: b@example.test', 'a@example.test, b@example.test', `${'a'.repeat(250)}@example.test`]) {
      assert.equal((await createVerifier().verify(signedIdToken({ email }), nonce)).email, undefined);
    }
  });

  it('exposes the Law unit chosen in Fokus Cloud and ignores a malformed one', async () => {
    const chosen = await createVerifier().verify(signedIdToken({ fokus_law_unit: { organization_id: 'org-a', unit_id: 'unit-b' } }), nonce);
    assert.deepEqual(chosen.selectedUnit, { organizationId: 'org-a', unitId: 'unit-b' });
    for (const claim of [undefined, 'org-a|unit-b', { organization_id: 'org-a' }, { organization_id: ' org-a', unit_id: 'unit-b' }]) {
      const identity = await createVerifier().verify(signedIdToken({ fokus_law_unit: claim }), nonce);
      assert.equal(identity.selectedUnit, undefined);
    }
  });

  it('rejects an ID token without verified MFA evidence', async () => {
    await assert.rejects(createVerifier().verify(signedIdToken({ acr: 'urn:fokus:loa:1' }), nonce), /oidc_mfa_required/);
  });

  it('rejects a missing or malformed CPF identity claim', async () => {
    await assert.rejects(createVerifier().verify(signedIdToken({ cpf: undefined }), nonce), /invalid_oidc_cpf/);
    await assert.rejects(createVerifier().verify(signedIdToken({ cpf: '12345678901' }), nonce), /invalid_oidc_identity/);
  });

  it('rejects a nonce mismatch and an invalid signature', async () => {
    await assert.rejects(createVerifier().verify(signedIdToken(), 'x'.repeat(32)), /oidc_nonce_mismatch/);
    const parts = signedIdToken().split('.');
    parts[2] = Buffer.alloc(256, 1).toString('base64url');
    await assert.rejects(createVerifier().verify(parts.join('.'), nonce), /invalid_oidc_signature/);
  });

  it('accepts the authenticator confirmed up to 30 minutes ago, as the Cloud reuses it, and nothing older', async () => {
    const now = Math.floor(Date.now() / 1000);
    const reused = await createVerifier().verify(signedIdToken({ iat: now, auth_time: now - 29 * 60 }), nonce);
    assert.equal(reused.mfaVerifiedAt, (now - 29 * 60) * 1000);
    await assert.rejects(createVerifier().verify(signedIdToken({ iat: now, auth_time: now - 32 * 60 }), nonce), /invalid_oidc_auth_time/);
  });

  it('accepts issuer timestamps within clock skew and normalizes them for session validation', async () => {
    const now = Date.now();
    const futureSeconds = Math.floor(now / 1000) + 2;
    const identity = await createVerifier({ now: () => now }).verify(signedIdToken({
      iat: futureSeconds, auth_time: futureSeconds, exp: futureSeconds + 60,
    }), nonce);

    assert.equal(identity.authenticatedAt, now);
    assert.equal(identity.mfaVerifiedAt, now);
  });
});
