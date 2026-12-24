import type { LawSession } from '@fokus/auth';
import { LAW_SIGNATURE_STAGE, type LawExpeditionStep } from '@fokus/contracts';
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import type { ExpeditionScope } from './expedition-sequence.js';
import { TASK_CODE_PATTERN } from './task-code.js';

/**
 * Quem executa não precisa ser confirmado (Jorge, 24/12/2026): ao iniciar ou concluir uma tarefa, o responsável fica confirmado nela e nas
 * outras da mesma expedição. As tarefas seguintes que ficariam sem ninguém vão para quem concluiu a primeira.
 */
const childState = `JOIN law_workflow_states AS state ON state.organization_id = child.organization_id AND state.unit_id = child.unit_id AND state.space_id = child.space_id
  AND state.workflow_id = child.workflow_id AND state.state_id = child.state_id`;

/** O responsável pela tarefa que acabou de andar deixa de aguardar confirmação nela e nas demais da expedição. */
export async function confirmExecutor(connection: PoolConnection, session: LawSession, spaceId: string, taskId: string, expeditionId: string | null): Promise<void> {
  const scope = [session.tenant.organizationId, session.tenant.unitId, spaceId];
  const [[task]] = await connection.execute<Array<RowDataPacket & { issuer: string | null; subject: string | null }>>(`SELECT assignee_issuer AS issuer, assignee_subject AS subject
    FROM law_work_items WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND work_item_id = ?`, [...scope, taskId]);
  if (!task?.subject) return;
  await connection.execute(`UPDATE law_work_items SET assignment_pending = FALSE, assignment_confirmed_at = CURRENT_TIMESTAMP(3),
      assignment_confirmed_by_issuer = ?, assignment_confirmed_by_subject = ?
    WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND assignment_pending = TRUE AND assignee_issuer = ? AND assignee_subject = ?
      AND ${expeditionId ? 'parent_item_id = ?' : 'work_item_id = ?'}`, [session.issuer, session.subject, ...scope, task.issuer, task.subject, expeditionId ?? taskId]);
}

/** Se a pessoa já iniciou ou concluiu alguma tarefa da expedição. Esperar a assinatura não conta: a tarefa de assinatura chega ali sozinha. */
export async function hasExecuted(connection: PoolConnection, session: LawSession, scope: ExpeditionScope, subject: string): Promise<boolean> {
  const [rows] = await connection.execute<RowDataPacket[]>(`SELECT 1 FROM law_work_items AS child ${childState} AND state.category IN ('active', 'completed') AND state.code <> '${LAW_SIGNATURE_STAGE}'
    WHERE child.organization_id = ? AND child.unit_id = ? AND child.space_id = ? AND child.parent_item_id = ? AND child.assignee_issuer = ? AND child.assignee_subject = ? LIMIT 1`,
  [...scope, session.issuer, subject]);
  return rows.length > 0;
}

/** Quem concluiu tarefas da expedição, a partir da primeira conclusão. */
export async function executors(connection: PoolConnection, session: LawSession, scope: ExpeditionScope): Promise<string[]> {
  const [rows] = await connection.execute<Array<RowDataPacket & { subject: string }>>(`SELECT child.assignee_subject AS subject
    FROM law_work_items AS child ${childState} AND state.category = 'completed'
    JOIN law_work_item_stage_heads AS head ON head.organization_id = child.organization_id AND head.unit_id = child.unit_id AND head.space_id = child.space_id AND head.work_item_id = child.work_item_id
    JOIN law_work_item_stage_history AS event ON event.organization_id = head.organization_id AND event.unit_id = head.unit_id AND event.space_id = head.space_id AND event.event_id = head.event_id
    WHERE child.organization_id = ? AND child.unit_id = ? AND child.space_id = ? AND child.parent_item_id = ? AND child.assignee_issuer = ?
    ORDER BY event.occurred_at, child.created_at, child.work_item_id`, [...scope, session.issuer]);
  return [...new Set(rows.map((row) => row.subject))];
}

