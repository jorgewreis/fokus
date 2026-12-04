import type { Pool, RowDataPacket } from 'mysql2/promise';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type {
  LawAllocationDraw,
  LawAllocationTrailEntry,
  LawAllocationTrailMode,
  LawAuditPerson,
  LawAuditRecord,
  LawAuditRecordDetail,
} from '@fokus/contracts';
import type { LawSession } from '@fokus/auth';
import { hasLawPermission, processVisibilitySql, type LawRole } from './authorization.js';

export class AuditRecordNotFoundError extends Error {}

const SEARCH_LIMIT = 25;

type RecordRow = RowDataPacket & {
  id: string; kind: 'expedition' | 'task'; title: string; cnjDigits: string; createdAt: Date;
  templateId: string | null; templateName: string | null; templateVersion: number | null;
};

type TaskRow = RowDataPacket & { id: string; title: string; stage: string; assigneeSubject: string | null };

type EventRow = RowDataPacket & {
  action: string; resourceId: string; actorSubject: string; occurredAt: Date; data: unknown;
};

type StoredDraw = { seed: string; candidates: { subject: string; openTasks: number }[] };

type EventData = {
  assigneeSubject?: string | null;
  allocationOrigin?: LawAllocationTrailMode | null;
  draw?: StoredDraw;
  allocations?: { taskId: string; assigneeSubject: string | null; origin: LawAllocationTrailMode | null; draw?: StoredDraw }[];
};

type Change = { taskId: string; mode: LawAllocationTrailMode; assigneeSubject: string | null; draw?: StoredDraw };

const formatCnj = (digits: string): string =>
  digits.replace(/^(\d{7})(\d{2})(\d{4})(\d)(\d{2})(\d{4})$/, '$1-$2.$3.$4.$5.$6');

const toRecord = (row: RecordRow): LawAuditRecord => ({
  id: row.id,
  kind: row.kind,
  title: row.title,
  cnj: formatCnj(row.cnjDigits),
  createdAt: row.createdAt.toISOString(),
  template: row.templateId && row.templateVersion !== null
    ? { id: row.templateId, name: row.templateName ?? '', version: Number(row.templateVersion) }
    : null,
});

