import { randomUUID } from 'node:crypto';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import type { FastifyInstance } from 'fastify';
import type {
  LawAllocationDraw,
  LawAllocationTrailEntry,
  LawAllocationTrailMode,
  LawAuditPerson,
  LawAuditRecord,
  LawAuditRecordDetail,
} from '@fokus/contracts';
import type { LawSession } from '@fokus/auth';
import { processVisibilitySql, type LawRole } from './authorization.js';
import { registerDomainErrors, type DomainErrorMapping } from './http-errors.js';
import { lawContext } from './permission-gate.js';

export class AuditRecordNotFoundError extends Error {}

/** Página padrão e teto da busca (etapa 3 do plano de 12/12): a tela pede a seguinte pelo cursor. */
export const AUDIT_SEARCH_LIMIT = 25;
export const AUDIT_SEARCH_LIMIT_MAX = 100;
export const AUDIT_CURSOR_MAX_LENGTH = 256;

/** Cursor fora do formato emitido por `encodeAuditCursor`: a tela recomeça do início. */
export class InvalidAuditCursorError extends Error {}

export type AuditSearchPage = { records: LawAuditRecord[]; nextCursor: string | null };
export type AuditSearchPaging = { limit?: number; cursor?: string };

/** Posição do último registro da página: (criação, id), a chave do ORDER BY, em base64url. Opaco para a tela. */
export function encodeAuditCursor(record: Pick<LawAuditRecord, 'createdAt' | 'id'>): string {
  return Buffer.from(JSON.stringify([record.createdAt, record.id]), 'utf8').toString('base64url');
}

export function decodeAuditCursor(cursor: string): { createdAt: Date; id: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
  } catch {
    throw new InvalidAuditCursorError();
  }
  if (!Array.isArray(parsed) || parsed.length !== 2 || typeof parsed[0] !== 'string' || typeof parsed[1] !== 'string' || !parsed[1]) {
    throw new InvalidAuditCursorError();
  }
  const createdAt = new Date(parsed[0]);
  if (Number.isNaN(createdAt.getTime())) throw new InvalidAuditCursorError();
  return { createdAt, id: parsed[1] };
}

type RecordRow = RowDataPacket & {
  id: string; kind: 'expedition' | 'task'; title: string; cnjDigits: string; createdAt: Date;
  processId: string; confidentialityLevel: number; templateId: string | null; templateVersion: number | null;
};

type TemplateReference = { id: string; version: number };
type FoundRecord = { record: LawAuditRecord; processId: string; confidentialityLevel: number };

type TaskRow = RowDataPacket & { id: string; title: string; stage: string; assigneeSubject: string | null };

type EventRow = RowDataPacket & {
  action: string; resourceId: string; actorSubject: string; occurredAt: Date; data: unknown;
};

type StoredDraw = { seed: string; candidates: { subject: string; openTasks: number }[] };

type EventData = {
  assigneeSubject?: string | null;
  allocationOrigin?: LawAllocationTrailMode | null;
  origin?: LawAllocationTrailMode | null;
  taskId?: string;
  draw?: StoredDraw;
  templateId?: string;
  templateVersion?: number;
  allocations?: { taskId: string; assigneeSubject: string | null; origin: LawAllocationTrailMode | null; draw?: StoredDraw }[];
};

type Change = { taskId: string; mode: LawAllocationTrailMode; assigneeSubject: string | null; draw?: StoredDraw };

const formatCnj = (digits: string): string =>
  digits.replace(/^(\d{7})(\d{2})(\d{4})(\d)(\d{2})(\d{4})$/, '$1-$2.$3.$4.$5.$6');

const eventData = (data: unknown): EventData => (typeof data === 'string' ? JSON.parse(data) : data) as EventData;

/** The allocation changes one audit event recorded, whatever action wrote it. */
export function changesOf(action: string, resourceId: string, data: EventData): Change[] {
  if (action === 'work.expedition.created') {
    return (data.allocations ?? []).map((allocation) => ({
      taskId: allocation.taskId, mode: allocation.origin ?? 'open', assigneeSubject: allocation.assigneeSubject,
      ...(allocation.draw ? { draw: allocation.draw } : {}),
    }));
  }
  if (action === 'work.expedition.task_added' && data.taskId) {
    return [{ taskId: data.taskId, mode: data.origin ?? 'open', assigneeSubject: data.assigneeSubject ?? null,
      ...(data.draw ? { draw: data.draw } : {}) }];
  }
  let mode: LawAllocationTrailMode;
  if (action === 'work.task.created_standalone') mode = data.allocationOrigin ?? 'open';
  else if (action === 'work.assignment.changed') mode = 'manual';
  else if (action === 'work.assignment.confirmed') mode = 'confirmation';
  else if (action.startsWith('work.allocation.')) mode = action.slice('work.allocation.'.length) as LawAllocationTrailMode;
  else return [];
  return [{ taskId: resourceId, mode, assigneeSubject: data.assigneeSubject ?? null, ...(data.draw ? { draw: data.draw } : {}) }];
}

