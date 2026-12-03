import { randomUUID } from 'node:crypto';
import type { Pool, PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { initialTaskCatalogPreset, lawTaskCatalogSchema, type LawTaskType } from '@fokus/contracts';
import type { LawSession } from '@fokus/auth';
import { hasLawPermission } from './authorization.js';

type SpaceRow = RowDataPacket & { status: 'active' | 'archived' };
type TaskTypeRow = RowDataPacket & {
  id: string;
  code: string;
  name: string;
  workflowId: string;
  defaultAssignmentMode: LawTaskType['defaultAssignmentMode'];
};
type StageRow = RowDataPacket & {
  id: string;
  code: string;
  name: string;
  category: 'open' | 'active' | 'completed' | 'cancelled';
  position: number;
  terminal: number;
};
type TransitionRow = RowDataPacket & { code: string; fromStageId: string; toStageId: string; name: string };

export class WorkSpaceNotFoundError extends Error {}
export class TaskCatalogAlreadyInitializedError extends Error {}

export class TaskCatalogService {
  constructor(private readonly pool: Pool) {}

  async initialize(session: LawSession, spaceId: string): Promise<void> {
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const [spaces] = await connection.execute<SpaceRow[]>(`
        SELECT status FROM law_work_spaces
        WHERE organization_id = ? AND unit_id = ? AND space_id = ?
        LIMIT 1 FOR UPDATE
      `, [session.tenant.organizationId, session.tenant.unitId, spaceId]);
      if (spaces[0]?.status !== 'active') throw new WorkSpaceNotFoundError();

      const [existing] = await connection.execute<RowDataPacket[]>(`
        SELECT item_type_id FROM law_work_item_types
        WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND code = 'task'
        LIMIT 1
      `, [session.tenant.organizationId, session.tenant.unitId, spaceId]);
      if (existing.length) throw new TaskCatalogAlreadyInitializedError();

      const [workflowRows] = await connection.execute<RowDataPacket[]>(`
        SELECT workflow_id FROM law_workflows
        WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND code = ?
        LIMIT 1
      `, [session.tenant.organizationId, session.tenant.unitId, spaceId, initialTaskCatalogPreset.workflow.code]);
      if (workflowRows.length) throw new TaskCatalogAlreadyInitializedError();

      const workflowId = randomUUID();
      await connection.execute(`INSERT INTO law_workflows
        (organization_id, unit_id, space_id, workflow_id, code, name)
        VALUES (?, ?, ?, ?, ?, ?)`, [
        session.tenant.organizationId, session.tenant.unitId, spaceId, workflowId,
        initialTaskCatalogPreset.workflow.code, initialTaskCatalogPreset.workflow.name,
      ]);

      const stateIds = new Map<string, string>();
      for (const [position, stage] of initialTaskCatalogPreset.workflow.stages.entries()) {
        const stateId = randomUUID();
        stateIds.set(stage.code, stateId);
        await connection.execute(`INSERT INTO law_workflow_states
          (organization_id, unit_id, space_id, workflow_id, state_id, code, name, category, position, is_terminal)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [
          session.tenant.organizationId, session.tenant.unitId, spaceId, workflowId, stateId,
          stage.code, stage.name, stage.category, position + 1, stage.terminal,
        ]);
      }

      for (const transition of initialTaskCatalogPreset.workflow.transitions) {
        const fromStageId = stateIds.get(transition.fromStageCode);
        const toStageId = stateIds.get(transition.toStageCode);
        if (!fromStageId || !toStageId) throw new Error('Task workflow preset references an unknown stage.');
        await connection.execute(`INSERT INTO law_workflow_transitions
          (organization_id, unit_id, space_id, workflow_id, transition_id, from_state_id, to_state_id, code, name)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, [
          session.tenant.organizationId, session.tenant.unitId, spaceId, workflowId, randomUUID(),
          fromStageId, toStageId, transition.code, transition.name,
        ]);
      }

      for (const type of initialTaskCatalogPreset.types) {
        if (type.workflowCode !== initialTaskCatalogPreset.workflow.code) throw new Error('Task type preset references an unknown workflow.');
        await connection.execute(`INSERT INTO law_work_item_types
          (organization_id, unit_id, space_id, item_type_id, workflow_id, code, name,
           requires_assignee, requires_due_date, default_assignment_mode, completion_policy)
          VALUES (?, ?, ?, ?, ?, ?, ?, TRUE, TRUE, ?, 'manual')`, [
          session.tenant.organizationId, session.tenant.unitId, spaceId, randomUUID(), workflowId,
          type.code, type.name, type.defaultAssignmentMode,
        ]);
      }

      await this.recordAudit(connection, session, 'work.task_catalog.initialized', spaceId, {
        version: initialTaskCatalogPreset.version,
        typeCodes: initialTaskCatalogPreset.types.map((type) => type.code),
        workflowCode: initialTaskCatalogPreset.workflow.code,
      });
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  async read(session: LawSession, spaceId: string): Promise<{
    workflow: null | {
      id: string;
      code: string;
      name: string;
      stages: readonly { id: string; code: string; name: string; category: string; position: number; terminal: boolean }[];
      transitions: readonly { code: string; fromStageId: string; toStageId: string; name: string }[];
    };
    taskTypes: readonly LawTaskType[];
  }> {
    const [spaces] = await this.pool.execute<SpaceRow[]>(`
      SELECT status FROM law_work_spaces
      WHERE organization_id = ? AND unit_id = ? AND space_id = ?
      LIMIT 1
    `, [session.tenant.organizationId, session.tenant.unitId, spaceId]);
    if (spaces[0]?.status !== 'active') throw new WorkSpaceNotFoundError();

    const [types] = await this.pool.execute<TaskTypeRow[]>(`
      SELECT t.item_type_id AS id, t.code, t.name, t.workflow_id AS workflowId,
        t.default_assignment_mode AS defaultAssignmentMode
      FROM law_work_item_types AS t
      WHERE t.organization_id = ? AND t.unit_id = ? AND t.space_id = ?
        AND t.code = 'task' AND t.status = 'active'
      ORDER BY t.code
    `, [session.tenant.organizationId, session.tenant.unitId, spaceId]);
    const taskTypes = types.map((type) => ({
      organizationId: session.tenant.organizationId,
      unitId: session.tenant.unitId,
      spaceId,
      ...type,
    }));
    const firstType = types[0];
    if (!firstType) return { workflow: null, taskTypes };

    const [workflowRows] = await this.pool.execute<Array<RowDataPacket & { id: string; code: string; name: string }>>(`
      SELECT workflow_id AS id, code, name FROM law_workflows
      WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND workflow_id = ? AND status = 'active'
      LIMIT 1
    `, [session.tenant.organizationId, session.tenant.unitId, spaceId, firstType.workflowId]);
    const workflow = workflowRows[0];
    if (!workflow) return { workflow: null, taskTypes };

    const scope = [session.tenant.organizationId, session.tenant.unitId, spaceId, firstType.workflowId] as const;
    const [[stages], [transitions]] = await Promise.all([
      this.pool.execute<StageRow[]>(`
        SELECT state_id AS id, code, name, category, position, is_terminal AS terminal
        FROM law_workflow_states WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND workflow_id = ?
        ORDER BY position
      `, [...scope]),
      this.pool.execute<TransitionRow[]>(`
        SELECT tr.code, tr.from_state_id AS fromStageId, tr.to_state_id AS toStageId, tr.name
        FROM law_workflow_transitions AS tr
        WHERE tr.organization_id = ? AND tr.unit_id = ? AND tr.space_id = ? AND tr.workflow_id = ?
        ORDER BY tr.code
      `, [...scope]),
    ]);
    return {
      workflow: {
        ...workflow,
        stages: stages.map((stage) => ({ ...stage, terminal: Boolean(stage.terminal) })),
        transitions,
      },
      taskTypes,
    };
  }

  private async recordAudit(
    connection: PoolConnection,
    session: LawSession,
    actionCode: string,
    resourceId: string,
    eventData: Readonly<Record<string, unknown>>,
  ): Promise<void> {
    const [result] = await connection.execute<ResultSetHeader>(`
      INSERT INTO law_audit_events
        (event_id, organization_id, unit_id, actor_issuer, actor_subject, action_code, resource_type, resource_id, event_data)
      VALUES (?, ?, ?, ?, ?, ?, 'work_space', ?, ?)
    `, [
      randomUUID(), session.tenant.organizationId, session.tenant.unitId, session.issuer, session.subject,
      actionCode, resourceId, JSON.stringify(eventData),
    ]);
    if (result.affectedRows !== 1) throw new Error('Task catalog audit event was not recorded.');
  }
}

export function registerTaskCatalogRoutes(app: FastifyInstance, pool: Pool): void {
  const catalog = new TaskCatalogService(pool);
  const workspaceParams = {
    type: 'object', additionalProperties: false, required: ['spaceId'],
    properties: { spaceId: { type: 'string', minLength: 1, maxLength: 64 } },
  } as const;

  app.get<{ Params: { spaceId: string } }>('/workspaces/:spaceId/task-catalog', {
    schema: { params: workspaceParams, response: { 200: lawTaskCatalogSchema } },
  }, async (request, reply) => {
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    const authorization = await app.authorizationService.resolve(session);
    if (!authorization || !hasLawPermission(authorization, 'work.read')) {
      return reply.header('Cache-Control', 'no-store').code(403).send({ error: 'permission_denied' });
    }
    try {
      const result = await catalog.read(session, request.params.spaceId);
      reply.header('Cache-Control', 'no-store');
      return result;
    } catch (error) {
      if (error instanceof WorkSpaceNotFoundError) return reply.header('Cache-Control', 'no-store').code(404).send({ error: 'workspace_not_found' });
      throw error;
    }
  });

  app.post<{ Params: { spaceId: string } }>('/workspaces/:spaceId/task-catalog/initialize', {
    schema: { params: workspaceParams, response: { 201: lawTaskCatalogSchema } },
  }, async (request, reply) => {
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    const authorization = await app.authorizationService.resolve(session);
    if (!authorization || !hasLawPermission(authorization, 'work.catalog.manage')) {
      return reply.header('Cache-Control', 'no-store').code(403).send({ error: 'permission_denied' });
    }
    try {
      await catalog.initialize(session, request.params.spaceId);
      const result = await catalog.read(session, request.params.spaceId);
      reply.header('Cache-Control', 'no-store');
      return reply.code(201).send(result);
    } catch (error) {
      if (error instanceof WorkSpaceNotFoundError) return reply.header('Cache-Control', 'no-store').code(404).send({ error: 'workspace_not_found' });
      if (error instanceof TaskCatalogAlreadyInitializedError) return reply.header('Cache-Control', 'no-store').code(409).send({ error: 'task_catalog_already_initialized' });
      throw error;
    }
  });
}
