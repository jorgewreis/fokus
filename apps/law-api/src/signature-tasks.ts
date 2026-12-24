import { randomUUID } from 'node:crypto';
import { LAW_SIGNATURE_STAGE } from '@fokus/contracts';
import type { LawSession } from '@fokus/auth';
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { recordAudit } from './audit-log.js';
import { recordStage } from './stage-history.js';

/**
 * Tarefa marcada "É assinatura" no modelo (Jorge, 23/12/2026): quem assina é o responsável por ela. Ela já nasce aguardando a assinatura,
 * aparece em Assinaturas para o responsável e acompanha a troca de responsável.
 */
const DEFAULT_SYSTEM = 'Sistema de origem';
type TaskRow = RowDataPacket & { assigneeIssuer: string | null; assigneeSubject: string | null; workflowId: string; stateId: string; stage: string; terminal: number };

/** Fluxo próprio sem a etapa de assinatura não tem onde pedi-la: ali a tarefa segue e é concluída como as outras. */
async function signatureTask(connection: PoolConnection, session: LawSession, taskId: string, spaceId: string): Promise<TaskRow | undefined> {
  const [rows] = await connection.execute<TaskRow[]>(`SELECT wi.assignee_issuer AS assigneeIssuer, wi.assignee_subject AS assigneeSubject, wi.workflow_id AS workflowId, wi.state_id AS stateId,
      state.code AS stage, state.is_terminal AS terminal
    FROM law_work_items AS wi
    JOIN law_task_model_tracking AS tr ON tr.organization_id = wi.organization_id AND tr.unit_id = wi.unit_id AND tr.space_id = wi.space_id AND tr.task_id = wi.work_item_id
    JOIN law_task_model_versions AS v ON v.organization_id = tr.organization_id AND v.unit_id = tr.unit_id AND v.space_id = tr.space_id AND v.model_id = tr.model_id
      AND v.version_number = tr.model_version_number AND v.is_signature = TRUE
    JOIN law_workflow_states AS state ON state.organization_id = wi.organization_id AND state.unit_id = wi.unit_id AND state.space_id = wi.space_id
      AND state.workflow_id = wi.workflow_id AND state.state_id = wi.state_id
    WHERE wi.organization_id = ? AND wi.unit_id = ? AND wi.space_id = ? AND wi.work_item_id = ?
      AND EXISTS (SELECT 1 FROM law_workflow_states AS signing WHERE signing.organization_id = wi.organization_id AND signing.unit_id = wi.unit_id AND signing.space_id = wi.space_id
        AND signing.workflow_id = wi.workflow_id AND signing.code = '${LAW_SIGNATURE_STAGE}') LIMIT 1`, [session.tenant.organizationId, session.tenant.unitId, spaceId, taskId]);
  return rows[0];
}

export const isSignatureTask = async (connection: PoolConnection, session: LawSession, spaceId: string, taskId: string): Promise<boolean> =>
  Boolean(await signatureTask(connection, session, taskId, spaceId));

/** Entre as tarefas pedidas, as de assinatura (a mesma regra de `isSignatureTask`, para uma página da lista). */
export async function signatureTaskIds(pool: Pick<Pool, 'execute'>, session: LawSession, taskIds: readonly string[]): Promise<Set<string>> {
  if (!taskIds.length) return new Set();
  const [rows] = await pool.execute<Array<RowDataPacket & { id: string }>>(`SELECT DISTINCT wi.work_item_id AS id FROM law_work_items AS wi
    JOIN law_task_model_tracking AS tr ON tr.organization_id = wi.organization_id AND tr.unit_id = wi.unit_id AND tr.space_id = wi.space_id AND tr.task_id = wi.work_item_id
    JOIN law_task_model_versions AS v ON v.organization_id = tr.organization_id AND v.unit_id = tr.unit_id AND v.space_id = tr.space_id AND v.model_id = tr.model_id
      AND v.version_number = tr.model_version_number AND v.is_signature = TRUE
    JOIN law_workflow_states AS signing ON signing.organization_id = wi.organization_id AND signing.unit_id = wi.unit_id AND signing.space_id = wi.space_id
      AND signing.workflow_id = wi.workflow_id AND signing.code = '${LAW_SIGNATURE_STAGE}'
    WHERE wi.organization_id = ? AND wi.unit_id = ? AND wi.work_item_id IN (${taskIds.map(() => '?').join(', ')})`,
  [session.tenant.organizationId, session.tenant.unitId, ...taskIds]);
  return new Set(rows.map((row) => row.id));
}

/** Deixa o pedido de assinatura com o responsável atual. Quem chama já travou a tarefa. Tarefa que não é de assinatura não muda. */
export async function syncSignatureTask(connection: PoolConnection, session: LawSession, spaceId: string, taskId: string): Promise<void> {
  const task = await signatureTask(connection, session, taskId, spaceId);
  if (!task || task.terminal) return;
  const scope = [session.tenant.organizationId, session.tenant.unitId, spaceId];
  const [pending] = await connection.execute<Array<RowDataPacket & { id: string; issuer: string; subject: string }>>(`SELECT signature_id AS id, signer_issuer AS issuer, signer_subject AS subject
    FROM law_signature_requests WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND work_item_id = ? AND status = 'pending' FOR UPDATE`, [...scope, taskId]);
  const current = pending[0];
  if (current && current.issuer === task.assigneeIssuer && current.subject === task.assigneeSubject) return;
  if (current) {
    await connection.execute(`UPDATE law_signature_requests SET status = 'withdrawn', closed_by_issuer = ?, closed_by_subject = ?, closed_at = CURRENT_TIMESTAMP(3)
      WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND signature_id = ?`, [session.issuer, session.subject, ...scope, current.id]);
    await recordAudit(connection, session, { action: 'work.signature.withdrawn', resourceType: 'work_item', resourceId: taskId, data: { signatureId: current.id } });
  }
  if (!task.assigneeSubject) return;
  const [settings] = await connection.execute<Array<RowDataPacket & { systemName: string | null }>>(`SELECT system_name AS systemName FROM law_signature_settings
    WHERE organization_id = ? AND unit_id = ? AND space_id = ? LIMIT 1`, scope);
  const systemName = settings[0]?.systemName?.trim() || DEFAULT_SYSTEM;
  if (task.stage !== LAW_SIGNATURE_STAGE) {
    const [states] = await connection.execute<Array<RowDataPacket & { id: string }>>(`SELECT state_id AS id FROM law_workflow_states
      WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND workflow_id = ? AND code = ? LIMIT 1`, [...scope, task.workflowId, LAW_SIGNATURE_STAGE]);
    if (!states[0]) return;
    await connection.execute('UPDATE law_work_items SET state_id = ? WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND work_item_id = ?', [states[0].id, ...scope, taskId]);
    await recordStage(connection, session, spaceId, taskId, task.workflowId, task.stateId, states[0].id);
  }
  const signatureId = randomUUID();
  await connection.execute(`INSERT INTO law_signature_requests
    (organization_id, unit_id, space_id, signature_id, work_item_id, signer_issuer, signer_subject, system_name, requested_by_issuer, requested_by_subject)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [...scope, signatureId, taskId, task.assigneeIssuer, task.assigneeSubject, systemName, session.issuer, session.subject]);
  await recordAudit(connection, session, { action: 'work.signature.requested', resourceType: 'work_item', resourceId: taskId,
    data: { signatureId, signerSubject: task.assigneeSubject, systemName } });
}
