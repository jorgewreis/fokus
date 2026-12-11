import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import {
  lawAllocationRequestSchema,
  type LawAllocationDraw,
  type LawAllocationMode,
  type LawAllocationOrigin,
  type LawAllocationResult,
} from '@fokus/contracts';
import type { LawSession } from '@fokus/auth';
import { openTaskDemand, resolveRuleAssignee } from './allocation-rules.js';
import { absentSubjectsOn, calendarDayOf } from './unit-calendar.js';
import {
  canReadProcessInScope,
  hasLawPermission,
  type AuthorizationSnapshot,
  type LawRole,
  type ProcessAccess,
} from './authorization.js';

export class AllocationItemNotFoundError extends Error {}
export class AllocationNotAllowedError extends Error {}
export class AllocationPolicyError extends Error {}
export class AlreadyAllocatedError extends Error {}
export class NoAllocationCandidateError extends Error {}

export type LotteryCandidate = { subject: string; openTasks: number };
type ScopedProcess = ProcessAccess & { processId: string };

/**
 * self_claim: vaga sempre; outro responsável só com allowSelfClaimWhenAllocated (REI-671);
 * quem já é o responsável não assume de novo.
 */
export function canSelfClaimAllocated(
  task: { assigneeSubject: string | null; allowSelfClaimWhenAllocated: boolean | number },
  actorSubject: string,
): boolean {
  const assignee = task.assigneeSubject;
  if (assignee === null) return true;
  if (assignee === actorSubject) return false;
  return Boolean(task.allowSelfClaimWhenAllocated);
}

/**
 * Draws among the candidates with the fewest open tasks. The same seed and candidates always give
 * the same winner, so an audit can repeat a draw from what was recorded.
 */
export function drawByDemand(candidates: readonly LotteryCandidate[], seed: string): string | undefined {
  if (!candidates.length) return undefined;
  const lowest = Math.min(...candidates.map((candidate) => candidate.openTasks));
  const tied = candidates.filter((candidate) => candidate.openTasks === lowest)
    .map((candidate) => candidate.subject)
    .sort((left, right) => (left < right ? -1 : left > right ? 1 : 0));
  const digest = createHash('sha256').update(seed).digest('hex');
  return tied[Number(BigInt(`0x${digest}`) % BigInt(tied.length))];
}

/** Active servers of the unit who may read the process, each with the number of open tasks held. */
async function lotteryCandidates(connection: PoolConnection, session: LawSession,
  process: ScopedProcess): Promise<LotteryCandidate[]> {
  const { organizationId, unitId } = session.tenant;
  const demand = openTaskDemand(session);
  const [rows] = await connection.execute<Array<RowDataPacket & { subject: string; openTasks: number | string }>>(`SELECT r.subject,
      COALESCE(demand.open_tasks, 0) AS openTasks
    FROM law_user_unit_roles AS r
    JOIN law_user_unit_assignments AS a ON a.issuer = r.issuer AND a.subject = r.subject
      AND a.organization_id = r.organization_id AND a.unit_id = r.unit_id AND a.status = 'active'
    LEFT JOIN (${demand.sql}) AS demand ON demand.subject = r.subject
    WHERE r.organization_id = ? AND r.unit_id = ? AND r.issuer = ? AND r.status = 'active' AND EXISTS (SELECT 1 FROM law_user_unit_role_profiles AS p WHERE p.issuer = r.issuer AND p.subject = r.subject AND p.organization_id = r.organization_id AND p.unit_id = r.unit_id AND p.role_code = 'server')
    ORDER BY r.subject`, [...demand.values, organizationId, unitId, session.issuer]);
  const candidates: LotteryCandidate[] = [];
  // Quem está afastado hoje não entra no sorteio (REI-718).
  const absent = await absentSubjectsOn(connection, session.tenant, calendarDayOf(new Date()));
  // One at a time: a transaction connection runs a single query at once.
  for (const row of rows) {
    if (absent.has(row.subject)) continue;
    if (!await canReadProcessInScope(connection, process, { ...session, subject: row.subject }, 'server')) continue;
    candidates.push({ subject: row.subject, openTasks: Number(row.openTasks) });
  }
  return candidates;
}

