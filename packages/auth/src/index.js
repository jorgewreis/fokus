import { createHmac } from 'node:crypto';

export const MFA_METHODS = Object.freeze(['totp', 'webauthn', 'recovery-code']);

export const isValidCpf = (cpf) => {
  if (typeof cpf !== 'string' || !/^\d{11}$/.test(cpf) || /^(\d)\1{10}$/.test(cpf)) return false;
  for (let length = 9; length <= 10; length += 1) {
    let sum = 0;
    for (let index = 0; index < length; index += 1) sum += Number(cpf[index]) * (length + 1 - index);
    const digit = (sum * 10) % 11 % 10;
    if (digit !== Number(cpf[length])) return false;
  }
  return true;
};

/** Stable, non-reversible user key derived from the signed, normalized CPF claim. */
export const createCpfIdentityHash = (cpf, secret) => {
  if (!isValidCpf(cpf)) throw new Error('A CPF válido é necessário para identificar o usuário.');
  if (typeof secret !== 'string' || Buffer.byteLength(secret) < 32) {
    throw new Error('LAW_CPF_IDENTITY_SECRET deve conter ao menos 32 bytes.');
  }
  return createHmac('sha256', secret).update(`fokus-law:cpf:v1:${cpf}`, 'utf8').digest('hex');
};

export const isVerifiedCloudIdentity = (identity, now = Date.now()) => {
  if (!identity || typeof identity !== 'object') return false;
  if (typeof identity.issuer !== 'string' || identity.issuer.length === 0) return false;
  if (typeof identity.subject !== 'string' || identity.subject.length === 0) return false;
  if (!isValidCpf(identity.cpf)) return false;
  if (identity.emailVerified !== true) return false;
  if (!Number.isSafeInteger(identity.authenticatedAt) || identity.authenticatedAt > now) return false;
  if (!Number.isSafeInteger(identity.mfaVerifiedAt) || identity.mfaVerifiedAt > now) return false;
  if (identity.mfaVerifiedAt < identity.authenticatedAt) return false;
  return Array.isArray(identity.mfaMethods)
    && identity.mfaMethods.length > 0
    && identity.mfaMethods.every((method) => MFA_METHODS.includes(method));
};

export const isTenantContext = (value) => {
  if (!value || typeof value !== 'object') return false;
  return ['organizationId', 'unitId'].every((key) =>
    typeof value[key] === 'string' && value[key].length > 0 && value[key].length <= 128 && value[key].trim() === value[key]);
};

export const isSupportContext = (value, now = Date.now()) => Boolean(value) && typeof value === 'object'
  && typeof value.reason === 'string' && value.reason.trim().length >= 10 && value.reason.length <= 500
  && Number.isSafeInteger(value.expiresAt) && value.expiresAt > now;

export const isLawSession = (session, now = Date.now()) => {
  if (!session || typeof session !== 'object') return false;
  if (typeof session.issuer !== 'string' || session.issuer.length === 0) return false;
  if (typeof session.subject !== 'string' || session.subject.length === 0) return false;
  if (typeof session.cpfHash !== 'string' || !/^[a-f0-9]{64}$/.test(session.cpfHash)) return false;
  if (!Number.isSafeInteger(session.issuedAt) || session.issuedAt > now) return false;
  if (!Number.isSafeInteger(session.authenticatedAt) || session.authenticatedAt > now) return false;
  if (!Number.isSafeInteger(session.mfaVerifiedAt) || session.mfaVerifiedAt > now) return false;
  if (session.mfaVerifiedAt < session.authenticatedAt) return false;
  if (!isTenantContext(session.tenant)) return false;
  if (session.support !== undefined && !isSupportContext(session.support, now)) return false;
  if (session.expiresAt !== undefined && (!Number.isSafeInteger(session.expiresAt) || session.expiresAt < session.issuedAt)) return false;
  if (session.idleExpiresAt !== undefined && (!Number.isSafeInteger(session.idleExpiresAt) || session.idleExpiresAt < session.issuedAt)) return false;
  return Array.isArray(session.mfaMethods)
    && session.mfaMethods.length > 0
    && session.mfaMethods.every((method) => MFA_METHODS.includes(method));
};
