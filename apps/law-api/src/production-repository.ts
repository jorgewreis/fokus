import { randomUUID } from 'node:crypto';
import type { PoolConnection, RowDataPacket, ResultSetHeader } from 'mysql2/promise';
import { snapshotProductionScore, type ProductionScoreInput } from './production-score.js';
import { isTaskKindCode } from './work-item-kinds.js';

export type ProductionScope = Readonly<{ organizationId: string; unitId: string; spaceId: string }>;
type EventRow = RowDataPacket & {
  workItemId: string; typeCode: string; actorIssuer: string; actorSubject: string;
  fromCategory: string; toCategory: string; currentStateId: string; targetStateId: string; occurredAt: Date;
};

export class ProductionRepositoryError extends Error {}

function values(scope: ProductionScope): [string, string, string] {
  const parts: [string, string, string] = [scope.organizationId, scope.unitId, scope.spaceId];
  if (parts.some((value) => typeof value !== 'string' || !value.trim())) throw new ProductionRepositoryError('Invalid scope');
  return parts;
}
function required(value: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new ProductionRepositoryError('Invalid identifier');
  return value;
}

/**
 * Requires an existing caller-owned transaction. The service must lock the unit policy first,
 * authorize the actor and process, derive all scoring values on the server, and invoke this only
 * immediately after creating the transition event in the same transaction. This repository does
 * not start, commit, roll back, authorize, emit notifications, or change the normal audit trail.
 * It uses the event only to locate and lock the task, then rereads its event and state while locked.
 */
async function lockedEvent(connection: PoolConnection, scope: ProductionScope, eventId: string): Promise<EventRow> {
  const key = values(scope);
  required(eventId);
  const [items] = await connection.execute<Array<RowDataPacket & { id: string }>>(`SELECT wi.work_item_id AS id
    FROM law_work_items AS wi
    WHERE wi.organization_id = ? AND wi.unit_id = ? AND wi.space_id = ?
      AND wi.work_item_id = (SELECT h.work_item_id FROM law_work_item_stage_history AS h
        WHERE h.organization_id = ? AND h.unit_id = ? AND h.space_id = ? AND h.event_id = ?)
    LIMIT 1 FOR UPDATE`, [...key, ...key, eventId]);
  const item = items[0];
  if (!item) throw new ProductionRepositoryError('Event or task not found');
  const [rows] = await connection.execute<EventRow[]>(`SELECT h.work_item_id AS workItemId, t.code AS typeCode,
      h.actor_issuer AS actorIssuer, h.actor_subject AS actorSubject, h.occurred_at AS occurredAt,
      from_state.category AS fromCategory, to_state.category AS toCategory,
      wi.state_id AS currentStateId, h.to_state_id AS targetStateId
    FROM law_work_item_stage_history AS h
    JOIN law_work_items AS wi ON wi.organization_id = h.organization_id AND wi.unit_id = h.unit_id
      AND wi.space_id = h.space_id AND wi.work_item_id = h.work_item_id AND wi.workflow_id = h.workflow_id
    JOIN law_work_item_types AS t ON t.organization_id = wi.organization_id AND t.unit_id = wi.unit_id
      AND t.space_id = wi.space_id AND t.item_type_id = wi.item_type_id
    JOIN law_workflow_states AS from_state ON from_state.organization_id = h.organization_id AND from_state.unit_id = h.unit_id
      AND from_state.space_id = h.space_id AND from_state.workflow_id = h.workflow_id AND from_state.state_id = h.from_state_id
    JOIN law_workflow_states AS to_state ON to_state.organization_id = h.organization_id AND to_state.unit_id = h.unit_id
      AND to_state.space_id = h.space_id AND to_state.workflow_id = h.workflow_id AND to_state.state_id = h.to_state_id
    WHERE h.organization_id = ? AND h.unit_id = ? AND h.space_id = ? AND h.event_id = ? AND h.work_item_id = ?
    LIMIT 1 FOR UPDATE`, [...key, eventId, item.id]);
  const event = rows[0];
  if (!event || !isTaskKindCode(event.typeCode) || event.currentStateId !== event.targetStateId
    || !(event.occurredAt instanceof Date) || !Number.isFinite(event.occurredAt.getTime())) {
    throw new ProductionRepositoryError('Invalid transition event');
  }
  const [heads] = await connection.execute<Array<RowDataPacket & { eventId: string }>>(`SELECT event_id AS eventId
    FROM law_work_item_stage_heads WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND work_item_id = ?
    LIMIT 1 FOR UPDATE`, [...key, event.workItemId]);
  if (heads[0]?.eventId !== eventId) throw new ProductionRepositoryError('Event is not the current task head');
  return event;
}

