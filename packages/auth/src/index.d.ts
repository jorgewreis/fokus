export type MfaMethod = 'totp' | 'webauthn' | 'recovery-code';

/** Identity claims returned only by a trusted Fokus Cloud verifier. */
export interface VerifiedCloudIdentity {
  issuer: string;
  subject: string;
  /** Normalized CPF claim from the dedicated Fokus Cloud user field; not a civil identity verification. */
  cpf: string;
  /** Name registered in Fokus Cloud, for presentation only. Never used for authorization. */
  displayName?: string;
  emailVerified: true;
  authenticatedAt: number;
  mfaVerifiedAt: number;
  mfaMethods: readonly MfaMethod[];
}

/** Server-selected organizational context bound to a Law session. */
export interface TenantContext {
  organizationId: string;
  unitId: string;
}

/** Law-specific server session with its current organizational scope. */
export interface LawSession {
  issuer: string;
  subject: string;
  /** HMAC of the normalized CPF claim; the CPF itself is never stored in a Law session. */
  cpfHash: string;
  issuedAt: number;
  authenticatedAt: number;
  mfaVerifiedAt: number;
  mfaMethods: readonly MfaMethod[];
  tenant: TenantContext;
}

export interface SessionStore {
  get(idHash: string): Promise<LawSession | null>;
  put(idHash: string, session: LawSession): Promise<void>;
  delete(idHash: string): Promise<void>;
  deleteSubject(issuer: string, subject: string): Promise<void>;
  /** Atomically accepts a signed OIDC token ID until its expiration. */
  consumeTokenId(idHash: string, expiresAt: number): Promise<boolean>;
}

export declare const MFA_METHODS: readonly MfaMethod[];
export declare function isValidCpf(cpf: unknown): cpf is string;
export declare function createCpfIdentityHash(cpf: string, secret: string): string;
export declare function isVerifiedCloudIdentity(identity: unknown, now?: number): identity is VerifiedCloudIdentity;
export declare function isTenantContext(value: unknown): value is TenantContext;
export declare function isLawSession(session: unknown, now?: number): session is LawSession;
