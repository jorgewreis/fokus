import { adjustToBusinessDay, loadCalendarFor } from './unit-calendar.js';
import { randomUUID } from 'node:crypto';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { LawSession } from '@fokus/auth';
import { canReadProcessInScope, hasLawPermission, type LawRole } from './authorization.js';
import type { TaskModelStageNotify } from './task-models.js';
import { directionTarget, effectiveTransitions, type StageNature } from './task-stage-flow.js';

export class TaskStageNotFoundError extends Error {}
export class TaskStageNotAllowedError extends Error {}
export class TaskStageBoundaryError extends Error {}

const DAY_MS = 86_400_000;

export interface TaskStageView {
  stages: readonly { position: number; name: string; maximumDays: number; notify: TaskModelStageNotify; nature: StageNature; transitions: readonly number[] }[];
  current: number;
  enteredAt: string;
  dueAt: string;
  overdue: boolean;
}

type Row = RowDataPacket & {
  processId: string; cnjDigits: string; confidentialityLevel: number; createdByIssuer: string; createdBySubject: string;
  assigneeSubject: string | null; open: number; modelId: string; version: number; position: number | null; enteredAt: Date;
};

/**
 * Etapas do modelo de tarefa em andamento (REI-662). A tarefa nasce na primeira etapa; o alocado ou a chefia avança ou volta uma
 * etapa por vez. Concluir e cancelar seguem o fluxo normal da tarefa. O tempo máximo de cada etapa gera aviso quando estoura.
 */
export class TaskStageService {
  constructor(private readonly pool: Pool) {}

  private async load(session: LawSession, role: LawRole, spaceId: string, taskId: string): Promise<Row> {
    const [rows] = await this.pool.execute<Row[]>(`SELECT p.process_id AS processId, p.cnj_digits AS cnjDigits,
        p.confidentiality_level AS confidentialityLevel, p.created_by_issuer AS createdByIssuer, p.created_by_subject AS createdBySubject,
        wi.assignee_subject AS assigneeSubject, s.is_terminal = FALSE AS open, tr.model_id AS modelId, tr.model_version_number AS version,
        tr.stage_position AS position, tr.stage_entered_at AS enteredAt
      FROM law_task_model_tracking AS tr
      JOIN law_work_items AS wi ON wi.organization_id = tr.organization_id AND wi.unit_id = tr.unit_id AND wi.space_id = tr.space_id
        AND wi.work_item_id = tr.task_id
      JOIN law_workflow_states AS s ON s.organization_id = wi.organization_id AND s.unit_id = wi.unit_id AND s.space_id = wi.space_id
        AND s.workflow_id = wi.workflow_id AND s.state_id = wi.state_id
      LEFT JOIN law_work_items AS parent ON parent.organization_id = wi.organization_id AND parent.unit_id = wi.unit_id
        AND parent.space_id = wi.space_id AND parent.work_item_id = wi.parent_item_id
      JOIN law_processes AS p ON p.organization_id = wi.organization_id AND p.unit_id = wi.unit_id
        AND p.process_id = COALESCE(parent.process_id, wi.process_id)
      WHERE tr.organization_id = ? AND tr.unit_id = ? AND tr.space_id = ? AND tr.task_id = ? LIMIT 1`,
    [session.tenant.organizationId, session.tenant.unitId, spaceId, taskId]);
    const row = rows[0];
    if (!row || row.position === null || !await canReadProcessInScope(this.pool, row, session, role)) throw new TaskStageNotFoundError();
    return row;
  }

  private async view(session: LawSession, spaceId: string, row: Row): Promise<TaskStageView> {
    const [stages] = await this.pool.execute<Array<RowDataPacket & { position: number; name: string; maximumDays: number; notify: TaskModelStageNotify;
      nature: StageNature; transitions: number[] | string | null }>>(
      `SELECT position, name, maximum_days AS maximumDays, notify, nature, transitions FROM law_task_model_stages
       WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND model_id = ? AND version_number = ? ORDER BY position`,
      [session.tenant.organizationId, session.tenant.unitId, spaceId, row.modelId, row.version]);
    const list = stages.map((stage) => ({
      position: Number(stage.position), name: stage.name, maximumDays: Number(stage.maximumDays), notify: stage.notify,
      nature: stage.nature,
      transitions: effectiveTransitions(Number(stage.position), stages.length,
        stage.transitions === null ? null : (typeof stage.transitions === 'string' ? JSON.parse(stage.transitions) as number[] : stage.transitions)),
    }));
    const current = list.find((stage) => stage.position === Number(row.position));
    if (!current) throw new TaskStageNotFoundError();
    const calendar = await loadCalendarFor(this.pool, { organizationId: session.tenant.organizationId, unitId: session.tenant.unitId },
      [new Date(row.enteredAt.getTime() + current.maximumDays * DAY_MS)]);
    const dueAt = adjustToBusinessDay(calendar, new Date(row.enteredAt.getTime() + current.maximumDays * DAY_MS));
    return { stages: list, current: current.position, enteredAt: row.enteredAt.toISOString(), dueAt: dueAt.toISOString(),
      overdue: Boolean(row.open) && dueAt.getTime() < Date.now() };
  }

