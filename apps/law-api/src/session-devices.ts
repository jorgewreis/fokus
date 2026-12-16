import type { FastifyInstance } from 'fastify';
import type { LawSession } from '@fokus/auth';
import type { Pool, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { recordAudit } from './audit-log.js';
import { emit } from './domain-events.js';
import { lawContext } from './permission-gate.js';
import { registerDomainErrors } from './http-errors.js';
import { endUnitSessions } from './session-end.js';

export { endUnitSessions };

/**
 * Sessões da pessoa (REI-845, E5). A tela mostra navegador e sistema resumidos, IP mascarado, início e último uso, e marca a
 * sessão atual. A própria pessoa encerra uma ou todas as outras; o administrador da unidade encerra todas as de alguém, com
 * motivo obrigatório, auditoria e aviso à pessoa. A suspensão e a troca de perfil encerram as sessões sozinhas
 * (`endUnitSessions`). O IP completo nunca vai à tabela de sessões: só ao evento de login na auditoria.
 */

export type SessionDescription = { clientSummary: string | null; ipMasked: string | null; lastSeenAt: number };
export interface SessionDescriber {
  describe(idHash: string, description: SessionDescription): Promise<void>;
}

/** IP para a tela: IPv4 como `a.b.x.x` e IPv6 no prefixo /48 (três primeiros grupos). */
export function displayIp(ip: string | undefined | null): string | null {
  if (!ip) return null;
  const value = ip.startsWith('::ffff:') ? ip.slice(7) : ip;
  const v4 = /^(\d{1,3})\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/.exec(value);
  if (v4) return `${v4[1]}.${v4[2]}.x.x`;
  if (!value.includes(':')) return null;
  const [head = '', tail] = value.split('::');
  const groups = head.split(':').filter(Boolean);
  // "2001:db8::1" tem só dois grupos antes do "::": os que faltam no /48 são zeros.
  while (groups.length < 3 && tail !== undefined) groups.push('0');
  return groups.length >= 3 ? `${groups.slice(0, 3).join(':')}::/48` : null;
}

/** Identificador público da sessão: o começo do hash do cookie. Não abre a sessão, e o hash já não revela o cookie. */
export const publicSessionId = (sessionHash: string): string => sessionHash.slice(0, 24);
const PUBLIC_ID = /^[0-9a-f]{24}$/;

export type LawSessionView = {
  id: string; current: boolean; unitName: string | null; client: string | null; ip: string | null;
  startedAt: string; lastSeenAt: string | null; expiresAt: string | null;
};

export class SessionReasonRequiredError extends Error {}
export class SessionNotFoundError extends Error {}
export class SessionMemberNotFoundError extends Error {}

const iso = (ms: number | string | null): string | null => (ms === null ? null : new Date(Number(ms)).toISOString());

export class SessionDeviceService {
  constructor(private readonly pool: Pool, private readonly now: () => number = Date.now) {}

  /** Sessões vigentes da pessoa, em todas as unidades, da mais recente para a mais antiga. */
  async list(session: LawSession, currentHash: string | null): Promise<LawSessionView[]> {
    const now = this.now();
    const [rows] = await this.pool.execute<Array<RowDataPacket & {
      hash: string; unitName: string | null; client: string | null; ip: string | null;
      issuedAt: number | string; lastSeenAt: number | string | null; expiresAt: number | string | null;
    }>>(`SELECT s.session_hash AS hash, u.display_name AS unitName, s.client_summary AS client, s.ip_masked AS ip,
        s.issued_at_ms AS issuedAt, s.last_seen_at_ms AS lastSeenAt, s.expires_at_ms AS expiresAt
      FROM law_sessions AS s
      LEFT JOIN law_units AS u ON u.organization_id = s.organization_id AND u.unit_id = s.unit_id
      WHERE s.issuer = ? AND s.subject = ? AND (s.expires_at_ms IS NULL OR s.expires_at_ms > ?)
        AND (s.idle_expires_at_ms IS NULL OR s.idle_expires_at_ms > ?)
      ORDER BY s.issued_at_ms DESC LIMIT 50`, [session.issuer, session.subject, now, now]);
    return rows.map((row) => ({
      id: publicSessionId(row.hash), current: row.hash === currentHash, unitName: row.unitName, client: row.client, ip: row.ip,
      startedAt: iso(row.issuedAt)!, lastSeenAt: iso(row.lastSeenAt ?? row.issuedAt), expiresAt: iso(row.expiresAt),
    }));
  }

  /** Encerra uma sessão da própria pessoa. A atual sai pelo "Sair", não por aqui. */
  async revokeOwn(session: LawSession, id: string, currentHash: string | null): Promise<void> {
    if (!PUBLIC_ID.test(id) || (currentHash && publicSessionId(currentHash) === id)) throw new SessionNotFoundError();
    const [result] = await this.pool.execute<ResultSetHeader>(`DELETE FROM law_sessions WHERE issuer = ? AND subject = ?
      AND LEFT(session_hash, 24) = ? LIMIT 1`, [session.issuer, session.subject, id]);
    if (!result.affectedRows) throw new SessionNotFoundError();
    await recordAudit(this.pool, session, { action: 'auth.session.revoked', resourceType: 'law_session', resourceId: session.subject,
      data: { by: 'self', count: 1 } });
  }

  /** Encerra todas as outras sessões da pessoa, em qualquer unidade. */
  async revokeOthers(session: LawSession, currentHash: string | null): Promise<number> {
    const [result] = await this.pool.execute<ResultSetHeader>(`DELETE FROM law_sessions WHERE issuer = ? AND subject = ? AND session_hash <> ?`,
      [session.issuer, session.subject, currentHash ?? '']);
    if (result.affectedRows) {
      await recordAudit(this.pool, session, { action: 'auth.session.revoked', resourceType: 'law_session', resourceId: session.subject,
        data: { by: 'self', count: result.affectedRows } });
    }
    return result.affectedRows;
  }

  /** O administrador da unidade encerra as sessões de alguém nesta unidade, com motivo, auditoria e aviso à pessoa. */
  async revokeMember(session: LawSession, subject: string, reason: string): Promise<number> {
    const text = reason.trim();
    if (text.length < 10) throw new SessionReasonRequiredError();
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const [members] = await connection.execute<RowDataPacket[]>(`SELECT 1 FROM law_user_unit_assignments
        WHERE issuer = ? AND subject = ? AND organization_id = ? AND unit_id = ? LIMIT 1`,
      [session.issuer, subject, session.tenant.organizationId, session.tenant.unitId]);
      if (!members.length) throw new SessionMemberNotFoundError();
      const ended = await endUnitSessions(connection, { issuer: session.issuer, subject, ...session.tenant });
      await recordAudit(connection, session, { action: 'auth.session.revoked', resourceType: 'law_session', resourceId: subject,
        data: { by: 'administrator', count: ended }, reason: text });
      await emit(connection, { type: 'access_lifecycle', organizationId: session.tenant.organizationId, unitId: session.tenant.unitId,
        recipients: [{ issuer: session.issuer, subject }], dedupeKey: `sessions-revoked:${subject}:${this.now()}`,
        title: 'Suas sessões nesta unidade foram encerradas pela administração. Entre de novo para continuar.' });
      await connection.commit();
      return ended;
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }
}

const sessionView = {
  type: 'object', additionalProperties: false,
  required: ['id', 'current', 'unitName', 'client', 'ip', 'startedAt', 'lastSeenAt', 'expiresAt'],
  properties: {
    id: { type: 'string' }, current: { type: 'boolean' },
    unitName: { anyOf: [{ type: 'string' }, { type: 'null' }] }, client: { anyOf: [{ type: 'string' }, { type: 'null' }] },
    ip: { anyOf: [{ type: 'string' }, { type: 'null' }] }, startedAt: { type: 'string', format: 'date-time' },
    lastSeenAt: { anyOf: [{ type: 'string', format: 'date-time' }, { type: 'null' }] },
    expiresAt: { anyOf: [{ type: 'string', format: 'date-time' }, { type: 'null' }] },
  },
} as const;

export function registerSessionDeviceRoutes(app: FastifyInstance, service: SessionDeviceService,
  currentHashOf: (request: Parameters<typeof lawContext>[0]) => string | null = (request) => app.lawSessionAuthority.currentHash(request)): void {
  registerDomainErrors(app, [
    [SessionReasonRequiredError, 422, 'reason_required'], [SessionNotFoundError, 404, 'session_not_found'],
    [SessionMemberNotFoundError, 404, 'member_not_found'],
  ]);
  const current = currentHashOf;

  app.get('/me/sessions', {
    config: { permission: 'session' },
    schema: { response: { 200: { type: 'object', additionalProperties: false, required: ['sessions'], properties: {
      sessions: { type: 'array', items: sessionView } } } } },
  }, async (request) => ({ sessions: await service.list(lawContext(request).session, current(request)) }));

  app.delete<{ Params: { id: string } }>('/me/sessions/:id', {
    config: { permission: 'session' },
    schema: { params: { type: 'object', additionalProperties: false, required: ['id'], properties: { id: { type: 'string', pattern: '^[0-9a-f]{24}$' } } } },
  }, async (request, reply) => {
    await service.revokeOwn(lawContext(request).session, request.params.id, current(request));
    return reply.code(204).send();
  });

  app.post('/me/sessions/revoke-others', {
    config: { permission: 'session' },
    schema: { response: { 200: { type: 'object', additionalProperties: false, required: ['revoked'], properties: { revoked: { type: 'integer' } } } } },
  }, async (request) => ({ revoked: await service.revokeOthers(lawContext(request).session, current(request)) }));

  app.post<{ Params: { subject: string }; Body: { reason: string } }>('/authorization/members/:subject/sessions/revoke', {
    config: { permission: 'profiles.manage' },
    schema: {
      params: { type: 'object', additionalProperties: false, required: ['subject'], properties: { subject: { type: 'string', minLength: 1, maxLength: 255 } } },
      body: { type: 'object', additionalProperties: false, required: ['reason'], properties: { reason: { type: 'string', maxLength: 500 } } },
      response: { 200: { type: 'object', additionalProperties: false, required: ['revoked'], properties: { revoked: { type: 'integer' } } } },
    },
  }, async (request, reply) => {
    const { session, authorization } = lawContext(request);
    // Decisão 8: só o administrador da unidade, como nas demais ações sobre as pessoas da unidade.
    if (!authorization.roles.includes('administrator')) return reply.code(403).send({ error: 'forbidden' });
    return { revoked: await service.revokeMember(session, request.params.subject, request.body.reason) };
  });
}
