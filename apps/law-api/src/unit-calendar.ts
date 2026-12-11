import { randomUUID } from 'node:crypto';
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { UnitCalendar, addDays, type CalendarEvent } from './agenda.js';

/**
 * Prazos e Agenda (REI-717). Os prazos continuam em dias corridos; o vencimento que cai em dia sem expediente da unidade
 * (fim de semana, feriado, recesso, dia sem expediente) passa para o próximo dia útil, mantendo a hora (CPP, art. 798, § 3º).
 * Esta é a única função de calendário usada pela criação de tarefas, pelo ajuste das abertas, pelas etapas e pela escalada.
 */
const DAY_MS = 86_400_000;
/** A Bahia não tem horário de verão desde 2019: o dia de calendário da vara é o do fuso fixo UTC−03:00. */
const BAHIA_OFFSET_MS = -3 * 3_600_000;
/** Janela depois do vencimento em que se procura o próximo dia útil; cobre um recesso de um ano inteiro. */
const LOOKAHEAD_DAYS = 400;

export type UnitScope = { organizationId: string; unitId: string };

export const calendarDayOf = (instant: Date): string => new Date(instant.getTime() + BAHIA_OFFSET_MS).toISOString().slice(0, 10);

/** O vencimento no próximo dia útil, com a mesma hora do dia (no fuso da vara). */
export function adjustToBusinessDay(calendar: UnitCalendar, due: Date): Date {
  const day = calendarDayOf(due);
  const next = calendar.nextBusinessDay(day);
  if (next === day) return due;
  const shift = Math.round((Date.parse(`${next}T00:00:00Z`) - Date.parse(`${day}T00:00:00Z`)) / DAY_MS);
  return new Date(due.getTime() + shift * DAY_MS);
}

/** Dias úteis de atraso: os dias úteis depois do dia do vencimento, até hoje, contando hoje. */
export function overdueBusinessDays(calendar: UnitCalendar, due: Date, now: Date): number {
  const dueDay = calendarDayOf(due);
  const today = calendarDayOf(now);
  if (today <= dueDay) return 0;
  return calendar.businessDaysBetween(addDays(dueDay, 1), today);
}

type Queryable = Pick<Pool, 'execute'> | Pick<PoolConnection, 'execute'>;

/** Carrega o calendário da unidade de `from` até `to` (datas AAAA-MM-DD), sem sessão: serve também às rotinas do servidor. */
export async function loadUnitCalendar(db: Queryable, scope: UnitScope, from: string, to: string): Promise<UnitCalendar> {
  const [rows] = await db.execute<Array<RowDataPacket & Pick<CalendarEvent, 'coverage'> & { startsOn: string; endsOn: string }>>(
    `SELECT DATE_FORMAT(starts_on, '%Y-%m-%d') AS startsOn, DATE_FORMAT(ends_on, '%Y-%m-%d') AS endsOn, coverage
     FROM law_unit_calendar_events WHERE organization_id = ? AND unit_id = ? AND starts_on <= ? AND ends_on >= ?`,
  [scope.organizationId, scope.unitId, to, from]);
  return new UnitCalendar(rows);
}

/** Calendário que cobre os vencimentos dados e a procura do próximo dia útil depois deles. */
export function loadCalendarFor(db: Queryable, scope: UnitScope, dues: readonly Date[], now = new Date()): Promise<UnitCalendar> {
  const days = [...dues.map(calendarDayOf), calendarDayOf(now)].sort();
  return loadUnitCalendar(db, scope, days[0]!, addDays(days[days.length - 1]!, LOOKAHEAD_DAYS));
}

