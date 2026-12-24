import { randomUUID } from 'node:crypto';
import type { LawSession } from '@fokus/auth';
import type { PoolConnection, ResultSetHeader } from 'mysql2/promise';

/** Registra a mudança de etapa de um item que quem chama já travou, e aponta a mais recente. */
export async function recordStage(connection: PoolConnection, session: LawSession, spaceId: string, workItemId: string,
  workflowId: string, fromStateId: string, toStateId: string, reason: string | null = null): Promise<void> {
  const eventId = randomUUID();
  const scope = [session.tenant.organizationId, session.tenant.unitId, spaceId] as const;
  await connection.execute(`INSERT INTO law_work_item_stage_history
    (organization_id, unit_id, space_id, event_id, work_item_id, workflow_id, from_state_id, to_state_id, reason, actor_issuer, actor_subject)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [...scope,
    eventId, workItemId, workflowId, fromStateId, toStateId, reason, session.issuer, session.subject]);
  // The caller holds the item lock and owns the transaction. Derive both head keys from the
  // just-inserted history row, so the pointer cannot name a different item or tenant.
  const [head] = await connection.execute<ResultSetHeader>(`INSERT INTO law_work_item_stage_heads
    (organization_id, unit_id, space_id, work_item_id, event_id)
    SELECT organization_id, unit_id, space_id, work_item_id, event_id FROM law_work_item_stage_history
    WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND work_item_id = ? AND event_id = ?
    ON DUPLICATE KEY UPDATE event_id = VALUES(event_id)`, [...scope, workItemId, eventId]);
  if (head.affectedRows < 1) throw new Error('Stage head was not recorded.');
}
