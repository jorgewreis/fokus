import { isLawSession, type LawSession, type SessionStore } from '@fokus/auth';
import type { SessionDescriber, SessionDescription } from './session-devices.js';
import type { Pool, ResultSetHeader, RowDataPacket } from 'mysql2/promise';

type SupportRow = RowDataPacket & {
  issuer: string; subject: string; cpfHash: string; organizationId: string; unitId: string;
  issuedAt: number | string; authenticatedAt: number | string; mfaVerifiedAt: number | string;
  mfaMethods: string | readonly string[]; reason: string; ticketId: string | null; expiresAt: number | string;
};

type SessionRow = RowDataPacket & {
  issuer: string;
  subject: string;
  cpfHash: string;
  organizationId: string;
  unitId: string;
  issuedAt: number | string;
  authenticatedAt: number | string;
  mfaVerifiedAt: number | string;
  mfaMethods: string | readonly string[];
  expiresAt: number | string | null;
  idleExpiresAt: number | string | null;
};

/** MySQL-backed session and OIDC replay store for the isolated Law API. */
export class MysqlLawSessionStore implements SessionStore, SessionDescriber {
  constructor(private readonly pool: Pool) {}

  async get(idHash: string): Promise<LawSession | null> {
    const [rows] = await this.pool.execute<SessionRow[]>(`
      SELECT s.issuer, s.subject, s.cpf_hash AS cpfHash, s.organization_id AS organizationId, s.unit_id AS unitId,
        s.issued_at_ms AS issuedAt, s.authenticated_at_ms AS authenticatedAt,
        s.mfa_verified_at_ms AS mfaVerifiedAt, s.mfa_methods AS mfaMethods,
        s.expires_at_ms AS expiresAt, s.idle_expires_at_ms AS idleExpiresAt
      FROM law_sessions AS s
      INNER JOIN law_user_unit_assignments AS a
        ON a.issuer = s.issuer AND a.subject = s.subject
        AND a.organization_id = s.organization_id AND a.unit_id = s.unit_id AND a.status = 'active'
        AND (a.access_ends_at_ms IS NULL OR a.access_ends_at_ms > ?)
      INNER JOIN law_user_identity_links AS i
        ON i.issuer = s.issuer AND i.subject = s.subject AND i.cpf_hash = s.cpf_hash
      INNER JOIN law_user_unit_roles AS r
        ON r.issuer = s.issuer AND r.subject = s.subject
        AND r.organization_id = s.organization_id AND r.unit_id = s.unit_id AND r.status = 'active'
      LEFT JOIN law_unit_role_profiles AS p
        ON p.organization_id = r.organization_id AND p.unit_id = r.unit_id
        AND p.profile_code = COALESCE(r.profile_code, r.role_code)
      INNER JOIN law_organizations AS o
        ON o.organization_id = s.organization_id AND o.status = 'active'
      INNER JOIN law_units AS u
        ON u.organization_id = s.organization_id AND u.unit_id = s.unit_id AND u.status = 'active'
      WHERE s.session_hash = ? AND (p.status IS NULL OR p.status = 'active')
        AND (s.expires_at_ms IS NULL OR s.expires_at_ms > ?) AND (s.idle_expires_at_ms IS NULL OR s.idle_expires_at_ms > ?)
      LIMIT 1
    `, [Date.now(), idHash, Date.now(), Date.now()]);
    const row = rows[0];
    if (!row) return this.getSupport(idHash);

    let mfaMethods: unknown = row.mfaMethods;
    if (typeof mfaMethods === 'string') {
      try {
        mfaMethods = JSON.parse(mfaMethods);
      } catch {
        return null;
      }
    }
    const session: unknown = {
      issuer: row.issuer,
      subject: row.subject,
      cpfHash: row.cpfHash,
      tenant: { organizationId: row.organizationId, unitId: row.unitId },
      issuedAt: Number(row.issuedAt),
      authenticatedAt: Number(row.authenticatedAt),
      mfaVerifiedAt: Number(row.mfaVerifiedAt),
      mfaMethods,
      ...(row.expiresAt === null ? {} : { expiresAt: Number(row.expiresAt) }),
      ...(row.idleExpiresAt === null ? {} : { idleExpiresAt: Number(row.idleExpiresAt) }),
    };
    return isLawSession(session) ? session : null;
  }

  /** Sessão de suporte (ADR-0003): vale só até expirar e só para unidade e organização ativas. */
  private async getSupport(idHash: string): Promise<LawSession | null> {
    const [rows] = await this.pool.execute<SupportRow[]>(`
      SELECT s.issuer, s.subject, s.cpf_hash AS cpfHash, s.organization_id AS organizationId, s.unit_id AS unitId,
        s.issued_at_ms AS issuedAt, s.authenticated_at_ms AS authenticatedAt, s.mfa_verified_at_ms AS mfaVerifiedAt,
        s.mfa_methods AS mfaMethods, s.reason, s.ticket_id AS ticketId, s.expires_at_ms AS expiresAt
      FROM law_support_sessions AS s
      INNER JOIN law_organizations AS o ON o.organization_id = s.organization_id AND o.status = 'active'
      INNER JOIN law_units AS u ON u.organization_id = s.organization_id AND u.unit_id = s.unit_id AND u.status = 'active'
      WHERE s.session_hash = ? AND s.expires_at_ms > ? LIMIT 1
    `, [idHash, Date.now()]);
    const row = rows[0];
    if (!row) return null;
    let mfaMethods: unknown = row.mfaMethods;
    if (typeof mfaMethods === 'string') {
      try { mfaMethods = JSON.parse(mfaMethods); } catch { return null; }
    }
    const session: unknown = {
      issuer: row.issuer, subject: row.subject, cpfHash: row.cpfHash,
      tenant: { organizationId: row.organizationId, unitId: row.unitId },
      issuedAt: Number(row.issuedAt), authenticatedAt: Number(row.authenticatedAt), mfaVerifiedAt: Number(row.mfaVerifiedAt),
      mfaMethods, support: { reason: row.reason, ...(row.ticketId ? { ticket: row.ticketId } : {}), expiresAt: Number(row.expiresAt) },
    };
    return isLawSession(session) ? session : null;
  }

