import type { Pool, ResultSetHeader, RowDataPacket } from 'mysql2/promise';

export type LegacyBridgePending = {
  issuer: string;
  subject: string;
  cpfHash: string;
  organizationId: string;
  unitId: string;
  authenticatedAt: number;
  expiresAt: number;
  attempts: number;
  enrollmentSecret: string | null;
};

export type TotpFactor = { secretCiphertext: string; lastUsedStep: number };

export const MAX_TOTP_ATTEMPTS = 5;

/** Persistência da etapa intermediária (identidade do legado aguardando TOTP) e dos fatores TOTP. */
export interface LegacyBridgeStore {
  createPending(idHash: string, pending: Omit<LegacyBridgePending, 'attempts' | 'enrollmentSecret'>): Promise<void>;
  getPending(idHash: string, now?: number): Promise<LegacyBridgePending | null>;
  /** Consome uma tentativa; false quando o limite já foi atingido. */
  registerAttempt(idHash: string): Promise<boolean>;
  setEnrollmentSecret(idHash: string, secretCiphertext: string): Promise<void>;
  deletePending(idHash: string): Promise<void>;
  getFactor(issuer: string, subject: string): Promise<TotpFactor | null>;
  /** Grava o fator confirmado; false se outro cadastro chegou antes. */
  createFactor(issuer: string, subject: string, secretCiphertext: string, usedStep: number): Promise<boolean>;
  /** Marca o passo como usado só se for posterior ao último (bloqueia reuso do código). */
  useStep(issuer: string, subject: string, step: number): Promise<boolean>;
}

export class InMemoryLegacyBridgeStore implements LegacyBridgeStore {
  readonly pending = new Map<string, LegacyBridgePending>();
  readonly factors = new Map<string, TotpFactor>();
  private key = (issuer: string, subject: string) => `${issuer}\u0000${subject}`;

  async createPending(idHash: string, pending: Omit<LegacyBridgePending, 'attempts' | 'enrollmentSecret'>) {
    this.pending.set(idHash, { ...pending, attempts: 0, enrollmentSecret: null });
  }
  async getPending(idHash: string, now = Date.now()) {
    const record = this.pending.get(idHash);
    return record && record.expiresAt > now ? { ...record } : null;
  }
  async registerAttempt(idHash: string) {
    const record = this.pending.get(idHash);
    if (!record || record.attempts >= MAX_TOTP_ATTEMPTS) return false;
    record.attempts += 1;
    return true;
  }
  async setEnrollmentSecret(idHash: string, secretCiphertext: string) {
    const record = this.pending.get(idHash);
    if (record) record.enrollmentSecret = secretCiphertext;
  }
  async deletePending(idHash: string) { this.pending.delete(idHash); }
  async getFactor(issuer: string, subject: string) { return this.factors.get(this.key(issuer, subject)) ?? null; }
  async createFactor(issuer: string, subject: string, secretCiphertext: string, usedStep: number) {
    const key = this.key(issuer, subject);
    if (this.factors.has(key)) return false;
    this.factors.set(key, { secretCiphertext, lastUsedStep: usedStep });
    return true;
  }
  async useStep(issuer: string, subject: string, step: number) {
    const factor = this.factors.get(this.key(issuer, subject));
    if (!factor || step <= factor.lastUsedStep) return false;
    factor.lastUsedStep = step;
    return true;
  }
}

type PendingRow = RowDataPacket & {
  issuer: string; subject: string; cpfHash: string; organizationId: string; unitId: string;
  authenticatedAt: number | string; expiresAt: number | string; attempts: number; enrollmentSecret: string | null;
};

export class MysqlLegacyBridgeStore implements LegacyBridgeStore {
  constructor(private readonly pool: Pool) {}

  async createPending(idHash: string, pending: Omit<LegacyBridgePending, 'attempts' | 'enrollmentSecret'>) {
    await this.pool.execute('DELETE FROM law_legacy_bridge_pending WHERE expires_at_ms <= ?', [Date.now()]);
    await this.pool.execute(`INSERT INTO law_legacy_bridge_pending
      (pending_hash, issuer, subject, cpf_hash, organization_id, unit_id, authenticated_at_ms, expires_at_ms)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, [idHash, pending.issuer, pending.subject, pending.cpfHash,
      pending.organizationId, pending.unitId, pending.authenticatedAt, pending.expiresAt]);
  }

  async getPending(idHash: string, now = Date.now()) {
    const [rows] = await this.pool.execute<PendingRow[]>(`SELECT issuer, subject, cpf_hash AS cpfHash,
      organization_id AS organizationId, unit_id AS unitId, authenticated_at_ms AS authenticatedAt,
      expires_at_ms AS expiresAt, attempts, enrollment_secret_ciphertext AS enrollmentSecret
      FROM law_legacy_bridge_pending WHERE pending_hash = ? AND expires_at_ms > ? LIMIT 1`, [idHash, now]);
    const row = rows[0];
    if (!row) return null;
    return {
      issuer: row.issuer, subject: row.subject, cpfHash: row.cpfHash, organizationId: row.organizationId,
      unitId: row.unitId, authenticatedAt: Number(row.authenticatedAt), expiresAt: Number(row.expiresAt),
      attempts: Number(row.attempts), enrollmentSecret: row.enrollmentSecret,
    };
  }

  async registerAttempt(idHash: string) {
    const [result] = await this.pool.execute<ResultSetHeader>(
      'UPDATE law_legacy_bridge_pending SET attempts = attempts + 1 WHERE pending_hash = ? AND attempts < ?',
      [idHash, MAX_TOTP_ATTEMPTS]);
    return result.affectedRows === 1;
  }

  async setEnrollmentSecret(idHash: string, secretCiphertext: string) {
    await this.pool.execute(`UPDATE law_legacy_bridge_pending SET enrollment_secret_ciphertext = ?
      WHERE pending_hash = ? AND enrollment_secret_ciphertext IS NULL`, [secretCiphertext, idHash]);
  }

  async deletePending(idHash: string) {
    await this.pool.execute('DELETE FROM law_legacy_bridge_pending WHERE pending_hash = ?', [idHash]);
  }

  async getFactor(issuer: string, subject: string) {
    const [rows] = await this.pool.execute<Array<RowDataPacket & { secretCiphertext: string; lastUsedStep: number | string }>>(
      `SELECT secret_ciphertext AS secretCiphertext, last_used_step AS lastUsedStep
       FROM law_user_totp_factors WHERE issuer = ? AND subject = ? LIMIT 1`, [issuer, subject]);
    const row = rows[0];
    return row ? { secretCiphertext: row.secretCiphertext, lastUsedStep: Number(row.lastUsedStep) } : null;
  }

  async createFactor(issuer: string, subject: string, secretCiphertext: string, usedStep: number) {
    try {
      await this.pool.execute(`INSERT INTO law_user_totp_factors (issuer, subject, secret_ciphertext, last_used_step)
        VALUES (?, ?, ?, ?)`, [issuer, subject, secretCiphertext, usedStep]);
      return true;
    } catch (error) {
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'ER_DUP_ENTRY') return false;
      throw error;
    }
  }

  async useStep(issuer: string, subject: string, step: number) {
    const [result] = await this.pool.execute<ResultSetHeader>(`UPDATE law_user_totp_factors SET last_used_step = ?
      WHERE issuer = ? AND subject = ? AND last_used_step < ?`, [step, issuer, subject, step]);
    return result.affectedRows === 1;
  }
}
