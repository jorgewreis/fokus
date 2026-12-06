import { randomUUID } from 'node:crypto';
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  LAW_COMPLIANCE_CLOSURE,
  LAW_COMPLIANCE_EVENT_KINDS,
  lawComplianceClosureSchema,
  lawComplianceEventSchema,
  lawExpeditionRecipientRegistrationSchema,
  type LawComplianceEventInput,
  type LawComplianceEventKind,
  type LawExpeditionRecipientRegistration,
  type LawRecipientStatus,
} from '@fokus/contracts';
import type { LawSession } from '@fokus/auth';
import { canReadProcessInScope, hasLawPermission, type LawRole } from './authorization.js';
import { ExpeditionClosedError, ExpeditionItemNotFoundError } from './expeditions.js';

export type LawComplianceRecordKind = LawComplianceEventKind | typeof LAW_COMPLIANCE_CLOSURE;

export type LawComplianceRecipient = { recipientId: string; name: string; status: LawRecipientStatus };
export type LawComplianceRecord = {
  eventId: string; recipientId: string | null; kind: LawComplianceRecordKind; occurredAt: string;
  reason: string | null; observation: string | null; actorSubject: string;
};
export type LawExpeditionCompliance = { closed: boolean; recipients: LawComplianceRecipient[]; events: LawComplianceRecord[] };

export class ComplianceRecipientNotFoundError extends Error {}
/** Raised when the expedition cannot be closed for compliance because some recipient has no final outcome. */
export class ComplianceIncompleteError extends Error {}

const STATUS_BY_KIND: Record<LawComplianceEventKind, LawRecipientStatus> = {
  attempt: 'attempted', return: 'returned', partial: 'partial', complied: 'complied', not_complied: 'not_complied',
};
const FINAL_STATUSES: ReadonlySet<LawRecipientStatus> = new Set(['complied', 'not_complied']);
/** Tolerância para relógios levemente dessincronizados entre o navegador e o servidor. */
const FUTURE_TOLERANCE_MS = 60_000;
const REASON_REQUIRED: ReadonlySet<LawComplianceEventKind> = new Set(['return', 'not_complied']);

/** O status de um destinatário é o da sua última movimentação, na ordem cronológica do histórico. */
export function deriveRecipientStatus(kinds: readonly LawComplianceEventKind[]): LawRecipientStatus {
  const last = kinds.at(-1);
  return last ? STATUS_BY_KIND[last] : 'pending';
}

export function isFinalStatus(status: LawRecipientStatus): boolean {
  return FINAL_STATUSES.has(status);
}

const plainText = (value: string | undefined, max: number): string | null => {
  if (value === undefined) return null;
  if (!value.trim() || value.trim() !== value || value.length > max) throw new TypeError('Invalid compliance text.');
  return value;
};

/** Valida uma movimentação antes de gravá-la: motivo obrigatório em devolução e não cumprimento, data não futura. */
export function normalizeComplianceEvent(input: LawComplianceEventInput, now: Date): {
  kind: LawComplianceEventKind; reason: string | null; observation: string | null; occurredAt: Date;
} {
  if (!LAW_COMPLIANCE_EVENT_KINDS.includes(input.kind)) throw new TypeError('Invalid compliance event.');
  const reason = plainText(input.reason, 500);
  const observation = plainText(input.observation, 2000);
  if (REASON_REQUIRED.has(input.kind) && reason === null) throw new TypeError('Reason required.');
  const occurredAt = input.occurredAt === undefined ? now : new Date(input.occurredAt);
  if (Number.isNaN(occurredAt.getTime()) || occurredAt.getTime() > now.getTime() + FUTURE_TOLERANCE_MS) {
    throw new TypeError('Invalid compliance date.');
  }
  return { kind: input.kind, reason, observation, occurredAt };
}

const asIso = (value: Date | string): string => value instanceof Date ? value.toISOString() : new Date(value).toISOString();