export class AuditTrailService {
  constructor(private readonly pool: Pool) {}

  /**
   * Expeditions and standalone tasks of the space the profile may see, newest first, one page at a time. Reads one
   * row past the page only to know whether there is a next one; the cursor returned points at the last record given.
   */
  async search(session: LawSession, role: LawRole, spaceId: string, query: string, paging: AuditSearchPaging = {}): Promise<AuditSearchPage> {
    const limit = Math.min(Math.max(Math.trunc(paging.limit ?? AUDIT_SEARCH_LIMIT), 1), AUDIT_SEARCH_LIMIT_MAX);
    const text = query.trim();
    const digits = text.replace(/\D/g, '');
    const conditions: string[] = [];
    const values: Array<string | Date> = [];
    if (text) {
      const escaped = `%${text.replace(/[\\%_]/g, '\\$&')}%`;
      const byNumber = digits.length >= 7 && /^[\d.\-\s]+$/.test(text);
      conditions.push(byNumber ? 'p.cnj_digits LIKE ?' : 'wi.title LIKE ?');
      values.push(byNumber ? `%${digits}%` : escaped);
    }
    if (paging.cursor) {
      const after = decodeAuditCursor(paging.cursor);
      conditions.push('(wi.created_at < ? OR (wi.created_at = ? AND wi.work_item_id > ?))');
      values.push(after.createdAt, after.createdAt, after.id);
    }
    const page = await this.records(session, role, spaceId, conditions, values, limit + 1);
    const found = page.slice(0, limit);
    // Each restricted process returned by a search is recorded once, before its content leaves the service.
    const restricted = [...new Set(found.filter((item) => item.confidentialityLevel >= 2).map((item) => item.processId))];
    const { organizationId, unitId } = session.tenant;
    for (const processId of restricted) {
      await this.pool.execute(`INSERT INTO law_audit_events
        (event_id, organization_id, unit_id, actor_issuer, actor_subject, action_code, resource_type, resource_id, event_data)
        VALUES (?, ?, ?, ?, ?, 'process.content.accessed', 'process', ?, JSON_OBJECT('source', 'audit.search'))`,
      [randomUUID(), organizationId, unitId, session.issuer, session.subject, processId]);
    }
    const last = found.at(-1);
    return { records: found.map((item) => item.record), nextCursor: page.length > limit && last ? encodeAuditCursor(last.record) : null };
  }

