import { randomUUID } from 'node:crypto';
import type { Pool, PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import {
  initialTaskCatalogPreset,
  lawTaskCatalogSchema,
  lawTaskTypeDefaultAssigneeSchema,
  type LawFieldCondition,
  type LawFieldMoment,
  type LawTaskCustomField,
  type LawTaskType,
} from '@fokus/contracts';
import type { LawSession } from '@fokus/auth';
import { hasLawPermission } from './authorization.js';

type SpaceRow = RowDataPacket & { status: 'active' | 'archived' };
type TaskTypeRow = RowDataPacket & {
  id: string;
  code: string;
  name: string;
  workflowId: string;
  defaultAssignmentMode: LawTaskType['defaultAssignmentMode'];
  defaultAssigneeSubject: string | null;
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
export class TaskTypeNotFoundError extends Error {}
export class InvalidDefaultAssigneeError extends Error {}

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
        t.default_assignment_mode AS defaultAssignmentMode,
        CASE WHEN EXISTS (
          SELECT 1 FROM law_user_unit_roles AS r
          JOIN law_user_unit_assignments AS a ON a.issuer = r.issuer AND a.subject = r.subject
            AND a.organization_id = r.organization_id AND a.unit_id = r.unit_id AND a.status = 'active'
          WHERE r.issuer = t.default_assignee_issuer AND r.subject = t.default_assignee_subject
            AND r.organization_id = t.organization_id AND r.unit_id = t.unit_id AND r.status = 'active'
        ) THEN t.default_assignee_subject END AS defaultAssigneeSubject
      FROM law_work_item_types AS t
      WHERE t.organization_id = ? AND t.unit_id = ? AND t.space_id = ?
        AND t.code NOT IN ('expedition', 'determination') AND t.status = 'active'
      ORDER BY t.code
    `, [session.tenant.organizationId, session.tenant.unitId, spaceId]);
    const [fieldRows] = await this.pool.execute<Array<RowDataPacket & {
      itemTypeId: string; id: string; code: string; name: string; fieldType: string; isRequired: number;
      definitionJson: string | { options?: Array<{ code: string; label: string }>; moment?: LawFieldMoment; visibleWhen?: LawFieldCondition | null } | null;
    }>>(`
      SELECT link.item_type_id AS itemTypeId, def.field_id AS id, def.code, def.name, def.field_type AS fieldType,
        def.is_required AS isRequired, def.definition_json AS definitionJson
      FROM law_custom_field_item_types AS link
      JOIN law_custom_field_definitions AS def ON def.organization_id = link.organization_id AND def.unit_id = link.unit_id
        AND def.space_id = link.space_id AND def.field_id = link.field_id
      WHERE link.organization_id = ? AND link.unit_id = ? AND link.space_id = ? AND def.status = 'active'
      ORDER BY def.code
    `, [session.tenant.organizationId, session.tenant.unitId, spaceId]);
    const taskTypes = types.map((type) => ({
      organizationId: session.tenant.organizationId,
      unitId: session.tenant.unitId,
      spaceId,
      ...type,
      customFields: fieldRows.filter((field) => field.itemTypeId === type.id).map((field) => {
        const json = typeof field.definitionJson === 'string' ? JSON.parse(field.definitionJson) : (field.definitionJson ?? {});
        return {
          id: field.id, code: field.code, name: field.name, fieldType: field.fieldType as LawTaskCustomField['fieldType'],
          isRequired: Boolean(field.isRequired), moment: json.moment ?? 'create', visibleWhen: json.visibleWhen ?? null,
          options: json.options ?? [],
        };
      }),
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
        WHERE tr.organization_id = ? AND tr.unit_id = ? AND tr.space_id = ? AND tr.workflow_id = ? AND tr.valid_to IS NULL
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

  async setDefaultAssignee(session: LawSession, spaceId: string, typeId: string, assigneeSubject: string | null): Promise<void> {
    const { organizationId, unitId } = session.tenant;
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const [types] = await connection.execute<RowDataPacket[]>(`
        SELECT t.item_type_id, t.default_assignee_subject AS previousSubject FROM law_work_item_types AS t
        JOIN law_work_spaces AS s ON s.organization_id = t.organization_id AND s.unit_id = t.unit_id
          AND s.space_id = t.space_id AND s.status = 'active'
        WHERE t.organization_id = ? AND t.unit_id = ? AND t.space_id = ? AND t.item_type_id = ? AND t.status = 'active'
        LIMIT 1 FOR UPDATE
      `, [organizationId, unitId, spaceId, typeId]);
      if (types.length !== 1) throw new TaskTypeNotFoundError();

      if (assigneeSubject !== null) {
        const [members] = await connection.execute<RowDataPacket[]>(`
          SELECT r.subject FROM law_user_unit_roles AS r
          JOIN law_user_unit_assignments AS a ON a.issuer = r.issuer AND a.subject = r.subject
            AND a.organization_id = r.organization_id AND a.unit_id = r.unit_id AND a.status = 'active'
          WHERE r.issuer = ? AND r.subject = ? AND r.organization_id = ? AND r.unit_id = ? AND r.status = 'active'
          LIMIT 1 FOR SHARE
        `, [session.issuer, assigneeSubject, organizationId, unitId]);
        if (members.length !== 1) throw new InvalidDefaultAssigneeError();
      }

      await connection.execute(`
        UPDATE law_work_item_types SET default_assignee_issuer = ?, default_assignee_subject = ?
        WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND item_type_id = ?
      `, [assigneeSubject === null ? null : session.issuer, assigneeSubject, organizationId, unitId, spaceId, typeId]);
      await this.recordAudit(connection, session, 'work.task_type.default_assignee.changed', typeId, {
        spaceId, assigneeSubject, previousAssigneeSubject: types[0]!.previousSubject ?? null,
      }, 'work_item_type');
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  private async recordAudit(
    connection: PoolConnection,
    session: LawSession,
    actionCode: string,
    resourceId: string,
    eventData: Readonly<Record<string, unknown>>,
    resourceType: 'work_space' | 'work_item_type' = 'work_space',
  ): Promise<void> {
    const [result] = await connection.execute<ResultSetHeader>(`
      INSERT INTO law_audit_events
        (event_id, organization_id, unit_id, actor_issuer, actor_subject, action_code, resource_type, resource_id, event_data)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [
      randomUUID(), session.tenant.organizationId, session.tenant.unitId, session.issuer, session.subject,
      actionCode, resourceType, resourceId, JSON.stringify(eventData),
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

  app.put<{ Params: { spaceId: string; typeId: string }; Body: { assigneeSubject: string | null } }>(
    '/workspaces/:spaceId/task-types/:typeId/default-assignee', {
      schema: {
        params: {
          type: 'object', additionalProperties: false, required: ['spaceId', 'typeId'],
          properties: {
            spaceId: { type: 'string', minLength: 1, maxLength: 64 },
            typeId: { type: 'string', minLength: 1, maxLength: 64 },
          },
        },
        body: lawTaskTypeDefaultAssigneeSchema,
        response: { 200: lawTaskCatalogSchema },
      },
    }, async (request, reply) => {
      const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
      const authorization = await app.authorizationService.resolve(session);
      reply.header('Cache-Control', 'no-store');
      if (!authorization || !hasLawPermission(authorization, 'work.catalog.manage')) {
        return reply.code(403).send({ error: 'permission_denied' });
      }
      const { spaceId, typeId } = request.params;
      try {
        await catalog.setDefaultAssignee(session, spaceId, typeId, request.body.assigneeSubject);
        return await catalog.read(session, spaceId);
      } catch (error) {
        if (error instanceof TaskTypeNotFoundError) return reply.code(404).send({ error: 'task_type_not_found' });
        if (error instanceof InvalidDefaultAssigneeError) return reply.code(422).send({ error: 'invalid_assignee' });
        throw error;
      }
    });
}