type Scope = readonly [string, string, string];
type ExpeditionAccessRow = RowDataPacket & { terminal: number; processId: string | null; code: string };
type ProcessRow = RowDataPacket & {
  processId: string; cnjDigits: string; confidentialityLevel: number; createdByIssuer: string; createdBySubject: string;
};
type EventRow = RowDataPacket & {
  eventId: string; recipientId: string | null; kind: LawComplianceRecordKind; occurredAt: Date | string;
  reason: string | null; observation: string | null; actorSubject: string;
};

export class ComplianceService {
  constructor(private readonly pool: Pool) {}

  async get(session: LawSession, role: LawRole, spaceId: string, expeditionId: string): Promise<LawExpeditionCompliance | null> {
    const access = await this.loadExpedition(this.pool, session, role, spaceId, expeditionId, false);
    if (!access) return null;
    const scope = this.scope(session, spaceId);
    if (access.confidentialityLevel >= 2) await this.pool.execute(`INSERT INTO law_audit_events
      (event_id, organization_id, unit_id, actor_issuer, actor_subject, action_code, resource_type, resource_id, event_data)
      VALUES (?, ?, ?, ?, ?, 'process.content.accessed', 'process', ?, JSON_OBJECT('source', 'expedition.compliance'))`,
    [randomUUID(), session.tenant.organizationId, session.tenant.unitId, session.issuer, session.subject, access.processId]);
    const [recipients] = await this.pool.execute<Array<RowDataPacket & { recipientId: string; name: string }>>(`SELECT recipient_id AS recipientId, name
      FROM law_expedition_recipients WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND expedition_id = ?
      ORDER BY name, recipient_id`, [...scope, expeditionId]);
    const [events] = await this.pool.execute<EventRow[]>(`SELECT event_id AS eventId, recipient_id AS recipientId, kind,
      occurred_at AS occurredAt, reason, observation, actor_subject AS actorSubject
      FROM law_expedition_compliance_events WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND expedition_id = ?
      ORDER BY occurred_at, sequence_id`, [...scope, expeditionId]);
    const kindsByRecipient = new Map<string, LawComplianceEventKind[]>();
    for (const event of events) {
      if (event.recipientId === null || event.kind === LAW_COMPLIANCE_CLOSURE) continue;
      kindsByRecipient.set(event.recipientId, [...(kindsByRecipient.get(event.recipientId) ?? []), event.kind]);
    }
    return {
      closed: events.some((event) => event.kind === LAW_COMPLIANCE_CLOSURE),
      recipients: recipients.map((recipient) => ({ recipientId: recipient.recipientId, name: recipient.name,
        status: deriveRecipientStatus(kindsByRecipient.get(recipient.recipientId) ?? []) })),
      events: events.map((event) => ({ eventId: event.eventId, recipientId: event.recipientId, kind: event.kind,
        occurredAt: asIso(event.occurredAt), reason: event.reason, observation: event.observation, actorSubject: event.actorSubject })),
    };
  }

  async addRecipient(session: LawSession, role: LawRole, spaceId: string, expeditionId: string,
    input: LawExpeditionRecipientRegistration): Promise<LawComplianceRecipient> {
    const name = plainText(input.name, 200);
    if (name === null) throw new TypeError('Invalid recipient.');
    const recipientId = randomUUID();
    await this.inTransaction(async (connection) => {
      await this.requireOpen(connection, session, role, spaceId, expeditionId);
      await connection.execute(`INSERT INTO law_expedition_recipients
        (organization_id, unit_id, space_id, expedition_id, recipient_id, name) VALUES (?, ?, ?, ?, ?, ?)`,
      [...this.scope(session, spaceId), expeditionId, recipientId, name]);
      await this.audit(connection, session, 'work.expedition.recipient_added', expeditionId, { recipientId });
    });
    return { recipientId, name, status: 'pending' };
  }

