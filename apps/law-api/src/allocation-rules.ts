import { randomUUID } from 'node:crypto';
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  lawAllocationRuleInputSchema,
  type LawAllocationRoleCode,
  type LawAllocationRule,
  type LawAllocationRuleChange,
  type LawAllocationRuleChangeAction,
  type LawAllocationRuleInput,
  type LawAllocationRuleList,
} from '@fokus/contracts';
import type { LawSession } from '@fokus/auth';
import { canReadProcessInScope, hasLawPermission, type LawRole, type ProcessAccess } from './authorization.js';

export class AllocationWorkspaceNotFoundError extends Error {}
export class AllocationRuleNotFoundError extends Error {}
export class InvalidAllocationRuleError extends Error {}
export class AllocationRuleConflictError extends Error {}

type Queryable = Pool | PoolConnection;

type RuleRow = RowDataPacket & {
  id: string; taskTypeId: string; taskTypeName: string; criterion: 'user' | 'role'; assigneeSubject: string | null;
  assigneeName: string | null; role: LawAllocationRoleCode | null; active: number; updatedAt: Date;
};

const toRule = (row: RuleRow): LawAllocationRule => ({
  id: row.id,
  taskType: { id: row.taskTypeId, name: row.taskTypeName },
  criterion: row.criterion,
  assignee: row.assigneeSubject ? { subject: row.assigneeSubject, displayName: row.assigneeName } : null,
  role: row.role,
  active: Boolean(row.active),
  updatedAt: row.updatedAt.toISOString(),
});

/**
 * Demand of each person: the tasks they hold that are not finished, including indications still
 * waiting for confirmation. A subquery with the columns subject and open_tasks.
 */
export function openTaskDemand(session: LawSession): { sql: string; values: string[] } {
  return {
    sql: `SELECT wi.assignee_subject AS subject, COUNT(*) AS open_tasks FROM law_work_items AS wi
      JOIN law_work_item_types AS t ON t.organization_id = wi.organization_id AND t.unit_id = wi.unit_id
        AND t.space_id = wi.space_id AND t.item_type_id = wi.item_type_id AND t.code NOT IN ('expedition', 'determination')
      JOIN law_workflow_states AS s ON s.organization_id = wi.organization_id AND s.unit_id = wi.unit_id
        AND s.space_id = wi.space_id AND s.workflow_id = wi.workflow_id AND s.state_id = wi.state_id AND s.is_terminal = FALSE
      WHERE wi.organization_id = ? AND wi.unit_id = ? AND wi.assignee_issuer = ?
      GROUP BY wi.assignee_subject`,
    values: [session.tenant.organizationId, session.tenant.unitId, session.issuer],
  };
}

/**
 * Who the configuration of a task type points to. Once the type has rules, only the
 * active one applies, so deactivating it really stops the indication. Types that never had a rule
 * keep using their default assignee. Undefined means nobody is indicated.
 */