  async detail(session: LawSession, role: LawRole, spaceId: string, recordId: string): Promise<LawAuditRecordDetail> {
    const found = (await this.records(session, role, spaceId, ['wi.work_item_id = ?'], [recordId]))[0];
    if (!found) throw new AuditRecordNotFoundError();
    const { record } = found;
    const { organizationId, unitId } = session.tenant;
    // Reading a restricted record is itself recorded, with the process identifier and nothing of its content.
    if (found.confidentialityLevel >= 2) await this.pool.execute(`INSERT INTO law_audit_events
      (event_id, organization_id, unit_id, actor_issuer, actor_subject, action_code, resource_type, resource_id, event_data)
      VALUES (?, ?, ?, ?, ?, 'process.content.accessed', 'process', ?, JSON_OBJECT('source', 'audit.read'))`,
    [randomUUID(), organizationId, unitId, session.issuer, session.subject, found.processId]);
    const [tasks] = await this.pool.execute<TaskRow[]>(`SELECT wi.work_item_id AS id, wi.title, s.name AS stage,
        wi.assignee_subject AS assigneeSubject
      FROM law_work_items AS wi
      JOIN law_work_item_types AS t ON t.organization_id = wi.organization_id AND t.unit_id = wi.unit_id
        AND t.space_id = wi.space_id AND t.item_type_id = wi.item_type_id AND t.code NOT IN ('expedition', 'determination')
      JOIN law_workflow_states AS s ON s.organization_id = wi.organization_id AND s.unit_id = wi.unit_id
        AND s.space_id = wi.space_id AND s.workflow_id = wi.workflow_id AND s.state_id = wi.state_id
      WHERE wi.organization_id = ? AND wi.unit_id = ? AND wi.space_id = ?
        AND ${record.kind === 'expedition' ? 'wi.parent_item_id' : 'wi.work_item_id'} = ?
      ORDER BY wi.created_at, wi.work_item_id`, [organizationId, unitId, spaceId, recordId]);

    const ids = [...new Set([recordId, ...tasks.map((task) => task.id)])];
    const [events] = await this.pool.execute<EventRow[]>(`SELECT action_code AS action, resource_id AS resourceId,
        actor_subject AS actorSubject, occurred_at AS occurredAt, event_data AS data
      FROM law_audit_events
      WHERE organization_id = ? AND unit_id = ? AND resource_type = 'work_item' AND resource_id IN (${ids.map(() => '?').join(', ')})
      ORDER BY occurred_at, event_id`, [organizationId, unitId, ...ids]);
    const changes = events.flatMap((event) => {
      return changesOf(event.action, event.resourceId, eventData(event.data)).map((change) => ({ ...change, event }));
    });

    const [members] = await this.pool.execute<Array<RowDataPacket & { subject: string; displayName: string | null }>>(`SELECT subject,
      display_name AS displayName FROM law_user_unit_assignments WHERE issuer = ? AND organization_id = ? AND unit_id = ?`,
    [session.issuer, organizationId, unitId]);
    const names = new Map(members.map((member) => [member.subject, member.displayName]));
    const person = (subject: string): LawAuditPerson => ({ subject, displayName: names.get(subject) ?? null });
    const draw = (stored: StoredDraw): LawAllocationDraw & { candidates: (LawAuditPerson & { openTasks: number })[] } => ({
      seed: stored.seed,
      candidates: stored.candidates.map((candidate) => ({ ...person(candidate.subject), openTasks: candidate.openTasks })),
    });

    return {
      ...record,
      templateVersion: record.template ? await this.version(session, spaceId, record.template.id, record.template.version) : null,
      tasks: tasks.map((task) => ({
        id: task.id,
        title: task.title,
        stage: task.stage,
        assignee: task.assigneeSubject ? person(task.assigneeSubject) : null,
        trail: changes.filter((change) => change.taskId === task.id).map((change): LawAllocationTrailEntry => ({
          occurredAt: change.event.occurredAt.toISOString(),
          actor: person(change.event.actorSubject),
          mode: change.mode,
          assignee: change.assigneeSubject ? person(change.assigneeSubject) : null,
          draw: change.draw ? draw(change.draw) : null,
        })),
      })),
    };
  }

  private async records(session: LawSession, role: LawRole, spaceId: string, conditions: string[],
    values: Array<string | Date>, limit = AUDIT_SEARCH_LIMIT): Promise<FoundRecord[]> {
    const visibility = processVisibilitySql('p', session, role);
    const [rows] = await this.pool.execute<RecordRow[]>(`SELECT wi.work_item_id AS id, t.code AS kind, wi.title,
        p.cnj_digits AS cnjDigits, wi.created_at AS createdAt, p.process_id AS processId,
        p.confidentiality_level AS confidentialityLevel, wi.source_template_id AS templateId,
        wi.source_template_version AS templateVersion
      FROM law_work_items AS wi
      JOIN law_work_item_types AS t ON t.organization_id = wi.organization_id AND t.unit_id = wi.unit_id
        AND t.space_id = wi.space_id AND t.item_type_id = wi.item_type_id AND t.code NOT IN ('determination')
      JOIN law_processes AS p ON p.organization_id = wi.organization_id AND p.unit_id = wi.unit_id AND p.process_id = wi.process_id
      WHERE wi.organization_id = ? AND wi.unit_id = ? AND wi.space_id = ? AND wi.parent_item_id IS NULL
        AND ${visibility.sql}${conditions.map((condition) => ` AND ${condition}`).join('')}
      ORDER BY wi.created_at DESC, wi.work_item_id LIMIT ${limit}`,
    [session.tenant.organizationId, session.tenant.unitId, spaceId, ...visibility.values, ...values]);
    return this.withTemplates(session, spaceId, rows);
  }

