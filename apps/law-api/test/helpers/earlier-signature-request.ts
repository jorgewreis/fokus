import { randomUUID } from 'node:crypto';
import type { LawSession } from '@fokus/auth';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { recordAudit } from '../../src/audit-log.js';
import { recordStage } from '../../src/stage-history.js';

/**
 * Pedido de assinatura como os feitos até 24/12/2026, quando qualquer tarefa podia ir para a assinatura. Hoje só a tarefa marcada
 * "É assinatura" vai, mas os pedidos daquela época continuam no banco e precisam ser assinados, devolvidos e cancelados normalmente.
 */
export async function earlierSignatureRequest(pool: Pool, session: LawSession, spaceId: string, taskId: string,
  choice: { signerSubject: string; systemName: string }): Promise<void> {
  const connection = await pool.getConnection();
  const scope = [session.tenant.organizationId, session.tenant.unitId, spaceId];
  try {
    await connection.beginTransaction();
    const [[task]] = await connection.execute<Array<RowDataPacket & { workflowId: string; stateId: string; signing: string }>>(`SELECT wi.workflow_id AS workflowId,
        wi.state_id AS stateId, signing.state_id AS signing FROM law_work_items AS wi
      JOIN law_workflow_states AS signing ON signing.organization_id = wi.organization_id AND signing.unit_id = wi.unit_id
        AND signing.space_id = wi.space_id AND signing.workflow_id = wi.workflow_id AND signing.code = 'awaiting_signature'
      WHERE wi.organization_id = ? AND wi.unit_id = ? AND wi.space_id = ? AND wi.work_item_id = ? FOR UPDATE OF wi`, [...scope, taskId]);
    await connection.execute(`UPDATE law_work_items SET state_id = ? WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND work_item_id = ?`,
      [task!.signing, ...scope, taskId]);
    await recordStage(connection, session, spaceId, taskId, task!.workflowId, task!.stateId, task!.signing);
    const signatureId = randomUUID();
    await connection.execute(`INSERT INTO law_signature_requests
      (organization_id, unit_id, space_id, signature_id, work_item_id, signer_issuer, signer_subject, system_name, requested_by_issuer, requested_by_subject)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [...scope, signatureId, taskId, session.issuer, choice.signerSubject, choice.systemName, session.issuer, session.subject]);
    await recordAudit(connection, session, { action: 'work.signature.requested', resourceType: 'work_item', resourceId: taskId,
      data: { signatureId, signerSubject: choice.signerSubject, systemName: choice.systemName } });
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally { connection.release(); }
}