export async function drawLottery(connection: PoolConnection, session: LawSession,
  process: ScopedProcess): Promise<{ subject: string; draw: LawAllocationDraw } | undefined> {
  const candidates = await lotteryCandidates(connection, session, process);
  const seed = randomBytes(16).toString('hex');
  const subject = drawByDemand(candidates, seed);
  return subject ? { subject, draw: { seed, candidates } } : undefined;
}

async function audit(connection: PoolConnection, session: LawSession, mode: LawAllocationMode, workItemId: string,
  data: Readonly<Record<string, unknown>>): Promise<void> {
  await connection.execute(`INSERT INTO law_audit_events
    (event_id, organization_id, unit_id, actor_issuer, actor_subject, action_code, resource_type, resource_id, event_data)
    VALUES (?, ?, ?, ?, ?, ?, 'work_item', ?, ?)`,
  [randomUUID(), session.tenant.organizationId, session.tenant.unitId, session.issuer, session.subject,
    `work.allocation.${mode}`, workItemId, JSON.stringify(data)]);
}

/** Replaces the assignee of a task already locked by the caller. Any earlier confirmation is discarded. */
async function writeAssignee(connection: PoolConnection, session: LawSession, spaceId: string, workItemId: string,
  subject: string | null, origin: LawAllocationOrigin | null): Promise<boolean> {
  const pending = origin === 'rule' || origin === 'lottery';
  await connection.execute(`UPDATE law_work_items SET assignee_issuer = ?, assignee_subject = ?, assignment_origin = ?,
    assignment_pending = ?, assignment_confirmed_at = NULL, assignment_confirmed_by_issuer = NULL, assignment_confirmed_by_subject = NULL
    WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND work_item_id = ?`,
  [subject ? session.issuer : null, subject, origin, pending,
    session.tenant.organizationId, session.tenant.unitId, spaceId, workItemId]);
  return pending;
}

/** Whoever starts or concludes a task that nobody holds becomes its assignee. */
export async function claimOnExecution(connection: PoolConnection, session: LawSession, spaceId: string,
  workItemId: string): Promise<void> {
  await writeAssignee(connection, session, spaceId, workItemId, session.subject, 'self_claim');
  await audit(connection, session, 'self_claim', workItemId,
    { spaceId, assigneeSubject: session.subject, previousSubject: null, trigger: 'stage_change' });
}

export class AllocationService {
  constructor(private readonly pool: Pool) {}

