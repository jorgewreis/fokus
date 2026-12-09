import { randomUUID } from 'node:crypto';
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  lawSignatureSettingsSchema,
  type LawPendingSignature,
  type LawSignatureChoice,
  type LawSignatureSettings,
  type LawSignatureSettingsView,
} from '@fokus/contracts';
import type { LawSession } from '@fokus/auth';
import {
  canReadProcessInScope,
  hasLawPermission,
  processVisibilitySql,
  type LawPermission,
  type LawRole,
  type ProcessAccess,
} from './authorization.js';
import { recordConfidentialAccess } from './access-audit.js';

export class SignatureWorkspaceNotFoundError extends Error {}
export class SignerNotFoundError extends Error {}
export class SignatureSignerMissingError extends Error {}
export class SignatureSystemMissingError extends Error {}
export class SignerWithoutAccessError extends Error {}
export class SignerNoLongerEligibleError extends Error {}

type Querier = Pool | PoolConnection;
type SignerRow = RowDataPacket & { subject: string; displayName: string | null };

const cnj = (digits: string): string =>
  `${digits.slice(0, 7)}-${digits.slice(7, 9)}.${digits.slice(9, 13)}.${digits.slice(13, 14)}.${digits.slice(14, 16)}.${digits.slice(16)}`;

/** The role can change after a request is raised, so it is checked again, and held, when the signature is given. */
export async function assertStillSigner(connection: PoolConnection, session: LawSession): Promise<void> {
  const [rows] = await connection.execute<RowDataPacket[]>(`SELECT r.subject FROM law_user_unit_roles AS r
    JOIN law_user_unit_assignments AS a ON a.issuer = r.issuer AND a.subject = r.subject
      AND a.organization_id = r.organization_id AND a.unit_id = r.unit_id AND a.status = 'active'
    WHERE r.organization_id = ? AND r.unit_id = ? AND r.issuer = ? AND r.subject = ?
      AND r.status = 'active' AND EXISTS (SELECT 1 FROM law_user_unit_role_profiles AS p WHERE p.issuer = r.issuer AND p.subject = r.subject AND p.organization_id = r.organization_id AND p.unit_id = r.unit_id AND p.role_code = 'judge') LIMIT 1 FOR SHARE`,
  [session.tenant.organizationId, session.tenant.unitId, session.issuer, session.subject]);
  if (!rows.length) throw new SignerNoLongerEligibleError();
}

/** Those who may sign: active magistrates of the unit. */
async function signers(db: Querier, session: LawSession): Promise<SignerRow[]> {
  const [rows] = await db.execute<SignerRow[]>(`SELECT r.subject, a.display_name AS displayName
    FROM law_user_unit_roles AS r
    JOIN law_user_unit_assignments AS a ON a.issuer = r.issuer AND a.subject = r.subject
      AND a.organization_id = r.organization_id AND a.unit_id = r.unit_id AND a.status = 'active'
    WHERE r.organization_id = ? AND r.unit_id = ? AND r.issuer = ? AND r.status = 'active' AND EXISTS (SELECT 1 FROM law_user_unit_role_profiles AS p WHERE p.issuer = r.issuer AND p.subject = r.subject AND p.organization_id = r.organization_id AND p.unit_id = r.unit_id AND p.role_code = 'judge')
    ORDER BY a.display_name IS NULL, a.display_name, r.subject`,
  [session.tenant.organizationId, session.tenant.unitId, session.issuer]);
  return rows;
}

async function storedSettings(db: Querier, session: LawSession, spaceId: string): Promise<LawSignatureSettings> {
  const [rows] = await db.execute<Array<RowDataPacket & LawSignatureSettings>>(`SELECT signer_subject AS signerSubject,
    system_name AS systemName FROM law_signature_settings
    WHERE organization_id = ? AND unit_id = ? AND space_id = ? LIMIT 1`,
  [session.tenant.organizationId, session.tenant.unitId, spaceId]);
  return { signerSubject: rows[0]?.signerSubject ?? null, systemName: rows[0]?.systemName ?? null };
}