async function indicatedByRule(connection: Queryable, session: LawSession, spaceId: string,
  taskTypeId: string): Promise<string[]> {
  const { organizationId, unitId } = session.tenant;
  const [rules] = await connection.execute<Array<RowDataPacket & {
    criterion: 'user' | 'role'; issuer: string | null; subject: string | null; role: LawAllocationRoleCode | null; active: number;
  }>>(`SELECT criterion, assignee_issuer AS issuer, assignee_subject AS subject, role_code AS role, active FROM law_allocation_rules
    WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND item_type_id = ? ORDER BY active DESC LIMIT 1`,
  [organizationId, unitId, spaceId, taskTypeId]);
  const rule = rules[0];
  if (!rule) {
    const [types] = await connection.execute<Array<RowDataPacket & { subject: string | null }>>(`SELECT default_assignee_subject AS subject
      FROM law_work_item_types WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND item_type_id = ?
        AND default_assignee_issuer = ? LIMIT 1`, [organizationId, unitId, spaceId, taskTypeId, session.issuer]);
    return types[0]?.subject ? [types[0].subject] : [];
  }
  if (!rule.active) return [];
  if (rule.criterion === 'user') return rule.issuer === session.issuer && rule.subject ? [rule.subject] : [];
  // Several people may hold the role: the one with fewest open tasks, then by identifier.
  const demand = openTaskDemand(session);
  const [candidates] = await connection.execute<Array<RowDataPacket & { subject: string }>>(`SELECT r.subject
    FROM law_user_unit_roles AS r
    JOIN law_user_unit_assignments AS a ON a.issuer = r.issuer AND a.subject = r.subject
      AND a.organization_id = r.organization_id AND a.unit_id = r.unit_id AND a.status = 'active'
    LEFT JOIN (${demand.sql}) AS demand ON demand.subject = r.subject
    WHERE r.organization_id = ? AND r.unit_id = ? AND r.issuer = ? AND r.status = 'active' AND EXISTS (SELECT 1 FROM law_user_unit_role_profiles AS p WHERE p.issuer = r.issuer AND p.subject = r.subject AND p.organization_id = r.organization_id AND p.unit_id = r.unit_id AND p.role_code = ?)
    ORDER BY COALESCE(demand.open_tasks, 0), r.subject`,
  [...demand.values, organizationId, unitId, session.issuer, rule.role]);
  return candidates.map((candidate) => candidate.subject);
}

/**
 * Who the allocation rules of a task type indicate. A person whose membership or role is no longer
 * active, or who may not read the process, is not indicated.
 */
export async function resolveRuleAssignee(connection: Queryable, session: LawSession, spaceId: string,
  taskTypeId: string, process: ProcessAccess & { processId: string }): Promise<string | undefined> {
  // The first of those indicated who is still a member and may read the process.
  for (const subject of await indicatedByRule(connection, session, spaceId, taskTypeId)) {
    const [members] = await connection.execute<Array<RowDataPacket & { role: LawRole }>>(`SELECT r.role_code AS role FROM law_user_unit_roles AS r
      JOIN law_user_unit_assignments AS a ON a.issuer = r.issuer AND a.subject = r.subject
        AND a.organization_id = r.organization_id AND a.unit_id = r.unit_id AND a.status = 'active'
      WHERE r.issuer = ? AND r.subject = ? AND r.organization_id = ? AND r.unit_id = ? AND r.status = 'active' LIMIT 1`,
    [session.issuer, subject, session.tenant.organizationId, session.tenant.unitId]);
    const member = members[0];
    if (member && await canReadProcessInScope(connection, process, { ...session, subject }, member.role)) return subject;
  }
  return undefined;
}

const isDuplicate = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && 'code' in error && error.code === 'ER_DUP_ENTRY';

export class AllocationRuleService {
  constructor(private readonly pool: Pool) {}

  async list(session: LawSession, spaceId: string): Promise<LawAllocationRuleList> {
    await this.requireWorkspace(this.pool, session, spaceId);
    const { organizationId, unitId } = session.tenant;
    const [types] = await this.pool.execute<Array<RowDataPacket & { id: string; name: string }>>(`SELECT item_type_id AS id, name
      FROM law_work_item_types WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND code NOT IN ('expedition', 'determination') AND status = 'active'
      ORDER BY name`, [organizationId, unitId, spaceId]);
    const rules = await this.select(this.pool, session, spaceId);
    return { taskTypes: types.map(({ id, name }) => ({ id, name })), rules };
  }

