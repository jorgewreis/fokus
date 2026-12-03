export type MfaMethod = 'totp' | 'webauthn' | 'recovery-code';

/** Identity claims returned only by a trusted Fokus Cloud verifier. */
export interface VerifiedCloudIdentity {
  issuer: string;
  subject: string;
  emailVerified: true;
  authenticatedAt: number;
  mfaVerifiedAt: number;
  mfaMethods: readonly MfaMethod[];
}

/** Law-specific server session. It deliberately contains no organization grants. */
export interface LawSession {
  issuer: string;
  subject: string;
  issuedAt: number;
  authenticatedAt: number;
  mfaVerifiedAt: number;
  mfaMethods: readonly MfaMethod[];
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
export declare function isVerifiedCloudIdentity(identity: unknown, now?: number): identity is VerifiedCloudIdentity;
export declare function isLawSession(session: unknown, now?: number): session is LawSession;