async function audit(db: Querier, session: LawSession, action: string, resourceType: string, resourceId: string,
  data: Readonly<Record<string, unknown>>): Promise<void> {
  await db.execute(`INSERT INTO law_audit_events
    (event_id, organization_id, unit_id, actor_issuer, actor_subject, action_code, resource_type, resource_id, event_data)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, [randomUUID(), session.tenant.organizationId, session.tenant.unitId,
    session.issuer, session.subject, action, resourceType, resourceId, JSON.stringify(data)]);
}

/**
 * Raises the pending signature of a task entering the stage. Signer and system come from the space
 * settings unless the request names them, and the signer must be able to read the process.
 */
export async function requestSignature(connection: PoolConnection, session: LawSession, spaceId: string, workItemId: string,
  process: ProcessAccess & { processId: string }, choice: LawSignatureChoice = {}): Promise<void> {
  const settings = await storedSettings(connection, session, spaceId);
  const available = await signers(connection, session);
  const configured = available.find((signer) => signer.subject === settings.signerSubject)?.subject;
  // With a single magistrate there is nothing to choose.
  const subject = choice.signerSubject ?? configured ?? (available.length === 1 ? available[0]!.subject : undefined);
  if (!subject) throw new SignatureSignerMissingError();
  if (!available.some((signer) => signer.subject === subject)) throw new SignerNotFoundError();
  const systemName = (choice.systemName ?? settings.systemName ?? '').trim();
  if (!systemName) throw new SignatureSystemMissingError();
  if (!await canReadProcessInScope(connection, process, { ...session, subject }, 'judge')) throw new SignerWithoutAccessError();
  const id = randomUUID();
  await connection.execute(`INSERT INTO law_signature_requests
    (organization_id, unit_id, space_id, signature_id, work_item_id, signer_issuer, signer_subject, system_name,
     requested_by_issuer, requested_by_subject)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [session.tenant.organizationId, session.tenant.unitId, spaceId, id, workItemId,
    session.issuer, subject, systemName, session.issuer, session.subject]);
  await audit(connection, session, 'work.signature.requested', 'work_item', workItemId,
    { signatureId: id, signerSubject: subject, systemName });
}

/** A task that leaves the stage without being signed no longer waits for anybody. */
export async function withdrawSignature(connection: PoolConnection, session: LawSession, spaceId: string,
  workItemId: string): Promise<void> {
  const [result] = await connection.execute(`UPDATE law_signature_requests SET status = 'withdrawn',
    closed_by_issuer = ?, closed_by_subject = ?, closed_at = CURRENT_TIMESTAMP(3)
    WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND work_item_id = ? AND status = 'pending'`,
  [session.issuer, session.subject, session.tenant.organizationId, session.tenant.unitId, spaceId, workItemId]);
  if ((result as { affectedRows: number }).affectedRows) {
    await audit(connection, session, 'work.signature.withdrawn', 'work_item', workItemId, {});
  }
}

export class SignatureService {
  constructor(private readonly pool: Pool) {}

  private async assertSpace(db: Querier, session: LawSession, spaceId: string): Promise<void> {
    const [rows] = await db.execute<RowDataPacket[]>(`SELECT space_id FROM law_work_spaces
      WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND status = 'active' LIMIT 1`,
    [session.tenant.organizationId, session.tenant.unitId, spaceId]);
    if (!rows.length) throw new SignatureWorkspaceNotFoundError();
  }

  async readSettings(session: LawSession, spaceId: string): Promise<LawSignatureSettingsView> {
    await this.assertSpace(this.pool, session, spaceId);
    const available = await signers(this.pool, session);
    return {
      ...await storedSettings(this.pool, session, spaceId),
      signers: available.map(({ subject, displayName }) => ({ subject, displayName })),
    };
  }

  async saveSettings(session: LawSession, spaceId: string, settings: LawSignatureSettings): Promise<void> {
    const systemName = settings.systemName?.trim() || null;
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      await this.assertSpace(connection, session, spaceId);
      if (settings.signerSubject && !(await signers(connection, session)).some((signer) => signer.subject === settings.signerSubject)) {
        throw new SignerNotFoundError();
      }
      await connection.execute(`INSERT INTO law_signature_settings
        (organization_id, unit_id, space_id, signer_issuer, signer_subject, system_name) VALUES (?, ?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE signer_issuer = VALUES(signer_issuer), signer_subject = VALUES(signer_subject),
          system_name = VALUES(system_name)`,
      [session.tenant.organizationId, session.tenant.unitId, spaceId,
        settings.signerSubject && session.issuer, settings.signerSubject, systemName]);
      await audit(connection, session, 'work.signature.settings_changed', 'work_space', spaceId,
        { signerSubject: settings.signerSubject, systemName });
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally { connection.release(); }
  }