/** The allocation changes one audit event recorded, whatever action wrote it. */
export function changesOf(action: string, resourceId: string, data: EventData): Change[] {
  if (action === 'work.expedition.created') {
    return (data.allocations ?? []).map((allocation) => ({
      taskId: allocation.taskId, mode: allocation.origin ?? 'open', assigneeSubject: allocation.assigneeSubject,
      ...(allocation.draw ? { draw: allocation.draw } : {}),
    }));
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

  /** Expeditions and standalone tasks of the space the profile may see, newest first. */
  async search(session: LawSession, role: LawRole, spaceId: string, query: string): Promise<LawAuditRecord[]> {
    const text = query.trim();
    const digits = text.replace(/\D/g, '');
    const conditions: string[] = [];
    const values: string[] = [];
    if (text) {
      const escaped = `%${text.replace(/[\\%_]/g, '\\$&')}%`;
      const byNumber = digits.length >= 7 && /^[\d.\-\s]+$/.test(text);
      conditions.push(byNumber ? 'p.cnj_digits LIKE ?' : 'wi.title LIKE ?');
      values.push(byNumber ? `%${digits}%` : escaped);
    }
    return this.records(session, role, spaceId, conditions, values);
  }

  async detail(session: LawSession, role: LawRole, spaceId: string, recordId: string): Promise<LawAuditRecordDetail> {
    const record = (await this.records(session, role, spaceId, ['wi.work_item_id = ?'], [recordId]))[0];
    if (!record) throw new AuditRecordNotFoundError();
    const { organizationId, unitId } = session.tenant;
    const [tasks] = await this.pool.execute<TaskRow[]>(`SELECT wi.work_item_id AS id, wi.title, s.name AS stage,
        wi.assignee_subject AS assigneeSubject
      FROM law_work_items AS wi
      JOIN law_work_item_types AS t ON t.organization_id = wi.organization_id AND t.unit_id = wi.unit_id
        AND t.space_id = wi.space_id AND t.item_type_id = wi.item_type_id AND t.code = 'task'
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
      const data = (typeof event.data === 'string' ? JSON.parse(event.data) : event.data) as EventData;
      return changesOf(event.action, event.resourceId, data).map((change) => ({ ...change, event }));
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
    values: string[]): Promise<LawAuditRecord[]> {
    const visibility = processVisibilitySql('p', session, role);
    const [rows] = await this.pool.execute<RecordRow[]>(`SELECT wi.work_item_id AS id, t.code AS kind, wi.title,
        p.cnj_digits AS cnjDigits, wi.created_at AS createdAt, wi.source_template_id AS templateId,
        template.name AS templateName, wi.source_template_version AS templateVersion
      FROM law_work_items AS wi
      JOIN law_work_item_types AS t ON t.organization_id = wi.organization_id AND t.unit_id = wi.unit_id
        AND t.space_id = wi.space_id AND t.item_type_id = wi.item_type_id AND t.code IN ('expedition', 'task')
      JOIN law_processes AS p ON p.organization_id = wi.organization_id AND p.unit_id = wi.unit_id AND p.process_id = wi.process_id
      LEFT JOIN law_expedition_templates AS template ON template.organization_id = wi.organization_id
        AND template.unit_id = wi.unit_id AND template.space_id = wi.space_id AND template.template_id = wi.source_template_id
      WHERE wi.organization_id = ? AND wi.unit_id = ? AND wi.space_id = ? AND wi.parent_item_id IS NULL
        AND ${visibility.sql}${conditions.map((condition) => ` AND ${condition}`).join('')}
      ORDER BY wi.created_at DESC, wi.work_item_id LIMIT ${SEARCH_LIMIT}`,
    [session.tenant.organizationId, session.tenant.unitId, spaceId, ...visibility.values, ...values]);
    return rows.map(toRecord);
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

export function registerAuditTrailRoutes(app: FastifyInstance, pool: Pool): void {
  const service = new AuditTrailService(pool);
  const spaceId = { type: 'string', minLength: 1, maxLength: 64 } as const;

  app.get<{ Params: { spaceId: string }; Querystring: { q?: string } }>('/workspaces/:spaceId/audit/records', {
    schema: {
      params: { type: 'object', additionalProperties: false, required: ['spaceId'], properties: { spaceId } },
      querystring: { type: 'object', additionalProperties: false, properties: { q: { type: 'string', maxLength: 100 } } },
    },
  }, async (request, reply) => {
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    const authorization = await app.authorizationService.resolve(session);
    reply.header('Cache-Control', 'no-store');
    if (!authorization || !hasLawPermission(authorization, 'audit.read')) return reply.code(403).send({ error: 'permission_denied' });
    return service.search(session, authorization.role, request.params.spaceId, request.query.q ?? '');
  });

  app.get<{ Params: { spaceId: string; recordId: string } }>('/workspaces/:spaceId/audit/records/:recordId', {
    schema: { params: { type: 'object', additionalProperties: false, required: ['spaceId', 'recordId'], properties: { spaceId, recordId: spaceId } } },
  }, async (request, reply) => {
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    const authorization = await app.authorizationService.resolve(session);
    reply.header('Cache-Control', 'no-store');
    if (!authorization || !hasLawPermission(authorization, 'audit.read')) return reply.code(403).send({ error: 'permission_denied' });
    try {
      return await service.detail(session, authorization.role, request.params.spaceId, request.params.recordId);
    } catch (error) {
      if (error instanceof AuditRecordNotFoundError) return reply.code(404).send({ error: 'audit_record_not_found' });
      throw error;
    }
  });
}
