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
  /** E-mail da conta, confirmado no Fokus Cloud. Só para os avisos do Law; nunca decide acesso. */
  email?: string;
  authenticatedAt: number;
  mfaVerifiedAt: number;
  mfaMethods: readonly MfaMethod[];
  /** Claim de suporte da plataforma (ADR-0003); só autoriza a sessão de suporte, nunca um perfil de unidade. */
  platformSupport?: true;
  /** Unidade do Law escolhida no Fokus Cloud (claim fokus_law_unit); o Law a confere com as lotações ativas. */
  selectedUnit?: TenantContext;
}

/** Sessão de suporte da plataforma: curta, presa a uma unidade, com motivo (ADR-0003). */
export interface LawSupportContext {
  reason: string;
  /** Número do chamado técnico a que o acesso pertence. */
  ticket?: string;
  expiresAt: number;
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
  /** Presente só em sessão de suporte da plataforma. */
  support?: LawSupportContext;
  /** Fim absoluto da sessão comum (ms desde a época). Ausente só em sessões gravadas antes da expiração existir. */
  expiresAt?: number;
  /** Fim por inatividade: renovado a cada uso, nunca passa de `expiresAt`. */
  idleExpiresAt?: number;
}

export interface SessionStore {
  get(idHash: string): Promise<LawSession | null>;
  put(idHash: string, session: LawSession): Promise<void>;
  delete(idHash: string): Promise<void>;
  deleteSubject(issuer: string, subject: string): Promise<void>;
  /** Atomically accepts a signed OIDC token ID until its expiration. */
  consumeTokenId(idHash: string, expiresAt: number): Promise<boolean>;
  /** Adia o fim por inatividade de uma sessão comum. Lojas sem a operação deixam a sessão expirar pelo prazo gravado. */
  touch?(idHash: string, idleExpiresAt: number): Promise<void>;
  /** Remove sessões e tokens já vencidos em `now`; devolve quantas linhas saíram. */
  deleteExpired?(now: number): Promise<number>;
}

export declare const MFA_METHODS: readonly MfaMethod[];
export declare function isValidCpf(cpf: unknown): cpf is string;
export declare function createCpfIdentityHash(cpf: string, secret: string): string;
export declare function isVerifiedCloudIdentity(identity: unknown, now?: number): identity is VerifiedCloudIdentity;
export declare function isTenantContext(value: unknown): value is TenantContext;
export declare function isLawSession(session: unknown, now?: number): session is LawSession;