  /** What waits for the signature of whoever asks, and only for them. */
  async pending(session: LawSession, role: LawRole, spaceId: string): Promise<LawPendingSignature[]> {
    await this.assertSpace(this.pool, session, spaceId);
    const visibility = processVisibilitySql('p', session, role);
    const [rows] = await this.pool.execute<Array<RowDataPacket & Omit<LawPendingSignature, 'requestedAt' | 'dueAt' | 'cnj'> & {
      processId: string; cnjDigits: string; requestedAt: Date; dueAt: Date | null;
    }>>(`SELECT s.signature_id AS id, p.process_id AS processId, wi.work_item_id AS workItemId, wi.title, parent.title AS expeditionTitle,
        p.cnj_digits AS cnjDigits, p.confidentiality_level AS confidentialityLevel, s.system_name AS systemName,
        requester.display_name AS requestedBy, s.requested_at AS requestedAt, wi.due_at AS dueAt
      FROM law_signature_requests AS s
      JOIN law_work_items AS wi ON wi.organization_id = s.organization_id AND wi.unit_id = s.unit_id
        AND wi.space_id = s.space_id AND wi.work_item_id = s.work_item_id
      LEFT JOIN law_work_items AS parent ON parent.organization_id = wi.organization_id AND parent.unit_id = wi.unit_id
        AND parent.space_id = wi.space_id AND parent.work_item_id = wi.parent_item_id
      JOIN law_processes AS p ON p.organization_id = wi.organization_id AND p.unit_id = wi.unit_id
        AND p.process_id = COALESCE(parent.process_id, wi.process_id)
      LEFT JOIN law_user_unit_assignments AS requester ON requester.issuer = s.requested_by_issuer
        AND requester.subject = s.requested_by_subject AND requester.organization_id = s.organization_id
        AND requester.unit_id = s.unit_id
      WHERE s.organization_id = ? AND s.unit_id = ? AND s.space_id = ? AND s.status = 'pending'
        AND s.signer_issuer = ? AND s.signer_subject = ? AND ${visibility.sql}
      ORDER BY wi.due_at IS NULL, wi.due_at, s.requested_at, s.signature_id`,
    [session.tenant.organizationId, session.tenant.unitId, spaceId, session.issuer, session.subject, ...visibility.values]);
    await recordConfidentialAccess(this.pool, session, rows, 'signature.list');
    return rows.map(({ cnjDigits, requestedAt, dueAt, ...row }) => ({
      id: row.id, workItemId: row.workItemId, title: row.title, expeditionTitle: row.expeditionTitle,
      cnj: cnj(cnjDigits), confidentialityLevel: row.confidentialityLevel, systemName: row.systemName,
      requestedBy: row.requestedBy, requestedAt: requestedAt.toISOString(), dueAt: dueAt?.toISOString() ?? null,
    }));
  }
}

const spaceParams = {
  type: 'object', additionalProperties: false, required: ['spaceId'],
  properties: { spaceId: { type: 'string', minLength: 1, maxLength: 64 } },
} as const;

export function registerSignatureRoutes(app: FastifyInstance, pool: Pool, service = new SignatureService(pool)): void {
  const handle = async <T>(request: FastifyRequest, reply: FastifyReply, permission: LawPermission,
    action: (session: LawSession, role: LawRole) => Promise<T>) => {
    reply.header('Cache-Control', 'no-store');
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    const authorization = await app.authorizationService.resolve(session);
    if (!authorization || !hasLawPermission(authorization, permission)) return reply.code(403).send({ error: 'permission_denied' });
    try {
      const result = await action(session, authorization.role);
      return result === undefined ? reply.code(204).send() : reply.send(result);
    } catch (error) {
      if (error instanceof SignatureWorkspaceNotFoundError) return reply.code(404).send({ error: 'workspace_not_found' });
      if (error instanceof SignerNotFoundError) return reply.code(422).send({ error: 'invalid_signer' });
      throw error;
    }
  };
  type Params = { spaceId: string };
  app.get<{ Params: Params }>('/workspaces/:spaceId/signatures', { schema: { params: spaceParams } },
    (request, reply) => handle(request, reply, 'work.read', (session, role) => service.pending(session, role, request.params.spaceId)));
  app.get<{ Params: Params }>('/workspaces/:spaceId/signature-settings', { schema: { params: spaceParams } },
    (request, reply) => handle(request, reply, 'work.read', (session) => service.readSettings(session, request.params.spaceId)));
  app.put<{ Params: Params; Body: LawSignatureSettings }>('/workspaces/:spaceId/signature-settings',
    { schema: { params: spaceParams, body: lawSignatureSettingsSchema } },
    (request, reply) => handle(request, reply, 'work.catalog.manage',
      (session) => service.saveSettings(session, request.params.spaceId, request.body)));
}
