import type { Pool, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { DEFAULT_UNIT_TIME_ZONE, msUntilZonedTime, safeTimeZone, zonedDay, zonedDayBounds } from './unit-time-zone.js';

/** Data civil de Salvador (fuso padrão das unidades) no instante informado, no formato AAAA-MM-DD. */
export const bahiaDay = (now: Date): string => zonedDay(now, DEFAULT_UNIT_TIME_ZONE);

/**
 * Milissegundos até o próximo horário (hora e minuto) em Salvador. Se já passou hoje, vale amanhã.
 * Os jobs diários seguem um relógio só, o de Salvador; cada unidade tem o dia do retrato calculado no próprio fuso.
 */
export const msUntilBahiaTime = (now: Date, hour: number, minute: number): number =>
  msUntilZonedTime(now, DEFAULT_UNIT_TIME_ZONE, hour, minute);

export const bahiaDayBounds = (now: Date): { day: string; start: Date; end: Date } => zonedDayBounds(now, DEFAULT_UNIT_TIME_ZONE);

// Mesmas tarefas de `listTasks`: sem expedições e determinações, que são agrupadores.
const FROM_OPEN_ITEMS = `FROM law_work_items AS wi
        JOIN law_work_item_types AS t ON t.organization_id = wi.organization_id AND t.unit_id = wi.unit_id
          AND t.space_id = wi.space_id AND t.item_type_id = wi.item_type_id
        JOIN law_workflow_states AS s ON s.organization_id = wi.organization_id AND s.unit_id = wi.unit_id
          AND s.space_id = wi.space_id AND s.workflow_id = wi.workflow_id AND s.state_id = wi.state_id
        WHERE t.code NOT IN ('expedition', 'determination')`;

/** Só as unidades cujo fuso gravado é um destes (mesma zona depois de validar o valor). */
const IN_ZONES = (count: number) => `JOIN law_units AS u ON u.organization_id = wi.organization_id AND u.unit_id = wi.unit_id
          AND u.time_zone IN (${Array.from({ length: count }, () => '?').join(', ')})`;

/**
 * Grava, uma vez por dia, o retrato da Central: um registro por espaço (unidade inteira)
 * e um por responsável com tarefas no espaço. Repetir no mesmo dia atualiza a linha, sem duplicar.
 *
 * REI-830: o job roda num horário só (00:05 de Salvador, em server.ts), mas o dia do retrato e os cortes de "vencida" e
 * "vence hoje" de cada unidade saem do fuso dela. As unidades são agrupadas por fuso e cada grupo grava numa consulta.
 * Uma unidade a oeste de Salvador (UTC-04:00, por exemplo) recebe o retrato às 23:05 locais do dia que está terminando,
 * gravado com esse dia; uma a leste, à 01:05 local do dia que começa. Agendar por unidade fica para quando houver uma.
 */
export class CentralSnapshotService {
  constructor(private readonly pool: Pool) {}

  /** Fusos gravados nas unidades, agrupados pela zona válida em que cada valor resulta. */
  private async zoneGroups(): Promise<Map<string, string[]>> {
    const [rows] = await this.pool.execute<Array<RowDataPacket & { timeZone: string }>>(
      'SELECT DISTINCT time_zone AS timeZone FROM law_units');
    const groups = new Map<string, string[]>();
    for (const { timeZone } of rows) {
      const zone = safeTimeZone(timeZone);
      groups.set(zone, [...(groups.get(zone) ?? []), timeZone]);
    }
    return groups;
  }

  /** Retrato da unidade: vencidas, vencem hoje e pendentes de confirmação. */
  async runUnitDaily(now: Date = new Date()): Promise<number> {
    let affected = 0;
    for (const [zone, stored] of await this.zoneGroups()) affected += await this.unitDailyIn(zone, stored, now);
    return affected;
  }

  private async unitDailyIn(zone: string, stored: readonly string[], now: Date): Promise<number> {
    const { day, start, end } = zonedDayBounds(now, zone);
    const [result] = await this.pool.execute<ResultSetHeader>(
      `INSERT INTO law_central_daily_snapshots
          (organization_id, unit_id, space_id, snapshot_day, overdue, due_today, pending_confirmation)
        SELECT wi.organization_id, wi.unit_id, wi.space_id, ?,
          COALESCE(SUM(s.is_terminal = FALSE AND wi.due_at < ?), 0),
          COALESCE(SUM(s.is_terminal = FALSE AND wi.due_at >= ? AND wi.due_at < ?), 0),
          COALESCE(SUM(s.is_terminal = FALSE AND wi.assignment_pending), 0)
        ${FROM_OPEN_ITEMS.replace('WHERE', `${IN_ZONES(stored.length)}
        WHERE`)}
        GROUP BY wi.organization_id, wi.unit_id, wi.space_id
        ON DUPLICATE KEY UPDATE overdue = VALUES(overdue), due_today = VALUES(due_today),
          pending_confirmation = VALUES(pending_confirmation), captured_at = CURRENT_TIMESTAMP(3)`,
      [day, start, start, end, ...stored],
    );
    return result.affectedRows;
  }

  /** Retrato por pessoa: tarefas abertas com responsável, com os mesmos três indicadores por pessoa. */
  async runPersonDaily(now: Date = new Date()): Promise<number> {
    let affected = 0;
    for (const [zone, stored] of await this.zoneGroups()) affected += await this.personDailyIn(zone, stored, now);
    return affected;
  }

  private async personDailyIn(zone: string, stored: readonly string[], now: Date): Promise<number> {
    const { day, start, end } = zonedDayBounds(now, zone);
    const [result] = await this.pool.execute<ResultSetHeader>(
      `INSERT INTO law_central_daily_person_snapshots
          (organization_id, unit_id, space_id, assignee_issuer, assignee_subject, snapshot_day,
           open_tasks, overdue, due_today, pending_confirmation)
        SELECT wi.organization_id, wi.unit_id, wi.space_id, wi.assignee_issuer, wi.assignee_subject, ?,
          COALESCE(SUM(s.is_terminal = FALSE), 0),
          COALESCE(SUM(s.is_terminal = FALSE AND wi.due_at < ?), 0),
          COALESCE(SUM(s.is_terminal = FALSE AND wi.due_at >= ? AND wi.due_at < ?), 0),
          COALESCE(SUM(s.is_terminal = FALSE AND wi.assignment_pending), 0)
        ${FROM_OPEN_ITEMS.replace('WHERE', `${IN_ZONES(stored.length)}
        WHERE`)} AND wi.assignee_issuer IS NOT NULL
        GROUP BY wi.organization_id, wi.unit_id, wi.space_id, wi.assignee_issuer, wi.assignee_subject
        ON DUPLICATE KEY UPDATE open_tasks = VALUES(open_tasks), overdue = VALUES(overdue),
          due_today = VALUES(due_today), pending_confirmation = VALUES(pending_confirmation),
          captured_at = CURRENT_TIMESTAMP(3)`,
      [day, start, start, end, ...stored],
    );
    return result.affectedRows;
  }

  /** Executa os dois retratos do dia; o de pessoas roda mesmo se o da unidade falhar. */
  async runDaily(now: Date = new Date()): Promise<void> {
    try {
      await this.runUnitDaily(now);
    } finally {
      await this.runPersonDaily(now);
    }
  }
}