  async recordEvent(session: LawSession, role: LawRole, spaceId: string, expeditionId: string, recipientId: string,
    input: LawComplianceEventInput): Promise<LawComplianceRecord> {
    const event = normalizeComplianceEvent(input, new Date());
    const eventId = randomUUID();
    await this.inTransaction(async (connection) => {
      await this.requireOpen(connection, session, role, spaceId, expeditionId);
      const scope = this.scope(session, spaceId);
      const [recipients] = await connection.execute<RowDataPacket[]>(`SELECT 1 FROM law_expedition_recipients
        WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND expedition_id = ? AND recipient_id = ? LIMIT 1 FOR UPDATE`,
      [...scope, expeditionId, recipientId]);
      if (!recipients.length) throw new ComplianceRecipientNotFoundError();
      await connection.execute(`INSERT INTO law_expedition_compliance_events
        (organization_id, unit_id, space_id, event_id, expedition_id, recipient_id, kind, occurred_at, reason, observation,
         actor_issuer, actor_subject) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [...scope, eventId, expeditionId, recipientId, event.kind, event.occurredAt, event.reason, event.observation,
        session.issuer, session.subject]);
      await this.audit(connection, session, 'work.expedition.compliance_recorded', expeditionId,
        { eventId, recipientId, kind: event.kind });
    });
    return { eventId, recipientId, kind: event.kind, occurredAt: event.occurredAt.toISOString(), reason: event.reason,
      observation: event.observation, actorSubject: session.subject };
  }

  /** Encerra o cumprimento: exige ao menos um destinatário e que todos tenham desfecho final (cumprido ou não cumprido). */
  async close(session: LawSession, role: LawRole, spaceId: string, expeditionId: string, observation: string | undefined): Promise<void> {
    const text = plainText(observation, 2000);
    await this.inTransaction(async (connection) => {
      await this.requireOpen(connection, session, role, spaceId, expeditionId);
      const scope = this.scope(session, spaceId);
      const [recipients] = await connection.execute<Array<RowDataPacket & { recipientId: string }>>(`SELECT recipient_id AS recipientId
        FROM law_expedition_recipients WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND expedition_id = ? FOR UPDATE`,
      [...scope, expeditionId]);
      const [events] = await connection.execute<Array<RowDataPacket & { recipientId: string; kind: LawComplianceEventKind }>>(`SELECT
        recipient_id AS recipientId, kind FROM law_expedition_compliance_events
        WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND expedition_id = ? AND recipient_id IS NOT NULL
        ORDER BY occurred_at, sequence_id`, [...scope, expeditionId]);
      const kindsByRecipient = new Map<string, LawComplianceEventKind[]>();
      for (const event of events) kindsByRecipient.set(event.recipientId, [...(kindsByRecipient.get(event.recipientId) ?? []), event.kind]);
      const allFinal = recipients.length > 0 && recipients.every((recipient) =>
        isFinalStatus(deriveRecipientStatus(kindsByRecipient.get(recipient.recipientId) ?? [])));
      if (!allFinal) throw new ComplianceIncompleteError();
      await connection.execute(`INSERT INTO law_expedition_compliance_events
        (organization_id, unit_id, space_id, event_id, expedition_id, recipient_id, kind, occurred_at, reason, observation,
         actor_issuer, actor_subject) VALUES (?, ?, ?, ?, ?, NULL, 'closure', ?, NULL, ?, ?, ?)`,
      [...scope, randomUUID(), expeditionId, new Date(), text, session.issuer, session.subject]);
      await this.audit(connection, session, 'work.expedition.compliance_closed', expeditionId, {});
    });
  }

  /** Confere acesso, sigilo e encerramento antes de qualquer escrita; um item oculto não revela seu estado. */
  private async requireOpen(connection: PoolConnection, session: LawSession, role: LawRole, spaceId: string,
    expeditionId: string): Promise<void> {
    const access = await this.loadExpedition(connection, session, role, spaceId, expeditionId, true);
    if (!access) throw new ExpeditionItemNotFoundError();
    if (access.terminal) throw new ExpeditionClosedError();
    const [closures] = await connection.execute<RowDataPacket[]>(`SELECT 1 FROM law_expedition_compliance_events
      WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND expedition_id = ? AND kind = 'closure' LIMIT 1`,
    [...this.scope(session, spaceId), expeditionId]);
    if (closures.length) throw new ExpeditionClosedError();
  }

  private async loadExpedition(db: Pool | PoolConnection, session: LawSession, role: LawRole, spaceId: string,
    expeditionId: string, lock: boolean): Promise<{ terminal: boolean; processId: string; confidentialityLevel: number } | null> {
    const [items] = await db.execute<ExpeditionAccessRow[]>(`SELECT type.code, state.is_terminal AS terminal, wi.process_id AS processId
      FROM law_work_items AS wi
      JOIN law_work_item_types AS type ON type.organization_id = wi.organization_id AND type.unit_id = wi.unit_id
        AND type.space_id = wi.space_id AND type.item_type_id = wi.item_type_id
      JOIN law_workflow_states AS state ON state.organization_id = wi.organization_id AND state.unit_id = wi.unit_id
        AND state.space_id = wi.space_id AND state.workflow_id = wi.workflow_id AND state.state_id = wi.state_id
      WHERE wi.organization_id = ? AND wi.unit_id = ? AND wi.space_id = ? AND wi.work_item_id = ? LIMIT 1${lock ? ' FOR UPDATE' : ''}`,
    [...this.scope(session, spaceId), expeditionId]);
    const item = items[0];
    if (!item || item.code !== 'expedition' || !item.processId) return null;
    const [processes] = await db.execute<ProcessRow[]>(`SELECT process_id AS processId, cnj_digits AS cnjDigits,
      confidentiality_level AS confidentialityLevel, created_by_issuer AS createdByIssuer, created_by_subject AS createdBySubject
      FROM law_processes WHERE organization_id = ? AND unit_id = ? AND process_id = ? LIMIT 1`,
    [session.tenant.organizationId, session.tenant.unitId, item.processId]);
    if (!processes[0] || !await canReadProcessInScope(db, processes[0], session, role)) return null;
    return { terminal: item.terminal === 1, processId: processes[0].processId, confidentialityLevel: processes[0].confidentialityLevel };
  }

  private scope(session: LawSession, spaceId: string): Scope {
    return [session.tenant.organizationId, session.tenant.unitId, spaceId];
  }

  private async inTransaction(action: (connection: PoolConnection) => Promise<void>): Promise<void> {
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      await action(connection);
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally { connection.release(); }
  }

  private async audit(connection: PoolConnection, session: LawSession, action: string, expeditionId: string,
    eventData: Record<string, unknown>): Promise<void> {
    await connection.execute(`INSERT INTO law_audit_events
      (event_id, organization_id, unit_id, actor_issuer, actor_subject, action_code, resource_type, resource_id, event_data)
      VALUES (?, ?, ?, ?, ?, ?, 'work_item', ?, ?)`, [randomUUID(), session.tenant.organizationId, session.tenant.unitId,
      session.issuer, session.subject, action, expeditionId, JSON.stringify(eventData)]);
  }
}

const idParam = { type: 'string', minLength: 1, maxLength: 64 } as const;
const expeditionParams = { type: 'object', additionalProperties: false, required: ['spaceId', 'expeditionId'],
  properties: { spaceId: idParam, expeditionId: idParam } } as const;
const recipientParams = { type: 'object', additionalProperties: false, required: ['spaceId', 'expeditionId', 'recipientId'],
  properties: { spaceId: idParam, expeditionId: idParam, recipientId: { type: 'string', minLength: 36, maxLength: 36 } } } as const;

export function registerComplianceRoutes(app: FastifyInstance, pool: Pool): void {
  const service = new ComplianceService(pool);
  type Session = FastifyRequest & { lawSession: LawSession };
  const failure = (reply: FastifyReply, error: unknown) => {
    if (error instanceof ExpeditionItemNotFoundError) return reply.code(404).send({ error: 'expedition_not_found' });
    if (error instanceof ComplianceRecipientNotFoundError) return reply.code(404).send({ error: 'recipient_not_found' });
    if (error instanceof ExpeditionClosedError) return reply.code(409).send({ error: 'expedition_closed' });
    if (error instanceof ComplianceIncompleteError) return reply.code(409).send({ error: 'recipients_pending' });
    if (error instanceof TypeError) return reply.code(422).send({ error: 'invalid_change' });
    throw error;
  };

  app.get<{ Params: { spaceId: string; expeditionId: string } }>('/workspaces/:spaceId/expeditions/:expeditionId/compliance',
    { schema: { params: expeditionParams } }, async (request, reply) => {
      const session = (request as Session).lawSession;
      const authorization = await app.authorizationService.resolve(session);
      reply.header('Cache-Control', 'no-store');
      if (!authorization || !hasLawPermission(authorization, 'work.read')) return reply.code(403).send({ error: 'permission_denied' });
      const result = await service.get(session, authorization.role, request.params.spaceId, request.params.expeditionId);
      if (!result) return reply.code(404).send({ error: 'expedition_not_found' });
      return reply.send(result);
    });

  app.post<{ Params: { spaceId: string; expeditionId: string }; Body: LawExpeditionRecipientRegistration }>(
    '/workspaces/:spaceId/expeditions/:expeditionId/compliance/recipients',
    { schema: { params: expeditionParams, body: lawExpeditionRecipientRegistrationSchema } }, async (request, reply) => {
      const session = (request as Session).lawSession;
      const authorization = await app.authorizationService.resolve(session);
      reply.header('Cache-Control', 'no-store');
      if (!authorization || !hasLawPermission(authorization, 'work.update')) return reply.code(403).send({ error: 'permission_denied' });
      try {
        return reply.code(201).send(await service.addRecipient(session, authorization.role, request.params.spaceId,
          request.params.expeditionId, request.body));
      } catch (error) { return failure(reply, error); }
    });

  app.post<{ Params: { spaceId: string; expeditionId: string; recipientId: string }; Body: LawComplianceEventInput }>(
    '/workspaces/:spaceId/expeditions/:expeditionId/compliance/recipients/:recipientId/events',
    { schema: { params: recipientParams, body: lawComplianceEventSchema } }, async (request, reply) => {
      const session = (request as Session).lawSession;
      const authorization = await app.authorizationService.resolve(session);
      reply.header('Cache-Control', 'no-store');
      if (!authorization || !hasLawPermission(authorization, 'work.update')) return reply.code(403).send({ error: 'permission_denied' });
      try {
        return reply.code(201).send(await service.recordEvent(session, authorization.role, request.params.spaceId,
          request.params.expeditionId, request.params.recipientId, request.body));
      } catch (error) { return failure(reply, error); }
    });

  app.post<{ Params: { spaceId: string; expeditionId: string }; Body: { observation?: string } }>(
    '/workspaces/:spaceId/expeditions/:expeditionId/compliance/closure',
    { schema: { params: expeditionParams, body: lawComplianceClosureSchema } }, async (request, reply) => {
      const session = (request as Session).lawSession;
      const authorization = await app.authorizationService.resolve(session);
      reply.header('Cache-Control', 'no-store');
      if (!authorization || !hasLawPermission(authorization, 'work.update')) return reply.code(403).send({ error: 'permission_denied' });
      try {
        await service.close(session, authorization.role, request.params.spaceId, request.params.expeditionId, request.body.observation);
        return reply.code(204).send();
      } catch (error) { return failure(reply, error); }
    });
}