async function activeCompletions(connection: PoolConnection, scope: ProductionScope, workItemId: string) {
  const [rows] = await connection.execute<Array<RowDataPacket & { eventId: string }>>(`SELECT c.completion_event_id AS eventId
    FROM law_production_completions AS c
    JOIN law_work_item_stage_history AS h ON h.organization_id = c.organization_id AND h.unit_id = c.unit_id
      AND h.space_id = c.space_id AND h.event_id = c.completion_event_id
    LEFT JOIN law_production_reversals AS r ON r.organization_id = c.organization_id AND r.unit_id = c.unit_id
      AND r.space_id = c.space_id AND r.completion_event_id = c.completion_event_id
    WHERE c.organization_id = ? AND c.unit_id = ? AND c.space_id = ? AND h.work_item_id = ?
      AND c.reversed_at IS NULL AND r.completion_event_id IS NULL
    FOR UPDATE`, [...values(scope), workItemId]);
  return rows;
}

export type RecordProductionInput = Readonly<{
  policyVersionId: string;
  competenceMonth: string;
  score: ProductionScoreInput;
}>;

/** Records a human completion once, or returns false for an automatic completion without an actor. */
async function recordProductionCompletion(connection: PoolConnection, scope: ProductionScope, eventId: string,
  input: RecordProductionInput): Promise<boolean> {
  const key = values(scope);
  required(eventId);
  if (input.score.completion === 'automatic' && input.score.completedBy === null) return false;
  const snapshot = snapshotProductionScore(input.score);
  if (!snapshot) return false;
  required(input.policyVersionId);
  if (!/^\d{4}-(0[1-9]|1[0-2])-01$/.test(input.competenceMonth)) throw new ProductionRepositoryError('Invalid competence month');
  const event = await lockedEvent(connection, scope, eventId);
  if (event.toCategory !== 'completed' || event.fromCategory === 'completed' || event.fromCategory === 'cancelled'
    || snapshot.completedBy !== event.actorSubject || !event.actorIssuer.trim()) throw new ProductionRepositoryError('Invalid completion');
  const [policies] = await connection.execute<RowDataPacket[]>(`SELECT policy_version_id FROM law_production_policy_activation
    WHERE organization_id = ? AND unit_id = ? AND policy_version_id = ? LIMIT 1 FOR UPDATE`,
  [scope.organizationId, scope.unitId, input.policyVersionId]);
  if (!policies.length) throw new ProductionRepositoryError('No active production policy');
  if ((await activeCompletions(connection, scope, event.workItemId)).length) throw new ProductionRepositoryError('Task already has active production credit');
  const complexityCode = snapshot.complexityCode ?? snapshot.defaultComplexityCode;
  if (!/^[1-5]$/.test(complexityCode)) throw new ProductionRepositoryError('Invalid complexity level');
  // Persist all five frozen weights so later corrections can use the original policy.
  if (!['1', '2', '3', '4', '5'].every((level) => Object.hasOwn(snapshot.complexityWeightsTenths, level)
    && snapshot.complexityWeightsTenths[level] <= 4294967295)
    || snapshot.taskPriorityWeightTenths > 4294967295 || snapshot.processPriorityCount > 4294967295) {
    throw new ProductionRepositoryError('Invalid historical weights');
  }
  const [insert] = await connection.execute<ResultSetHeader>(`INSERT INTO law_production_completions
    (organization_id, unit_id, space_id, completion_event_id, policy_version_id, credited_issuer, credited_subject,
     competence_month, completed_at, task_points, complexity_level, complexity_defaulted, complexity_weights_tenths,
     priority_weight_tenths, legal_priority_count)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  [...key, eventId, input.policyVersionId, event.actorIssuer, event.actorSubject, input.competenceMonth, event.occurredAt,
    snapshot.taskPoints, Number(complexityCode), snapshot.needsComplexityReview, JSON.stringify(snapshot.complexityWeightsTenths),
    snapshot.taskPriorityWeightTenths, snapshot.processPriorityCount]);
  if (insert.affectedRows !== 1) throw new ProductionRepositoryError('Production credit not created');
  return true;
}

/** Reverses the active completion on a fresh re-open event in the caller's transaction. */
async function reverseProductionOnReopen(connection: PoolConnection, scope: ProductionScope, eventId: string): Promise<boolean> {
  const key = values(scope);
  const event = await lockedEvent(connection, scope, eventId);
  if (event.fromCategory !== 'completed' || !['open', 'active'].includes(event.toCategory)) {
    throw new ProductionRepositoryError('Invalid re-open transition');
  }
  const current = await activeCompletions(connection, scope, event.workItemId);
  if (current.length > 1) throw new ProductionRepositoryError('Multiple active production credits');
  if (!current.length) return false;
  const [result] = await connection.execute<ResultSetHeader>(`INSERT INTO law_production_reversals
    (organization_id, unit_id, space_id, completion_event_id, reversal_event_id, reversed_at) VALUES (?, ?, ?, ?, ?, ?)`,
  [...key, current[0].eventId, eventId, event.occurredAt]);
  if (result.affectedRows !== 1) throw new ProductionRepositoryError('Production credit not reversed');
  return true;
}

export type StageTransitionInput = Readonly<{
  workItemId: string;
  toStateId: string;
  actorIssuer: string;
  actorSubject: string;
  reason?: string | null;
  production?: { kind: 'human'; competenceMonth: string; score: ProductionScoreInput } | { kind: 'automatic-without-person' };
}>;

/**
 * Isolated transition boundary, not connected to runtime. A trusted service must already authorize
 * the actor, process and transition, derive production inputs on the server, and own the transaction.
 * Callers must roll back on any failure. All stage writers must use the same unit→task lock order and
 * atomically maintain heads before production is activated. No event id can be supplied by a caller.
 * Policy row existence while locked determines activation; counting_starts_at is for display only.
 * Keep this feature inactive until old writers and readers are drained and rollback compatibility is proven.
 * Legacy readers using reversed_at alone cannot see rows in law_production_reversals.
 */
export async function transitionTaskWithProduction(connection: PoolConnection, scope: ProductionScope,
  input: StageTransitionInput): Promise<{ eventId: string; credited: boolean; reversed: boolean }> {
  const key = values(scope);
  const workItemId = required(input.workItemId);
  const toStateId = required(input.toStateId);
  const actorIssuer = required(input.actorIssuer);
  const actorSubject = required(input.actorSubject);
  // Lock a stable unit row even before activation exists, so activation and transitions can serialize.
  const [units] = await connection.execute<RowDataPacket[]>(`SELECT unit_id FROM law_units
    WHERE organization_id = ? AND unit_id = ? LIMIT 1 FOR UPDATE`, [scope.organizationId, scope.unitId]);
  if (!units.length) throw new ProductionRepositoryError('Unit not found');
  const [policies] = await connection.execute<Array<RowDataPacket & { policyVersionId: string }>>(`SELECT policy_version_id AS policyVersionId
    FROM law_production_policy_activation WHERE organization_id = ? AND unit_id = ? LIMIT 1 FOR UPDATE`,
  [scope.organizationId, scope.unitId]);
  const policy = policies[0];
  if (policy) {
    // A legacy timestamp without a causal reversal event cannot be safely reconciled automatically.
    const [ambiguous] = await connection.execute<RowDataPacket[]>(`SELECT c.completion_event_id
      FROM law_production_completions AS c LEFT JOIN law_production_reversals AS r
        ON r.organization_id = c.organization_id AND r.unit_id = c.unit_id AND r.space_id = c.space_id
        AND r.completion_event_id = c.completion_event_id
      LEFT JOIN law_work_item_stage_history AS completed ON completed.organization_id = c.organization_id
        AND completed.unit_id = c.unit_id AND completed.space_id = c.space_id AND completed.event_id = c.completion_event_id
      LEFT JOIN law_work_item_stage_history AS reopened ON reopened.organization_id = r.organization_id
        AND reopened.unit_id = r.unit_id AND reopened.space_id = r.space_id AND reopened.event_id = r.reversal_event_id
      LEFT JOIN law_workflow_states AS completed_state ON completed_state.organization_id = completed.organization_id
        AND completed_state.unit_id = completed.unit_id AND completed_state.space_id = completed.space_id
        AND completed_state.workflow_id = completed.workflow_id AND completed_state.state_id = completed.to_state_id
      LEFT JOIN law_workflow_states AS from_state ON from_state.organization_id = reopened.organization_id
        AND from_state.unit_id = reopened.unit_id AND from_state.space_id = reopened.space_id
        AND from_state.workflow_id = reopened.workflow_id AND from_state.state_id = reopened.from_state_id
      LEFT JOIN law_workflow_states AS to_state ON to_state.organization_id = reopened.organization_id
        AND to_state.unit_id = reopened.unit_id AND to_state.space_id = reopened.space_id
        AND to_state.workflow_id = reopened.workflow_id AND to_state.state_id = reopened.to_state_id
      WHERE c.organization_id = ? AND c.unit_id = ? AND (
        (c.reversed_at IS NOT NULL AND r.completion_event_id IS NULL)
        OR (r.completion_event_id IS NOT NULL AND (
          completed.work_item_id IS NULL OR reopened.work_item_id IS NULL
          OR completed.work_item_id <> reopened.work_item_id OR completed.workflow_id <> reopened.workflow_id
          OR completed_state.category IS NULL OR completed_state.category <> 'completed'
          OR from_state.category IS NULL OR from_state.category <> 'completed'
          OR to_state.category IS NULL OR to_state.category NOT IN ('open', 'active'))))
      LIMIT 1 FOR UPDATE`, [scope.organizationId, scope.unitId]);
    if (ambiguous.length) throw new ProductionRepositoryError('Invalid or ambiguous production reversal');
  }
  const [items] = await connection.execute<Array<RowDataPacket & {
    workflowId: string; stateId: string; category: string; typeCode: string; createdAt: Date;
  }>>(`SELECT wi.workflow_id AS workflowId, wi.state_id AS stateId, state.category, type.code AS typeCode, wi.created_at AS createdAt
    FROM law_work_items AS wi
    JOIN law_workflow_states AS state ON state.organization_id = wi.organization_id AND state.unit_id = wi.unit_id
      AND state.space_id = wi.space_id AND state.workflow_id = wi.workflow_id AND state.state_id = wi.state_id
    JOIN law_work_item_types AS type ON type.organization_id = wi.organization_id AND type.unit_id = wi.unit_id
      AND type.space_id = wi.space_id AND type.item_type_id = wi.item_type_id
    WHERE wi.organization_id = ? AND wi.unit_id = ? AND wi.space_id = ? AND wi.work_item_id = ? LIMIT 1 FOR UPDATE`,
  [...key, workItemId]);
  const item = items[0];
  if (!item || !isTaskKindCode(item.typeCode)) throw new ProductionRepositoryError('Task not found');
  const [targets] = await connection.execute<Array<RowDataPacket & { category: string }>>(`SELECT target.category
    FROM law_workflow_states AS target JOIN law_workflow_transitions AS route
      ON route.organization_id = target.organization_id AND route.unit_id = target.unit_id AND route.space_id = target.space_id
      AND route.workflow_id = target.workflow_id AND route.to_state_id = target.state_id
    WHERE target.organization_id = ? AND target.unit_id = ? AND target.space_id = ? AND target.workflow_id = ?
      AND target.state_id = ? AND route.from_state_id = ?
      AND route.valid_from <= ? AND (route.valid_to IS NULL OR route.valid_to > ?) LIMIT 1`,
  [...key, item.workflowId, toStateId, item.stateId, item.createdAt, item.createdAt]);
  const target = targets[0];
  if (!target) throw new ProductionRepositoryError('Transition not permitted');
  const completing = target.category === 'completed' && item.category !== 'completed' && item.category !== 'cancelled';
  const reopening = item.category === 'completed' && ['open', 'active'].includes(target.category);
  if (policy && completing && !input.production) throw new ProductionRepositoryError('Production classification required');
  if (input.production && !completing) throw new ProductionRepositoryError('Unexpected production classification');
  if (input.production?.kind === 'human' && (input.production.score.completion !== 'human'
    || input.production.score.completedBy !== actorSubject)) throw new ProductionRepositoryError('Invalid credited actor');
  const [changed] = await connection.execute<ResultSetHeader>(`UPDATE law_work_items SET state_id = ?
    WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND work_item_id = ? AND state_id = ?`,
  [toStateId, ...key, workItemId, item.stateId]);
  if (changed.affectedRows !== 1) throw new ProductionRepositoryError('Task state changed');
  const eventId = randomUUID();
  await connection.execute(`INSERT INTO law_work_item_stage_history
    (organization_id, unit_id, space_id, event_id, work_item_id, workflow_id, from_state_id, to_state_id, reason, actor_issuer, actor_subject)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  [...key, eventId, workItemId, item.workflowId, item.stateId, toStateId, input.reason ?? null, actorIssuer, actorSubject]);
  await connection.execute(`INSERT INTO law_work_item_stage_heads (organization_id, unit_id, space_id, work_item_id, event_id)
    VALUES (?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE event_id = VALUES(event_id)`, [...key, workItemId, eventId]);
  let credited = false;
  let reversed = false;
  if (completing && policy && input.production?.kind === 'human') {
    credited = await recordProductionCompletion(connection, scope, eventId, {
      policyVersionId: policy.policyVersionId, competenceMonth: input.production.competenceMonth, score: input.production.score,
    });
  }
  if (reopening) reversed = await reverseProductionOnReopen(connection, scope, eventId);
  return { eventId, credited, reversed };
}