  async get(session: LawSession, role: LawRole, spaceId: string, taskId: string): Promise<TaskStageView> {
    return this.view(session, spaceId, await this.load(session, role, spaceId, taskId));
  }

  /** Avança ou volta uma etapa. Só o alocado ou quem pode alocar muda a etapa, e só de tarefa aberta. */
  async move(session: LawSession, role: LawRole, spaceId: string, taskId: string, step: { direction: 'next' | 'previous' } | { toPosition: number },
    mayAssign: boolean): Promise<TaskStageView> {
    const row = await this.load(session, role, spaceId, taskId);
    if (!row.open || !(mayAssign || row.assigneeSubject === session.subject)) throw new TaskStageNotAllowedError();
    const before = await this.view(session, spaceId, row);
    const allowed = before.stages.find((stage) => stage.position === before.current)?.transitions ?? [];
    const target = 'toPosition' in step ? step.toPosition : directionTarget(before.current, allowed, step.direction);
    if (target === null || target < 1 || !allowed.includes(target) || !before.stages.some((stage) => stage.position === target)) throw new TaskStageBoundaryError();
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const [updated] = await connection.execute(`UPDATE law_task_model_tracking SET stage_position = ?, stage_entered_at = CURRENT_TIMESTAMP(3)
        WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND task_id = ? AND stage_position = ?`,
      [target, session.tenant.organizationId, session.tenant.unitId, spaceId, taskId, before.current]);
      if ((updated as unknown as { affectedRows: number }).affectedRows !== 1) throw new TaskStageBoundaryError();
      await connection.execute(`INSERT INTO law_audit_events
        (event_id, organization_id, unit_id, actor_issuer, actor_subject, action_code, resource_type, resource_id, event_data)
        VALUES (?, ?, ?, ?, ?, 'work.task.model_stage_changed', 'work_item', ?, ?)`, [randomUUID(), session.tenant.organizationId,
        session.tenant.unitId, session.issuer, session.subject, taskId, JSON.stringify({ fromPosition: before.current, toPosition: target })]);
      await connection.commit();
    } catch (error) { await connection.rollback(); throw error; } finally { connection.release(); }
    return this.get(session, role, spaceId, taskId);
  }
}

const params = {
  type: 'object', additionalProperties: false, required: ['spaceId', 'workItemId'],
  properties: { spaceId: { type: 'string', minLength: 1, maxLength: 64 }, workItemId: { type: 'string', minLength: 1, maxLength: 64 } },
} as const;

export function registerTaskStageRoutes(app: FastifyInstance, pool: Pool): void {
  const service = new TaskStageService(pool);
  const authorize = async (request: FastifyRequest, permission: 'work.read' | 'work.update') => {
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    const authorization = await app.authorizationService.resolve(session);
    return { session, authorization, allowed: Boolean(authorization && hasLawPermission(authorization, permission)) };
  };
  app.get<{ Params: { spaceId: string; workItemId: string } }>('/workspaces/:spaceId/work-items/:workItemId/model-stage', { schema: { params } }, async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    const { session, authorization, allowed } = await authorize(request, 'work.read');
    if (!allowed || !authorization) return reply.code(403).send({ error: 'permission_denied' });
    try { return await service.get(session, authorization.role, request.params.spaceId, request.params.workItemId); }
    catch (error) { if (error instanceof TaskStageNotFoundError) return reply.code(404).send({ error: 'model_stage_not_found' }); throw error; }
  });
  app.post<{ Params: { spaceId: string; workItemId: string }; Body: { direction?: 'next' | 'previous'; toPosition?: number } }>('/workspaces/:spaceId/work-items/:workItemId/model-stage', {
    schema: { params, body: { type: 'object', additionalProperties: false, minProperties: 1, maxProperties: 1, properties: {
      direction: { type: 'string', enum: ['next', 'previous'] }, toPosition: { type: 'integer', minimum: 1, maximum: 20 } } } },
  }, async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    const { session, authorization, allowed } = await authorize(request, 'work.update');
    if (!allowed || !authorization) return reply.code(403).send({ error: 'permission_denied' });
    try {
      return await service.move(session, authorization.role, request.params.spaceId, request.params.workItemId,
        request.body.toPosition !== undefined ? { toPosition: request.body.toPosition } : { direction: request.body.direction ?? 'next' },
        hasLawPermission(authorization, 'work.assign'));
    } catch (error) {
      if (error instanceof TaskStageNotFoundError) return reply.code(404).send({ error: 'model_stage_not_found' });
      if (error instanceof TaskStageNotAllowedError) return reply.code(403).send({ error: 'permission_denied' });
      if (error instanceof TaskStageBoundaryError) return reply.code(409).send({ error: 'model_stage_boundary' });
      throw error;
    }
  });
}