  /**
   * The work item holds the template it follows today, which a migration replaces. The one it was
   * born from is read from the creation event.
   */
  private async withTemplates(session: LawSession, spaceId: string, rows: RecordRow[]): Promise<FoundRecord[]> {
    if (!rows.length) return [];
    const { organizationId, unitId } = session.tenant;
    const [events] = await this.pool.execute<Array<RowDataPacket & { resourceId: string; data: unknown }>>(`SELECT
      resource_id AS resourceId, event_data AS data FROM law_audit_events
      WHERE organization_id = ? AND unit_id = ? AND resource_type = 'work_item' AND action_code = 'work.expedition.created'
        AND resource_id IN (${rows.map(() => '?').join(', ')})`, [organizationId, unitId, ...rows.map((row) => row.id)]);
    const creations = new Map(events.map((event) => [event.resourceId, eventData(event.data)]));
    const references = rows.map((row) => {
      const current: TemplateReference | null = row.templateId && row.templateVersion !== null
        ? { id: row.templateId, version: Number(row.templateVersion) } : null;
      const creation = creations.get(row.id);
      const origin: TemplateReference | null = !creation ? current
        : creation.templateId && creation.templateVersion ? { id: creation.templateId, version: creation.templateVersion } : null;
      const migrated = current && (current.id !== origin?.id || current.version !== origin.version) ? current : null;
      return { row, origin, migrated };
    });
    const ids = [...new Set(references.flatMap(({ origin, migrated }) => [origin?.id, migrated?.id]).filter((id): id is string => Boolean(id)))];
    const names = new Map<string, string>();
    if (ids.length) {
      const [templates] = await this.pool.execute<Array<RowDataPacket & { id: string; name: string }>>(`SELECT template_id AS id, name
        FROM law_expedition_templates WHERE organization_id = ? AND unit_id = ? AND space_id = ?
          AND template_id IN (${ids.map(() => '?').join(', ')})`, [organizationId, unitId, spaceId, ...ids]);
      for (const template of templates) names.set(template.id, template.name);
    }
    const named = (reference: TemplateReference | null) =>
      reference ? { ...reference, name: names.get(reference.id) ?? '' } : null;
    return references.map(({ row, origin, migrated }) => ({
      processId: row.processId,
      confidentialityLevel: Number(row.confidentialityLevel),
      record: {
        id: row.id,
        kind: row.kind,
        title: row.title,
        cnj: formatCnj(row.cnjDigits),
        createdAt: row.createdAt.toISOString(),
        template: named(origin),
        migratedTemplate: named(migrated),
      },
    }));
  }

  private async version(session: LawSession, spaceId: string, templateId: string,
    number: number): Promise<LawAuditRecordDetail['templateVersion']> {
    const scope = [session.tenant.organizationId, session.tenant.unitId, spaceId, templateId, number];
    const [versions] = await this.pool.execute<Array<RowDataPacket & { publishedAt: Date }>>(`SELECT published_at AS publishedAt
      FROM law_expedition_template_versions WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND template_id = ?
        AND version_number = ? LIMIT 1`, scope);
    if (!versions[0]) return null;
    const [tasks] = await this.pool.execute<Array<RowDataPacket & { position: number; title: string; dueInDays: number }>>(`SELECT position,
      title, due_in_days AS dueInDays FROM law_expedition_template_version_tasks
      WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND template_id = ? AND version_number = ? ORDER BY position`, scope);
    return {
      number,
      publishedAt: versions[0].publishedAt.toISOString(),
      tasks: tasks.map((task) => ({ position: Number(task.position), title: task.title, dueInDays: Number(task.dueInDays) })),
    };
  }
}

/** Erros da trilha de auditoria traduzidos pelo handler central (http-errors.ts). */
export const auditTrailErrors: readonly DomainErrorMapping[] = [
  [AuditRecordNotFoundError, 404, 'audit_record_not_found'],
  [InvalidAuditCursorError, 400, 'invalid_cursor'],
];

export function registerAuditTrailRoutes(app: FastifyInstance, pool: Pool): void {
  const service = new AuditTrailService(pool);
  registerDomainErrors(app, auditTrailErrors);
  const spaceId = { type: 'string', minLength: 1, maxLength: 64 } as const;

  // Busca paginada por cursor: `limit` até 100 (padrão 25), `cursor` o `nextCursor` da página anterior, com a mesma busca.
  app.get<{ Params: { spaceId: string }; Querystring: { q?: string; limit?: number; cursor?: string } }>('/workspaces/:spaceId/audit/records', {
    schema: {
      params: { type: 'object', additionalProperties: false, required: ['spaceId'], properties: { spaceId } },
      querystring: { type: 'object', additionalProperties: false, properties: {
        q: { type: 'string', maxLength: 100 },
        limit: { type: 'integer', minimum: 1, maximum: AUDIT_SEARCH_LIMIT_MAX, default: AUDIT_SEARCH_LIMIT },
        cursor: { type: 'string', minLength: 1, maxLength: AUDIT_CURSOR_MAX_LENGTH },
      } },
    },
    config: { permission: 'audit.read' },
  }, async (request) => {
    const { session, authorization } = lawContext(request);
    return service.search(session, authorization.role, request.params.spaceId, request.query.q ?? '', { limit: request.query.limit, cursor: request.query.cursor });
  });

  app.get<{ Params: { spaceId: string; recordId: string } }>('/workspaces/:spaceId/audit/records/:recordId', {
    schema: { params: { type: 'object', additionalProperties: false, required: ['spaceId', 'recordId'], properties: { spaceId, recordId: spaceId } } },
    config: { permission: 'audit.read' },
  }, async (request) => {
    const { session, authorization } = lawContext(request);
    return service.detail(session, authorization.role, request.params.spaceId, request.params.recordId);
  });
}