/** Trava e devolve as tarefas da expedição que ninguém começou e ninguém tem: quem assumir uma delas ao mesmo tempo espera, ou já a tirou daqui. As de assinatura ficam de fora: quem assina é indicado de propósito. */
export async function idleTasks(connection: PoolConnection, scope: ExpeditionScope): Promise<string[]> {
  const [rows] = await connection.execute<Array<RowDataPacket & { id: string }>>(`SELECT child.work_item_id AS id FROM law_work_items AS child ${childState} AND state.category = 'open'
    LEFT JOIN law_task_model_tracking AS tr ON tr.organization_id = child.organization_id AND tr.unit_id = child.unit_id AND tr.space_id = child.space_id AND tr.task_id = child.work_item_id
    LEFT JOIN law_task_model_versions AS version ON version.organization_id = tr.organization_id AND version.unit_id = tr.unit_id AND version.space_id = tr.space_id
      AND version.model_id = tr.model_id AND version.version_number = tr.model_version_number
    WHERE child.organization_id = ? AND child.unit_id = ? AND child.space_id = ? AND child.parent_item_id = ? AND child.assignee_subject IS NULL
      AND COALESCE(version.is_signature, FALSE) = FALSE ORDER BY child.created_at, child.work_item_id FOR UPDATE OF child`, [...scope]);
  return rows.map((row) => row.id);
}

type StepRow = RowDataPacket & { spaceId: string; expeditionId: string; step: number | null; title: string; terminal: number };
export const stepKey = (spaceId: string, expeditionId: string): string => `${spaceId}/${expeditionId}`;

/**
 * Em que etapa cada expedição está. A tarefa é a etapa: vale o primeiro passo com tarefa por fazer. Expedição sem sequência, e a tarefa
 * incluída à mão, contam uma etapa por tarefa, depois das do modelo. Quando nada falta, a expedição não aparece no resultado.
 */
export async function expeditionSteps(pool: Pick<Pool, 'execute'>, session: LawSession, expeditions: readonly { spaceId: string; id: string }[]): Promise<Map<string, LawExpeditionStep>> {
  const result = new Map<string, LawExpeditionStep>();
  if (!expeditions.length) return result;
  const tenant = [session.tenant.organizationId, session.tenant.unitId];
  const wanted = expeditions.map(() => '(?, ?)').join(', ');
  const keys = expeditions.flatMap(({ spaceId, id }) => [spaceId, id]);
  const [planned] = await pool.execute<StepRow[]>(`SELECT plan.space_id AS spaceId, plan.expedition_id AS expeditionId, plan.step, plan.title,
      COALESCE(state.is_terminal, FALSE) AS terminal
    FROM law_expedition_plan_tasks AS plan
    LEFT JOIN law_work_items AS child ON child.organization_id = plan.organization_id AND child.unit_id = plan.unit_id AND child.space_id = plan.space_id AND child.work_item_id = plan.task_id
    LEFT ${childState}
    WHERE plan.organization_id = ? AND plan.unit_id = ? AND (plan.space_id, plan.expedition_id) IN (${wanted}) ORDER BY plan.step, plan.position`, [...tenant, ...keys]);
  const [loose] = await pool.execute<StepRow[]>(`SELECT child.space_id AS spaceId, child.parent_item_id AS expeditionId, NULL AS step, child.title, state.is_terminal AS terminal
    FROM law_work_items AS child ${childState} AND state.category <> 'cancelled'
    JOIN law_work_item_types AS type ON type.organization_id = child.organization_id AND type.unit_id = child.unit_id AND type.space_id = child.space_id
      AND type.item_type_id = child.item_type_id AND type.code NOT IN ('expedition', 'determination')
    WHERE child.organization_id = ? AND child.unit_id = ? AND (child.space_id, child.parent_item_id) IN (${wanted})
      AND NOT EXISTS (SELECT 1 FROM law_expedition_plan_tasks AS plan WHERE plan.organization_id = child.organization_id AND plan.unit_id = child.unit_id
        AND plan.space_id = child.space_id AND plan.expedition_id = child.parent_item_id AND plan.task_id = child.work_item_id)
    ORDER BY state.is_terminal DESC, child.created_at, child.work_item_id`, [...tenant, ...keys]);
  for (const { spaceId, id } of expeditions) {
    const mine = (row: StepRow) => row.spaceId === spaceId && row.expeditionId === id;
    const steps: StepRow[][] = [];
    for (const row of planned.filter(mine)) {
      const last = steps.at(-1);
      if (last && last[0]!.step === row.step) last.push(row); else steps.push([row]);
    }
    for (const row of loose.filter(mine)) steps.push([row]);
    const position = steps.findIndex((step) => step.some((row) => !Number(row.terminal)));
    if (position < 0) continue;
    const open = steps[position]!.filter((row) => !Number(row.terminal));
    result.set(stepKey(spaceId, id), { position: position + 1, total: steps.length, title: open[0]!.title.replace(TASK_CODE_PATTERN, '').replace(/^ - /, ''), others: open.length - 1 });
  }
  return result;
}
