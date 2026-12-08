import type { Pool, ResultSetHeader } from 'mysql2/promise';

// Horário de Salvador (America/Bahia) é UTC-03:00 sem horário de verão desde 2019.
const BAHIA_OFFSET_MS = 3 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Data civil de Salvador no instante informado, no formato AAAA-MM-DD. */
export function bahiaDay(now: Date): string {
  return new Date(now.getTime() - BAHIA_OFFSET_MS).toISOString().slice(0, 10);
}

/** Milissegundos até o próximo horário (hora e minuto) em Salvador. Se já passou hoje, vale amanhã. */
export function msUntilBahiaTime(now: Date, hour: number, minute: number): number {
  const local = new Date(now.getTime() - BAHIA_OFFSET_MS);
  const target = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate(), hour, minute) + BAHIA_OFFSET_MS;
  const next = target <= now.getTime() ? target + DAY_MS : target;
  return next - now.getTime();
}

/**
 * Grava, uma vez por dia, o retrato dos contadores de cada espaço da Central.
 * Os contadores são de toda a unidade (sem recorte por pessoa), por isso a coluna `mine`
 * guarda as tarefas abertas com responsável definido, e não as "minhas" de um usuário.
 */
export class CentralSnapshotService {
  constructor(private readonly pool: Pool) {}

  async runDaily(now: Date = new Date()): Promise<number> {
    const day = bahiaDay(now);
    const wall = new Date(now.getTime() - BAHIA_OFFSET_MS);
    const dayStart = new Date(Date.UTC(wall.getUTCFullYear(), wall.getUTCMonth(), wall.getUTCDate()) + BAHIA_OFFSET_MS);
    const dayEnd = new Date(dayStart.getTime() + DAY_MS);
    const [result] = await this.pool.execute<ResultSetHeader>(
      `INSERT INTO law_central_daily_snapshots
          (organization_id, unit_id, space_id, snapshot_day, mine, overdue, due_today, pending_confirmation)
        SELECT wi.organization_id, wi.unit_id, wi.space_id, ?,
          COALESCE(SUM(s.is_terminal = FALSE AND wi.assignee_subject IS NOT NULL), 0),
          COALESCE(SUM(s.is_terminal = FALSE AND wi.due_at < ?), 0),
          COALESCE(SUM(s.is_terminal = FALSE AND wi.due_at >= ? AND wi.due_at < ?), 0),
          COALESCE(SUM(s.is_terminal = FALSE AND wi.assignment_pending), 0)
        FROM law_work_items AS wi
        JOIN law_work_item_types AS t ON t.organization_id = wi.organization_id AND t.unit_id = wi.unit_id
          AND t.space_id = wi.space_id AND t.item_type_id = wi.item_type_id
        JOIN law_workflow_states AS s ON s.organization_id = wi.organization_id AND s.unit_id = wi.unit_id
          AND s.space_id = wi.space_id AND s.workflow_id = wi.workflow_id AND s.state_id = wi.state_id
        WHERE t.code NOT IN ('expedition', 'determination')
        GROUP BY wi.organization_id, wi.unit_id, wi.space_id
        ON DUPLICATE KEY UPDATE mine = VALUES(mine), overdue = VALUES(overdue), due_today = VALUES(due_today),
          pending_confirmation = VALUES(pending_confirmation), captured_at = CURRENT_TIMESTAMP(3)`,
      [day, dayStart, dayStart, dayEnd],
    );
    return result.affectedRows;
  }
}
