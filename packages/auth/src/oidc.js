import { createPublicKey, verify as verifySignature } from 'node:crypto';
import { isTenantContext, isVerifiedCloudIdentity } from './index.js';

const MAX_METADATA_BYTES = 32 * 1024;
const CLOCK_SKEW_SECONDS = 60;
const MAX_ID_TOKEN_LIFETIME_SECONDS = 120;
// O Cloud reaproveita por 30 min o autenticador confirmado na mesma sessão (OidcController::MFA_REUSE_SECONDS, decisão de
// 14/12/2026) e informa em auth_time a hora real da confirmação. Um limite menor aqui recusa um token válido.
const MAX_AUTHENTICATION_AGE_SECONDS = 30 * 60;
const MAX_JWKS_AGE_MS = 5 * 60 * 1000;

const decodePart = (part) => {
  if (!/^[A-Za-z0-9_-]+$/.test(part)) throw new Error('invalid_oidc_token');
  return Buffer.from(part, 'base64url');
};

function parseJsonPart(part) {
  let value;
  try {
    value = JSON.parse(decodePart(part).toString('utf8'));
  } catch {
    throw new Error('invalid_oidc_token');
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('invalid_oidc_token');
  return value;
}

async function fetchJson(url, fetcher) {
  const response = await fetcher(url, {
    method: 'GET',
    redirect: 'error',
    headers: { accept: 'application/json' },
    signal: AbortSignal.timeout(3_000),
  });
  if (!response.ok) throw new Error('oidc_metadata_unavailable');
  const raw = await response.text();
  if (Buffer.byteLength(raw) > MAX_METADATA_BYTES) throw new Error('oidc_metadata_too_large');
  try {
    const value = JSON.parse(raw);
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error();
    return value;
  } catch {
    throw new Error('invalid_oidc_metadata');
  }
}

function validateIssuerUrl(issuer, allowLoopbackHttp) {
  const url = new URL(issuer);
  if (url.username || url.password || url.search || url.hash || (url.pathname !== '' && url.pathname !== '/')) {
    throw new Error('invalid_oidc_issuer');
  }
  const loopback = ['127.0.0.1', 'localhost', '::1'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(allowLoopbackHttp && loopback && url.protocol === 'http:')) {
    throw new Error('invalid_oidc_issuer');
  }
  return url.origin;
}

function validateEndpoint(urlValue, issuerOrigin, allowLoopbackHttp) {
  const url = new URL(urlValue);
  const loopback = ['127.0.0.1', 'localhost', '::1'].includes(url.hostname);
  if (url.username || url.password || url.hash || url.origin !== issuerOrigin
      || (url.protocol !== 'https:' && !(allowLoopbackHttp && loopback && url.protocol === 'http:'))) {
    throw new Error('invalid_oidc_endpoint');
  }
  return url.href;
}

function mfaMethodsFromClaims(payload) {
  if (!Array.isArray(payload.amr) || !payload.amr.includes('pwd')) return [];
  const method = payload.fokus_mfa_method;
  if (method === 'totp' && (payload.amr.includes('otp') || payload.amr.includes('totp'))) return ['totp'];
  if (method === 'webauthn' && payload.amr.includes('webauthn')) return ['webauthn'];
  if (method === 'recovery-code' && payload.amr.includes('mfa')) return ['recovery-code'];
  return [];
}

// The name is presentation data: an unusable value is dropped and never blocks sign-in.
function displayNameFromClaims(payload) {
  if (typeof payload.name !== 'string') return undefined;
  const name = payload.name.replace(/[\p{Cc}\p{Cf}]/gu, ' ').replace(/\s+/gu, ' ').trim();
  return name && [...name].length <= 160 ? name : undefined;
}

// O e-mail só serve aos avisos: um valor inutilizável é descartado e não impede a entrada. O Cloud só emite o token com ele confirmado.
function emailFromClaims(payload) {
  if (typeof payload.email !== 'string') return undefined;
  const email = payload.email.trim().toLowerCase();
  return email.length <= 254 && /^[^\s@<>,;:"()[\]\\]+@[^\s@<>,;:"()[\]\\]+\.[^\s@<>,;:"()[\]\\]+$/u.test(email) ? email : undefined;
}

/** Unidade do Law escolhida no Fokus Cloud. Só seleciona entre as lotações ativas; nunca concede acesso por si. */
function selectedUnitFromClaims(payload) {
  const claim = payload.fokus_law_unit;
  if (!claim || typeof claim !== 'object') return undefined;
  const unit = { organizationId: claim.organization_id, unitId: claim.unit_id };
  return isTenantContext(unit) ? unit : undefined;
}

export function createCloudOidcVerifier({ issuer, audience, fetcher = fetch, allowLoopbackHttp = false, now = () => Date.now() }) {
  if (typeof issuer !== 'string' || typeof audience !== 'string' || !audience) {
    throw new Error('OIDC issuer and audience are required.');
  }
  const issuerOrigin = validateIssuerUrl(issuer, allowLoopbackHttp);
  const metadataUrl = new URL('/.well-known/openid-configuration', issuerOrigin).href;
  let metadataPromise;
  let jwksCache = { keys: [], loadedAt: 0 };

  const getMetadata = async () => {
    metadataPromise ??= fetchJson(metadataUrl, fetcher).catch((error) => {
      metadataPromise = undefined;
      throw error;
    });
    const metadata = await metadataPromise;
    if (metadata.issuer !== issuer) throw new Error('oidc_issuer_mismatch');
    return {
      jwksUri: validateEndpoint(metadata.jwks_uri, issuerOrigin, allowLoopbackHttp),
    };
  };

  const getKeys = async (force = false) => {
    if (!force && jwksCache.loadedAt > now() - MAX_JWKS_AGE_MS) return jwksCache.keys;
    const { jwksUri } = await getMetadata();
    const jwks = await fetchJson(jwksUri, fetcher);
    if (!Array.isArray(jwks.keys) || jwks.keys.length > 32) throw new Error('invalid_oidc_jwks');
    jwksCache = { keys: jwks.keys.filter((key) => key?.kty === 'RSA' && key?.use === 'sig' && key?.alg === 'RS256'), loadedAt: now() };
    return jwksCache.keys;
  };

  return {
    async verify(idToken, expectedNonce) {
      if (typeof idToken !== 'string' || idToken.length > 16_384 || typeof expectedNonce !== 'string' || expectedNonce.length < 16) {
        throw new Error('invalid_oidc_token');
      }
      const parts = idToken.split('.');
      if (parts.length !== 3) throw new Error('invalid_oidc_token');
      const header = parseJsonPart(parts[0]);
      const payload = parseJsonPart(parts[1]);
      if (header.alg !== 'RS256' || typeof header.kid !== 'string' || header.kid.length > 128) {
        throw new Error('unsupported_oidc_signature');
      }

      let keys = await getKeys();
      let jwk = keys.find((key) => key.kid === header.kid);
      if (!jwk) {
        keys = await getKeys(true);
        jwk = keys.find((key) => key.kid === header.kid);
      }
      if (!jwk || typeof jwk.n !== 'string' || typeof jwk.e !== 'string') throw new Error('unknown_oidc_key');

      const publicKey = createPublicKey({ key: jwk, format: 'jwk' });
      const signatureValid = verifySignature(
        'RSA-SHA256',
        Buffer.from(`${parts[0]}.${parts[1]}`),
        publicKey,
        decodePart(parts[2]),
      );
      if (!signatureValid) throw new Error('invalid_oidc_signature');

      const current = Math.floor(now() / 1000);
      if (payload.iss !== issuer || payload.aud !== audience) throw new Error('oidc_claim_mismatch');
      if (typeof payload.sub !== 'string' || payload.sub.length < 1 || payload.sub.length > 255) throw new Error('invalid_oidc_subject');
      if (typeof payload.jti !== 'string' || payload.jti.length < 16 || payload.jti.length > 128) throw new Error('invalid_oidc_jti');
      if (payload.nonce !== expectedNonce) throw new Error('oidc_nonce_mismatch');
      if (payload.email_verified !== true) throw new Error('oidc_email_unverified');
      if (typeof payload.cpf !== 'string' || !/^\d{11}$/.test(payload.cpf)) throw new Error('invalid_oidc_cpf');
      if (payload.acr !== 'urn:fokus:loa:2') throw new Error('oidc_mfa_required');
      if (!Number.isSafeInteger(payload.iat) || payload.iat > current + CLOCK_SKEW_SECONDS) throw new Error('invalid_oidc_time');
      if (!Number.isSafeInteger(payload.exp) || payload.exp <= current - CLOCK_SKEW_SECONDS
          || payload.exp - payload.iat > MAX_ID_TOKEN_LIFETIME_SECONDS) throw new Error('expired_oidc_token');
      if (!Number.isSafeInteger(payload.auth_time) || payload.auth_time > current + CLOCK_SKEW_SECONDS
          || payload.auth_time < payload.iat - MAX_AUTHENTICATION_AGE_SECONDS - CLOCK_SKEW_SECONDS) throw new Error('invalid_oidc_auth_time');

      const mfaMethods = mfaMethodsFromClaims(payload);
      if (mfaMethods.length !== 1) throw new Error('oidc_mfa_required');
      const displayName = displayNameFromClaims(payload);
      const selectedUnit = selectedUnitFromClaims(payload);
      const email = emailFromClaims(payload);
      const identity = {
        issuer,
        subject: payload.sub,
        cpf: payload.cpf,
        ...(displayName ? { displayName } : {}),
        emailVerified: true,
        ...(email ? { email } : {}),
        // The issuer and relying party can have small clock differences. The signed
        // timestamp was already bounded by CLOCK_SKEW_SECONDS above; clamp it to
        // this host's clock so persisted sessions remain valid on subsequent checks.
        authenticatedAt: Math.min(payload.auth_time * 1000, now()),
        mfaVerifiedAt: Math.min(payload.auth_time * 1000, now()),
        mfaMethods,
        // ADR-0003: marca emitida pelo Cloud só para administrador da plataforma vinculado, ativo e com permissão.
        ...(payload.fokus_platform_support === true ? { platformSupport: true } : {}),
        ...(selectedUnit ? { selectedUnit } : {}),
        tokenId: payload.jti,
        tokenExpiresAt: payload.exp * 1000,
      };
      if (!isVerifiedCloudIdentity(identity, now())) throw new Error('invalid_oidc_identity');
      return identity;
    },
  };
}