/** Quem está afastado em `day` (AAAA-MM-DD, dia da vara): fica fora da distribuição automática (REI-718). */
export async function absentSubjectsOn(db: Queryable, scope: UnitScope, day: string): Promise<Set<string>> {
  const [rows] = await db.execute<Array<RowDataPacket & { subject: string }>>(`SELECT DISTINCT subject FROM law_staff_absences
    WHERE organization_id = ? AND unit_id = ? AND starts_on <= ? AND ends_on >= ?`, [scope.organizationId, scope.unitId, day, day]);
  return new Set(rows.map((row) => row.subject));
}

type OpenTaskRow = RowDataPacket & { organizationId: string; unitId: string; spaceId: string; taskId: string; dueAt: Date };

/**
 * Transição (REI-717): leva ao próximo dia útil as tarefas abertas cujo vencimento caiu em dia sem expediente, com registro
 * no histórico de cada uma. Roda quando a chefia cria ou altera um evento da Agenda e, de tempos em tempos, no servidor.
 * Não devolve a data ao apagar um evento: o prazo já informado a quem cumpre não volta atrás sozinho.
 */
export class DeadlineAdjuster {
  constructor(private readonly pool: Pool) {}

  async run(scope?: UnitScope): Promise<number> {
    const [rows] = await this.pool.execute<OpenTaskRow[]>(`SELECT wi.organization_id AS organizationId, wi.unit_id AS unitId,
        wi.space_id AS spaceId, wi.work_item_id AS taskId, wi.due_at AS dueAt
      FROM law_work_items AS wi
      JOIN law_workflow_states AS s ON s.organization_id = wi.organization_id AND s.unit_id = wi.unit_id AND s.space_id = wi.space_id
        AND s.workflow_id = wi.workflow_id AND s.state_id = wi.state_id AND s.is_terminal = FALSE
      WHERE wi.due_at IS NOT NULL AND wi.parent_item_id IS NOT NULL
        AND (? IS NULL OR (wi.organization_id = ? AND wi.unit_id = ?))`,
    [scope?.organizationId ?? null, scope?.organizationId ?? null, scope?.unitId ?? null]);
    const byUnit = new Map<string, OpenTaskRow[]>();
    for (const row of rows) byUnit.set(`${row.organizationId}/${row.unitId}`, [...(byUnit.get(`${row.organizationId}/${row.unitId}`) ?? []), row]);
    let adjusted = 0;
    for (const tasks of byUnit.values()) {
      const unit = { organizationId: tasks[0]!.organizationId, unitId: tasks[0]!.unitId };
      const calendar = await loadCalendarFor(this.pool, unit, tasks.map((task) => new Date(task.dueAt)));
      const moves = tasks.map((task) => ({ task, to: adjustToBusinessDay(calendar, new Date(task.dueAt)) }))
        .filter(({ task, to }) => to.getTime() !== new Date(task.dueAt).getTime());
      if (!moves.length) continue;
      const connection = await this.pool.getConnection();
      try {
        await connection.beginTransaction();
        for (const { task, to } of moves) {
          const [updated] = await connection.execute<RowDataPacket[] & { affectedRows: number }>(`UPDATE law_work_items SET due_at = ?
            WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND work_item_id = ? AND due_at = ?`,
          [to, task.organizationId, task.unitId, task.spaceId, task.taskId, task.dueAt]);
          if ((updated as unknown as { affectedRows: number }).affectedRows !== 1) continue;
          await connection.execute(`INSERT INTO law_audit_events
            (event_id, organization_id, unit_id, actor_issuer, actor_subject, action_code, resource_type, resource_id, event_data)
            VALUES (?, ?, ?, 'system', 'unit-calendar', 'work.task.updated', 'work_item', ?, ?)`,
          [randomUUID(), task.organizationId, task.unitId, task.taskId, JSON.stringify({
            reason: 'unit_calendar', changes: { dueAt: { from: new Date(task.dueAt).toISOString(), to: to.toISOString() } },
          })]);
          adjusted += 1;
        }
        await connection.commit();
      } catch (error) { await connection.rollback(); throw error; } finally { connection.release(); }
    }
    return adjusted;
  }
}
