import type { Pool, RowDataPacket } from 'mysql2/promise';
import type { LawIdleExpedition } from '@fokus/contracts';
import { civilDaysBetween, zonedDay, zonedDayBounds } from './unit-time-zone.js';

/**
 * Expedições em espera dos processos parados (Jorge, 31/12/2026). Uma carta precatória ou um ofício sem resposta explica por que o juiz ainda
 * não decidiu; sem ela, o processo foi esquecido. "Em espera" é a expedição aberta, ainda não concluída nem cancelada. Por processo, vale a
 * aberta há mais tempo, com a quantidade das outras. Não confere sigilo: quem chama já filtrou os processos que o perfil alcança.
 */
export async function waitingExpeditions(pool: Pick<Pool, 'execute'>, tenant: { organizationId: string; unitId: string }, zone: string, now: Date): Promise<Map<string, LawIdleExpedition>> {
  const [rows] = await pool.execute<Array<RowDataPacket & { processId: string; title: string | null; createdAt: Date; overdue: number }>>(`
    SELECT wi.process_id AS processId, wi.title, wi.created_at AS createdAt, EXISTS (
        SELECT 1 FROM law_work_items AS c
        JOIN law_workflow_states AS cs ON cs.organization_id = c.organization_id AND cs.unit_id = c.unit_id AND cs.space_id = c.space_id AND cs.workflow_id = c.workflow_id AND cs.state_id = c.state_id
        WHERE c.organization_id = wi.organization_id AND c.unit_id = wi.unit_id AND c.space_id = wi.space_id AND c.parent_item_id = wi.work_item_id AND cs.is_terminal = FALSE AND c.due_at < ?) AS overdue
    FROM law_work_items AS wi
    JOIN law_work_item_types AS t ON t.organization_id = wi.organization_id AND t.unit_id = wi.unit_id AND t.space_id = wi.space_id AND t.item_type_id = wi.item_type_id AND t.code = 'expedition'
    JOIN law_workflow_states AS s ON s.organization_id = wi.organization_id AND s.unit_id = wi.unit_id AND s.space_id = wi.space_id AND s.workflow_id = wi.workflow_id AND s.state_id = wi.state_id AND s.is_terminal = FALSE
    JOIN law_work_spaces AS ws ON ws.organization_id = wi.organization_id AND ws.unit_id = wi.unit_id AND ws.space_id = wi.space_id AND ws.status = 'active'
    WHERE wi.organization_id = ? AND wi.unit_id = ? AND wi.process_id IS NOT NULL
    ORDER BY wi.created_at, wi.work_item_id`, [zonedDayBounds(now, zone).start, tenant.organizationId, tenant.unitId]);
  const today = zonedDay(now, zone);
  const found = new Map<string, LawIdleExpedition>();
  for (const row of rows) {
    const first = found.get(row.processId);
    if (first) { first.others += 1; continue; }
    const since = zonedDay(new Date(row.createdAt), zone);
    found.set(row.processId, { title: row.title?.trim() || 'Expedição sem título', since, days: Math.max(civilDaysBetween(since, today), 0), overdue: Boolean(Number(row.overdue)), others: 0 });
  }
  return found;
}