  async allocate(session: LawSession, authorization: AuthorizationSnapshot, spaceId: string, workItemId: string,
    mode: LawAllocationMode): Promise<LawAllocationResult> {
    // Claiming is executing one's own work; the other modes decide for somebody else.
    if (!hasLawPermission(authorization, mode === 'self_claim' ? 'work.update' : 'work.assign')) throw new AllocationNotAllowedError();
    const { policies } = authorization;
    if (!policies.assignment_changes_enabled) throw new AllocationPolicyError();
    if (mode !== 'self_claim' && authorization.substitute && !policies.substitute_assignment_enabled) throw new AllocationPolicyError();
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const task = await this.lockTask(connection, session, authorization.role, spaceId, workItemId);
      // Vacancy, pending indication (rule/lottery/open), or self_claim when the task allows reclaim (REI-671).
      const open = mode === 'self_claim'
        ? canSelfClaimAllocated(task, session.subject)
        : task.assigneeSubject === null || Boolean(task.pending);
      if (!open) throw new AlreadyAllocatedError();
      let subject: string | null = null;
      let origin: LawAllocationOrigin | null = null;
      let draw: LawAllocationDraw | undefined;
      if (mode === 'self_claim') {
        subject = session.subject;
        origin = 'self_claim';
      } else if (mode === 'rule') {
        subject = await resolveRuleAssignee(connection, session, spaceId, task.itemTypeId, task.process) ?? null;
        if (!subject) throw new NoAllocationCandidateError();
        origin = 'rule';
      } else if (mode === 'lottery') {
        const result = await drawLottery(connection, session, task.process);
        if (!result) throw new NoAllocationCandidateError();
        subject = result.subject;
        draw = result.draw;
        origin = 'lottery';
      }
      const pending = await writeAssignee(connection, session, spaceId, workItemId, subject, origin);
      await audit(connection, session, mode, workItemId,
        { spaceId, assigneeSubject: subject, previousSubject: task.assigneeSubject, ...(draw ? { draw } : {}) });
      await connection.commit();
      return { assigneeSubject: subject, origin, pending };
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  private async lockTask(connection: PoolConnection, session: LawSession, role: LawRole, spaceId: string, workItemId: string) {
    const [rows] = await connection.execute<Array<RowDataPacket & ScopedProcess & {
      itemTypeId: string; assigneeSubject: string | null; pending: number; terminal: number;
      allowSelfClaimWhenAllocated: number;
    }>>(`SELECT wi.item_type_id AS itemTypeId, wi.assignee_subject AS assigneeSubject, wi.assignment_pending AS pending,
        wi.allow_self_claim_when_allocated AS allowSelfClaimWhenAllocated,
        s.is_terminal AS terminal, p.process_id AS processId, p.confidentiality_level AS confidentialityLevel,
        p.created_by_issuer AS createdByIssuer, p.created_by_subject AS createdBySubject
      FROM law_work_items AS wi
      JOIN law_work_item_types AS t ON t.organization_id = wi.organization_id AND t.unit_id = wi.unit_id
        AND t.space_id = wi.space_id AND t.item_type_id = wi.item_type_id AND t.code NOT IN ('expedition', 'determination')
      JOIN law_workflow_states AS s ON s.organization_id = wi.organization_id AND s.unit_id = wi.unit_id
        AND s.space_id = wi.space_id AND s.workflow_id = wi.workflow_id AND s.state_id = wi.state_id
      LEFT JOIN law_work_items AS parent ON parent.organization_id = wi.organization_id AND parent.unit_id = wi.unit_id
        AND parent.space_id = wi.space_id AND parent.work_item_id = wi.parent_item_id
      JOIN law_processes AS p ON p.organization_id = wi.organization_id AND p.unit_id = wi.unit_id
        AND p.process_id = COALESCE(parent.process_id, wi.process_id)
      WHERE wi.organization_id = ? AND wi.unit_id = ? AND wi.space_id = ? AND wi.work_item_id = ?
      FOR UPDATE`, [session.tenant.organizationId, session.tenant.unitId, spaceId, workItemId]);
    const task = rows[0];
    if (!task || !await canReadProcessInScope(connection, task, session, role)) throw new AllocationItemNotFoundError();
    if (task.terminal) throw new AlreadyAllocatedError();
    return {
      itemTypeId: task.itemTypeId,
      assigneeSubject: task.assigneeSubject,
      pending: task.pending,
      allowSelfClaimWhenAllocated: task.allowSelfClaimWhenAllocated,
      process: task,
    };
  }
}

export function registerAllocationRoutes(app: FastifyInstance, pool: Pool): void {
  const service = new AllocationService(pool);
  app.post<{ Params: { spaceId: string; workItemId: string }; Body: { mode: LawAllocationMode } }>('/workspaces/:spaceId/work-items/:workItemId/allocation', {
    schema: { params: { type: 'object', additionalProperties: false, required: ['spaceId', 'workItemId'], properties: {
      spaceId: { type: 'string', minLength: 1, maxLength: 64 }, workItemId: { type: 'string', minLength: 1, maxLength: 64 },
    } }, body: lawAllocationRequestSchema },
  }, async (request, reply) => {
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    const authorization = await app.authorizationService.resolve(session);
    reply.header('Cache-Control', 'no-store');
    if (!authorization) return reply.code(403).send({ error: 'permission_denied' });
    try {
      return await service.allocate(session, authorization, request.params.spaceId, request.params.workItemId, request.body.mode);
    } catch (error) {
      if (error instanceof AllocationNotAllowedError) return reply.code(403).send({ error: 'permission_denied' });
      if (error instanceof AllocationPolicyError) return reply.code(403).send({ error: 'unit_policy_denied' });
      if (error instanceof AllocationItemNotFoundError) return reply.code(404).send({ error: 'work_item_not_found' });
      if (error instanceof AlreadyAllocatedError) return reply.code(409).send({ error: 'already_allocated' });
      if (error instanceof NoAllocationCandidateError) return reply.code(409).send({ error: 'no_allocation_candidate' });
      throw error;
    }
  });
}
