import { randomUUID } from 'node:crypto';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import type { UnitCalendar } from './agenda.js';
import { loadCalendarFor, overdueBusinessDays } from './unit-calendar.js';
import { activeUnitsIn } from './unit-time-zone.js';
import { TASK_PRIORITIES, escalatedPriority, type TaskPriority } from './task-models.js';

type DueRow = RowDataPacket & {
  organizationId: string; unitId: string; spaceId: string; taskId: string; current: TaskPriority; base: TaskPriority;
  daysPerLevel: number; dueAt: Date; levels: number;
};

/**
 * Subida de prioridade por atraso (REI-662). A cada `days_per_level` dias corridos de prazo vencido, a tarefa nascida de um modelo
 * sobe um nível a partir da prioridade com que nasceu, até o máximo. Nunca baixa a prioridade que a chefia já tenha elevado.
 * Cada subida fica no histórico e vira aviso para quem está alocado.
 */
export class TaskEscalationService {
  constructor(private readonly pool: Pool) {}

  /** Percorre as tarefas abertas e vencidas acompanhadas e devolve quantas subiram. Repetir a rotina no mesmo dia não sobe de novo. */
  async runDue(now = new Date(), zone?: string): Promise<number> {
    const [rows] = await this.pool.execute<DueRow[]>(`SELECT tr.organization_id AS organizationId, tr.unit_id AS unitId, tr.space_id AS spaceId,
        tr.task_id AS taskId, wi.priority AS current, tr.base_priority AS base, tr.days_per_level AS daysPerLevel, wi.due_at AS dueAt,
        tr.escalated_levels AS levels
      FROM law_task_model_tracking AS tr
      JOIN law_work_items AS wi ON wi.organization_id = tr.organization_id AND wi.unit_id = tr.unit_id AND wi.space_id = tr.space_id
        AND wi.work_item_id = tr.task_id
      JOIN law_workflow_states AS s ON s.organization_id = wi.organization_id AND s.unit_id = wi.unit_id AND s.space_id = wi.space_id
        AND s.workflow_id = wi.workflow_id AND s.state_id = wi.state_id AND s.is_terminal = FALSE
      WHERE wi.due_at IS NOT NULL AND wi.due_at < ?`, [now]);
    // `zone`: só as unidades daquele fuso (o job diário roda à meia-noite de cada zona, REI-836).
    const units = zone === undefined ? null : new Set((await activeUnitsIn(this.pool, zone)).map((unit) => `${unit.organizationId}/${unit.unitId}`));
    const due = units ? rows.filter((row) => units.has(`${row.organizationId}/${row.unitId}`)) : rows;
    let raised = 0;
    // Dias vencidos contam só os úteis da unidade (REI-717): fim de semana, feriado e recesso não aceleram a subida.
    const calendars = new Map<string, UnitCalendar>();
    for (const row of due) {
      const key = `${row.organizationId}/${row.unitId}`;
      if (!calendars.has(key)) {
        const unitDues = due.filter((other) => other.organizationId === row.organizationId && other.unitId === row.unitId).map((other) => new Date(other.dueAt));
        calendars.set(key, await loadCalendarFor(this.pool, row, unitDues, now));
      }
      const overdueDays = overdueBusinessDays(calendars.get(key)!, new Date(row.dueAt), now);
      const target = escalatedPriority(row.base, overdueDays, Number(row.daysPerLevel));
      const levels = TASK_PRIORITIES.indexOf(target) - TASK_PRIORITIES.indexOf(row.base);
      if (TASK_PRIORITIES.indexOf(target) <= TASK_PRIORITIES.indexOf(row.current)) continue;
      const connection = await this.pool.getConnection();
      try {
        await connection.beginTransaction();
        // Só sobe se ninguém mudou a prioridade desde a leitura.
        const [updated] = await connection.execute<RowDataPacket[] & { affectedRows: number }>(`UPDATE law_work_items SET priority = ?
          WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND work_item_id = ? AND priority = ?`,
        [target, row.organizationId, row.unitId, row.spaceId, row.taskId, row.current]);
        if ((updated as unknown as { affectedRows: number }).affectedRows === 1) {
          await connection.execute(`UPDATE law_task_model_tracking SET escalated_levels = ?
            WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND task_id = ?`,
          [levels, row.organizationId, row.unitId, row.spaceId, row.taskId]);
          await connection.execute(`INSERT INTO law_task_priority_history
            (event_id, organization_id, unit_id, space_id, task_id, from_priority, to_priority, overdue_days, reason)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'overdue_escalation')`,
          [randomUUID(), row.organizationId, row.unitId, row.spaceId, row.taskId, row.current, target, overdueDays]);
          raised += 1;
        }
        await connection.commit();
      } catch (error) { await connection.rollback(); throw error; } finally { connection.release(); }
    }
    return raised;
  }
}