  async put(idHash: string, session: LawSession): Promise<void> {
    if (session.support) {
      await this.pool.execute(`
        INSERT INTO law_support_sessions (session_hash, issuer, subject, cpf_hash, organization_id, unit_id, reason,
          issued_at_ms, authenticated_at_ms, mfa_verified_at_ms, mfa_methods, expires_at_ms, ticket_id)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `, [idHash, session.issuer, session.subject, session.cpfHash, session.tenant.organizationId, session.tenant.unitId,
        session.support.reason, session.issuedAt, session.authenticatedAt, session.mfaVerifiedAt,
        JSON.stringify(session.mfaMethods), session.support.expiresAt, session.support.ticket ?? null]);
      return;
    }
    await this.pool.execute(`
      INSERT INTO law_sessions (
        session_hash, issuer, subject, cpf_hash, organization_id, unit_id, issued_at_ms,
        authenticated_at_ms, mfa_verified_at_ms, mfa_methods, expires_at_ms, idle_expires_at_ms
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE
        session_hash = VALUES(session_hash),
        issuer = VALUES(issuer), subject = VALUES(subject), organization_id = VALUES(organization_id),
        cpf_hash = VALUES(cpf_hash), unit_id = VALUES(unit_id), issued_at_ms = VALUES(issued_at_ms),
        authenticated_at_ms = VALUES(authenticated_at_ms), mfa_verified_at_ms = VALUES(mfa_verified_at_ms),
        mfa_methods = VALUES(mfa_methods), expires_at_ms = VALUES(expires_at_ms), idle_expires_at_ms = VALUES(idle_expires_at_ms)
    `, [
      idHash,
      session.issuer,
      session.subject,
      session.cpfHash,
      session.tenant.organizationId,
      session.tenant.unitId,
      session.issuedAt,
      session.authenticatedAt,
      session.mfaVerifiedAt,
      JSON.stringify(session.mfaMethods),
      session.expiresAt ?? null,
      session.idleExpiresAt ?? null,
    ]);
  }

  async touch(idHash: string, idleExpiresAt: number): Promise<void> {
    // O último uso (REI-845) anda junto com a renovação da inatividade, no máximo uma vez por minuto.
    await this.pool.execute('UPDATE law_sessions SET idle_expires_at_ms = ?, last_seen_at_ms = ? WHERE session_hash = ?', [idleExpiresAt, Date.now(), idHash]);
  }

  async describe(idHash: string, description: SessionDescription): Promise<void> {
    await this.pool.execute('UPDATE law_sessions SET client_summary = ?, ip_masked = ?, last_seen_at_ms = ? WHERE session_hash = ?',
      [description.clientSummary, description.ipMasked, description.lastSeenAt, idHash]);
  }

  /** Limpeza periódica: sessões vencidas (prazo total ou inatividade), sessões de suporte vencidas e tokens OIDC já consumidos e vencidos. */
  async deleteExpired(now: number): Promise<number> {
    const [sessions] = await this.pool.execute<ResultSetHeader>(
      'DELETE FROM law_sessions WHERE expires_at_ms <= ? OR idle_expires_at_ms <= ?', [now, now]);
    const [support] = await this.pool.execute<ResultSetHeader>('DELETE FROM law_support_sessions WHERE expires_at_ms <= ?', [now]);
    const [tokens] = await this.pool.execute<ResultSetHeader>('DELETE FROM law_consumed_oidc_tokens WHERE expires_at_ms <= ?', [now]);
    return sessions.affectedRows + support.affectedRows + tokens.affectedRows;
  }

  async delete(idHash: string): Promise<void> {
    await this.pool.execute('DELETE FROM law_sessions WHERE session_hash = ?', [idHash]);
    await this.pool.execute('DELETE FROM law_support_sessions WHERE session_hash = ?', [idHash]);
  }

  async deleteSubject(issuer: string, subject: string): Promise<void> {
    await this.pool.execute('DELETE FROM law_sessions WHERE issuer = ? AND subject = ?', [issuer, subject]);
    await this.pool.execute('DELETE FROM law_support_sessions WHERE issuer = ? AND subject = ?', [issuer, subject]);
  }

  async consumeTokenId(idHash: string, expiresAt: number): Promise<boolean> {
    if (!Number.isSafeInteger(expiresAt) || expiresAt <= Date.now()) return false;
    await this.pool.execute('DELETE FROM law_consumed_oidc_tokens WHERE expires_at_ms <= ?', [Date.now()]);
    try {
      await this.pool.execute(
        'INSERT INTO law_consumed_oidc_tokens (token_id_hash, expires_at_ms) VALUES (?, ?)',
        [idHash, expiresAt],
      );
      return true;
    } catch (error) {
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'ER_DUP_ENTRY') return false;
      throw error;
    }
  }
}