  async create(session: LawSession, spaceId: string, input: LawAllocationRuleInput): Promise<LawAllocationRule> {
    const id = randomUUID();
    return this.change(session, spaceId, id, 'created', async (connection) => {
      const target = await this.validate(connection, session, spaceId, input);
      await connection.execute(`INSERT INTO law_allocation_rules
        (organization_id, unit_id, space_id, rule_id, item_type_id, criterion, assignee_issuer, assignee_subject, role_code)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [session.tenant.organizationId, session.tenant.unitId, spaceId, id, input.taskTypeId, input.criterion, ...target]);
    });
  }

  async update(session: LawSession, spaceId: string, ruleId: string, input: LawAllocationRuleInput): Promise<LawAllocationRule> {
    return this.change(session, spaceId, ruleId, 'updated', async (connection) => {
      const current = await this.lock(connection, session, spaceId, ruleId);
      if (current.criterion === 'user' && current.issuer !== session.issuer) throw new InvalidAllocationRuleError();
      const target = await this.validate(connection, session, spaceId, input);
      await connection.execute(`UPDATE law_allocation_rules SET item_type_id = ?, criterion = ?,
        assignee_issuer = ?, assignee_subject = ?, role_code = ?
        WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND rule_id = ?`,
      [input.taskTypeId, input.criterion, ...target, session.tenant.organizationId, session.tenant.unitId, spaceId, ruleId]);
    });
  }

  async setActive(session: LawSession, spaceId: string, ruleId: string, active: boolean): Promise<LawAllocationRule> {
    return this.change(session, spaceId, ruleId, active ? 'activated' : 'deactivated', async (connection) => {
      await this.lock(connection, session, spaceId, ruleId);
      await connection.execute(`UPDATE law_allocation_rules SET active = ?
        WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND rule_id = ?`,
      [active, session.tenant.organizationId, session.tenant.unitId, spaceId, ruleId]);
    });
  }

  /** The history of a rule is its audit trail, newest first. */
  async history(session: LawSession, spaceId: string, ruleId: string): Promise<LawAllocationRuleChange[]> {
    await this.requireWorkspace(this.pool, session, spaceId);
    if (!(await this.select(this.pool, session, spaceId, ruleId)).length) throw new AllocationRuleNotFoundError();
    const { organizationId, unitId } = session.tenant;
    const [events] = await this.pool.execute<Array<RowDataPacket & {
      action: string; actorSubject: string; actorName: string | null; data: unknown; occurredAt: Date;
    }>>(`SELECT e.action_code AS action, e.actor_subject AS actorSubject, a.display_name AS actorName,
        e.event_data AS data, e.occurred_at AS occurredAt
      FROM law_audit_events AS e
      LEFT JOIN law_user_unit_assignments AS a ON a.issuer = e.actor_issuer AND a.subject = e.actor_subject
        AND a.organization_id = e.organization_id AND a.unit_id = e.unit_id
      WHERE e.organization_id = ? AND e.unit_id = ? AND e.resource_type = 'allocation_rule' AND e.resource_id = ?
      ORDER BY e.occurred_at DESC, e.event_id`, [organizationId, unitId, ruleId]);
    return events.map((event) => {
      const data = (typeof event.data === 'string' ? JSON.parse(event.data) : event.data) as LawAllocationRuleChange['rule'];
      return {
        action: event.action.split('.').at(-1) as LawAllocationRuleChangeAction,
        actor: { subject: event.actorSubject, displayName: event.actorName },
        occurredAt: event.occurredAt.toISOString(),
        rule: { criterion: data.criterion, assigneeSubject: data.assigneeSubject, role: data.role, active: data.active },
      };
    });
  }

  private async change(session: LawSession, spaceId: string, ruleId: string, action: LawAllocationRuleChangeAction,
    operation: (connection: PoolConnection) => Promise<void>): Promise<LawAllocationRule> {
    const { organizationId, unitId } = session.tenant;
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      await this.requireWorkspace(connection, session, spaceId);
      await operation(connection);
      const rule = (await this.select(connection, session, spaceId, ruleId))[0];
      if (!rule) throw new AllocationRuleNotFoundError();
      await connection.execute(`INSERT INTO law_audit_events
        (event_id, organization_id, unit_id, actor_issuer, actor_subject, action_code, resource_type, resource_id, event_data)
        VALUES (?, ?, ?, ?, ?, ?, 'allocation_rule', ?, ?)`,
      [randomUUID(), organizationId, unitId, session.issuer, session.subject, `work.allocation_rule.${action}`, ruleId,
        JSON.stringify({ spaceId, taskTypeId: rule.taskType.id, criterion: rule.criterion,
          assigneeSubject: rule.assignee?.subject ?? null, role: rule.role, active: rule.active })]);
      await connection.commit();
      return rule;
    } catch (error) {
      await connection.rollback();
      if (isDuplicate(error)) throw new AllocationRuleConflictError();
      throw error;
    } finally {
      connection.release();
    }
  }

  /** Returns the target columns: issuer, subject and role. */
  private async validate(connection: PoolConnection, session: LawSession, spaceId: string,
    input: LawAllocationRuleInput): Promise<[string | null, string | null, string | null]> {
    const { organizationId, unitId } = session.tenant;
    const [types] = await connection.execute<RowDataPacket[]>(`SELECT item_type_id FROM law_work_item_types
      WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND item_type_id = ? AND code NOT IN ('expedition', 'determination') AND status = 'active' LIMIT 1`,
    [organizationId, unitId, spaceId, input.taskTypeId]);
    if (!types.length) throw new InvalidAllocationRuleError();
    if (input.criterion === 'role') {
      if (!input.role || input.assigneeSubject) throw new InvalidAllocationRuleError();
      return [null, null, input.role];
    }
    if (!input.assigneeSubject || input.role) throw new InvalidAllocationRuleError();
    const [members] = await connection.execute<RowDataPacket[]>(`SELECT r.subject FROM law_user_unit_roles AS r
      JOIN law_user_unit_assignments AS a ON a.issuer = r.issuer AND a.subject = r.subject
        AND a.organization_id = r.organization_id AND a.unit_id = r.unit_id AND a.status = 'active'
      WHERE r.issuer = ? AND r.subject = ? AND r.organization_id = ? AND r.unit_id = ? AND r.status = 'active' LIMIT 1`,
    [session.issuer, input.assigneeSubject, organizationId, unitId]);
    if (!members.length) throw new InvalidAllocationRuleError();
    return [session.issuer, input.assigneeSubject, null];
  }

  private async lock(connection: PoolConnection, session: LawSession, spaceId: string, ruleId: string): Promise<{ criterion: 'user' | 'role'; issuer: string | null }> {
    const [rows] = await connection.execute<Array<RowDataPacket & { criterion: 'user' | 'role'; issuer: string | null }>>(`SELECT criterion, assignee_issuer AS issuer FROM law_allocation_rules
      WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND rule_id = ? FOR UPDATE`,
    [session.tenant.organizationId, session.tenant.unitId, spaceId, ruleId]);
    if (!rows.length) throw new AllocationRuleNotFoundError();
    return rows[0]!;
  }

  private async select(connection: Queryable, session: LawSession, spaceId: string, ruleId?: string): Promise<LawAllocationRule[]> {
    const [rows] = await connection.execute<RuleRow[]>(`SELECT ar.rule_id AS id, ar.item_type_id AS taskTypeId, t.name AS taskTypeName,
        ar.criterion, ar.assignee_subject AS assigneeSubject, a.display_name AS assigneeName, ar.role_code AS role,
        ar.active, ar.updated_at AS updatedAt
      FROM law_allocation_rules AS ar
      JOIN law_work_item_types AS t ON t.organization_id = ar.organization_id AND t.unit_id = ar.unit_id
        AND t.space_id = ar.space_id AND t.item_type_id = ar.item_type_id
      LEFT JOIN law_user_unit_assignments AS a ON a.issuer = ar.assignee_issuer AND a.subject = ar.assignee_subject
        AND a.organization_id = ar.organization_id AND a.unit_id = ar.unit_id
      WHERE ar.organization_id = ? AND ar.unit_id = ? AND ar.space_id = ?${ruleId ? ' AND ar.rule_id = ?' : ''}
      ORDER BY ar.active DESC, t.name, ar.created_at, ar.rule_id`,
    [session.tenant.organizationId, session.tenant.unitId, spaceId, ...(ruleId ? [ruleId] : [])]);
    return rows.map(toRule);
  }

  private async requireWorkspace(connection: Queryable, session: LawSession, spaceId: string): Promise<void> {
    const [rows] = await connection.execute<RowDataPacket[]>(`SELECT space_id FROM law_work_spaces
      WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND status = 'active' LIMIT 1`,
    [session.tenant.organizationId, session.tenant.unitId, spaceId]);
    if (!rows.length) throw new AllocationWorkspaceNotFoundError();
  }
}

const identifier = { type: 'string', minLength: 1, maxLength: 64 } as const;
const spaceParams = { type: 'object', additionalProperties: false, required: ['spaceId'], properties: { spaceId: identifier } } as const;
const ruleParams = {
  type: 'object', additionalProperties: false, required: ['spaceId', 'ruleId'], properties: { spaceId: identifier, ruleId: identifier },
} as const;

export function registerAllocationRuleRoutes(app: FastifyInstance, pool: Pool, service = new AllocationRuleService(pool)): void {
  /** The rules screen belongs to the lead and the administrator, the profiles that manage the work catalog. */
  const run = async (request: FastifyRequest, reply: FastifyReply, status: number,
    action: (session: LawSession) => Promise<unknown>) => {
    reply.header('Cache-Control', 'no-store');
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    const authorization = await app.authorizationService.resolve(session);
    if (!authorization || !hasLawPermission(authorization, 'work.catalog.manage')) {
      return reply.code(403).send({ error: 'permission_denied' });
    }
    try {
      return reply.code(status).send(await action(session));
    } catch (error) {
      if (error instanceof AllocationWorkspaceNotFoundError) return reply.code(404).send({ error: 'workspace_not_found' });
      if (error instanceof AllocationRuleNotFoundError) return reply.code(404).send({ error: 'allocation_rule_not_found' });
      if (error instanceof InvalidAllocationRuleError) return reply.code(422).send({ error: 'invalid_allocation_rule' });
      if (error instanceof AllocationRuleConflictError) return reply.code(409).send({ error: 'allocation_rule_already_active' });
      throw error;
    }
  };

  app.get<{ Params: { spaceId: string } }>('/workspaces/:spaceId/allocation-rules', { schema: { params: spaceParams } },
    (request, reply) => run(request, reply, 200, (session) => service.list(session, request.params.spaceId)));
  app.post<{ Params: { spaceId: string }; Body: LawAllocationRuleInput }>('/workspaces/:spaceId/allocation-rules',
    { schema: { params: spaceParams, body: lawAllocationRuleInputSchema } },
    (request, reply) => run(request, reply, 201, (session) => service.create(session, request.params.spaceId, request.body)));
  app.put<{ Params: { spaceId: string; ruleId: string }; Body: LawAllocationRuleInput }>('/workspaces/:spaceId/allocation-rules/:ruleId',
    { schema: { params: ruleParams, body: lawAllocationRuleInputSchema } },
    (request, reply) => run(request, reply, 200, (session) => service.update(session, request.params.spaceId, request.params.ruleId, request.body)));
  app.put<{ Params: { spaceId: string; ruleId: string }; Body: { active: boolean } }>('/workspaces/:spaceId/allocation-rules/:ruleId/status',
    { schema: { params: ruleParams, body: { type: 'object', additionalProperties: false, required: ['active'], properties: { active: { type: 'boolean' } } } } },
    (request, reply) => run(request, reply, 200, (session) => service.setActive(session, request.params.spaceId, request.params.ruleId, request.body.active)));
  app.get<{ Params: { spaceId: string; ruleId: string } }>('/workspaces/:spaceId/allocation-rules/:ruleId/history', { schema: { params: ruleParams } },
    (request, reply) => run(request, reply, 200, (session) => service.history(session, request.params.spaceId, request.params.ruleId)));
}
