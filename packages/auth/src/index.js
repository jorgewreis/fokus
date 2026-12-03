export const MFA_METHODS = Object.freeze(['totp', 'webauthn', 'recovery-code']);

export const isVerifiedCloudIdentity = (identity, now = Date.now()) => {
  if (!identity || typeof identity !== 'object') return false;
  if (typeof identity.issuer !== 'string' || identity.issuer.length === 0) return false;
  if (typeof identity.subject !== 'string' || identity.subject.length === 0) return false;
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

export const isLawSession = (session, now = Date.now()) => {
  if (!session || typeof session !== 'object') return false;
  if (typeof session.issuer !== 'string' || session.issuer.length === 0) return false;
  if (typeof session.subject !== 'string' || session.subject.length === 0) return false;
  if (!Number.isSafeInteger(session.issuedAt) || session.issuedAt > now) return false;
  if (!Number.isSafeInteger(session.authenticatedAt) || session.authenticatedAt > now) return false;
  if (!Number.isSafeInteger(session.mfaVerifiedAt) || session.mfaVerifiedAt > now) return false;
  if (session.mfaVerifiedAt < session.authenticatedAt) return false;
  if (!isTenantContext(session.tenant)) return false;
  return Array.isArray(session.mfaMethods)
    && session.mfaMethods.length > 0
    && session.mfaMethods.every((method) => MFA_METHODS.includes(method));
};
