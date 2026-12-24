import type { Pool, RowDataPacket } from 'mysql2/promise';
import type { LawProcessDailySeries } from '@fokus/contracts';
import type { LawSession } from '@fokus/auth';
import type { LawRole } from './authorization.js';
import { isActiveSituation, movementEntries, processSituation } from './processes.js';
import { activeUnitsIn, activeUnitZones, addCivilDays, namedZonedDayBounds, unitTimeZones, zonedDay, type UnitTimeZoneSource } from './unit-time-zone.js';

/** Dias refeitos a cada execução: o DataJud publica andamentos com atraso. */
export const MOVEMENT_WINDOW_DAYS = 90;
/** Hoje e a janela de andamentos inteira, que termina ontem. */
export const DAILY_SERIES_MAX_DAYS = MOVEMENT_WINDOW_DAYS + 1;
/** "Prazos em 5 dias": de hoje até o quinto dia seguinte, inclusive. */
export const DUE_SOON_DAYS = 5;
const LEVELS = [0, 1, 2, 3, 4, 5] as const;

export class InvalidDailySeriesError extends Error {}

type UnitRef = { organizationId: string; unitId: string };
export type DailyProcessRow = { level: number; manualSituation: string | null; datajudEntries: unknown };

/** Processos ativos por nível de sigilo, com a mesma situação do painel de Processos. */
export function activeByLevel(rows: readonly DailyProcessRow[]): Map<number, number> {
  const counts = new Map<number, number>();
  for (const row of rows) if (isActiveSituation(processSituation(row))) counts.set(row.level, (counts.get(row.level) ?? 0) + 1);
  return counts;
}

/**
 * Andamentos por dia e nível, só nos dias de `from` a `to` (inclusive). Chave `dia|nível`. O dia sai do instante do
 * andamento no fuso da unidade; `date` é o dia em UTC e só vale quando a fonte não informou a hora.
 */
export function movementsByDay(rows: readonly DailyProcessRow[], from: string, to: string, zone: string): Map<string, number> {
  const counts = new Map<string, number>();
  for (const row of rows) {
    for (const { at, date } of movementEntries(row.datajudEntries)) {
      const instant = at ? new Date(at) : null;
      const day = instant && !Number.isNaN(instant.getTime()) ? zonedDay(instant, zone) : date;
      if (!day || day < from || day > to) continue;
      const key = `${day}|${row.level}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }
  return counts;
}

/**
 * Maior nível de sigilo somado para o papel, com a mesma regra de `processVisibilitySql`. A inclusão individual em
 * processo sigiloso não entra: a série é um total por nível e não sabe de qual processo veio cada unidade.
 */
export function seriesLevelFor(role: LawRole): number {
  if (role === 'judge' || role === 'lead') return 5;
  return role === 'server' ? 1 : 0;
}

/**
 * Registro diário do painel do Início (REI-895). As contagens do dia são gravadas uma vez e não mudam: a primeira
 * execução do dia vale, e as seguintes não alteram nada. Os andamentos dos últimos 90 dias são sempre refeitos.
 */
export class ProcessDailyRecorder {
  constructor(private readonly pool: Pool) {}

  /** Só os andamentos, de todas as unidades: podem ser refeitos a qualquer hora, ao contrário das contagens do dia. */
  async refreshMovements(now: Date = new Date()): Promise<void> {
    await this.each(await activeUnitZones(this.pool), now, false);
  }

  /** O registro do dia das unidades do fuso: contagens e andamentos. */
  async runInZone(zone: string, now: Date = new Date()): Promise<void> {
    await this.each([zone], now, true);
  }

  /** Uma unidade com falha não impede as outras; as falhas sobem juntas no fim, para o registro do job. */
  private async each(zones: readonly string[], now: Date, counts: boolean): Promise<void> {
    const failures: unknown[] = [];
    for (const zone of zones) {
      for (const unit of await activeUnitsIn(this.pool, zone)) {
        try { await this.record(unit, zone, now, counts); } catch (error) { failures.push(error); }
      }
    }
    if (failures.length) throw new AggregateError(failures, `Registro diário de processos falhou em ${failures.length} unidade(s).`);
  }

  private async record(unit: UnitRef, zone: string, now: Date, counts: boolean): Promise<void> {
    const today = zonedDay(now, zone);
    // Sem filtrar a consulta por `done`: a que voltou à fila para renovar mantém o último resultado, e ignorá-lo gravaria
    // de vez um processo arquivado como ativo.
    const [rows] = await this.pool.execute<Array<RowDataPacket & DailyProcessRow>>(`
      SELECT p.confidentiality_level AS level, p.manual_situation AS manualSituation, c.result_entries AS datajudEntries
      FROM law_processes AS p
      LEFT JOIN law_court_consultations AS c ON c.organization_id = p.organization_id AND c.unit_id = p.unit_id
        AND c.process_id = p.process_id AND c.source = 'datajud'
      WHERE p.organization_id = ? AND p.unit_id = ?`, [unit.organizationId, unit.unitId]);
    if (counts) await this.recordCounts(unit, zone, today, rows);
    await this.recordMovements(unit, zone, today, rows);
  }

  private async recordCounts(unit: UnitRef, zone: string, today: string, rows: readonly DailyProcessRow[]): Promise<void> {
    const active = activeByLevel(rows);
    // Mesmas tarefas de `listTasks` no escopo `all`: espaços ativos, sem agrupadores, com o sigilo do processo efetivo.
    const [dueRows] = await this.pool.execute<Array<RowDataPacket & { level: number; total: number | string }>>(`
      SELECT p.confidentiality_level AS level, COUNT(*) AS total
      FROM law_work_items AS wi
      JOIN law_work_spaces AS sp ON sp.organization_id = wi.organization_id AND sp.unit_id = wi.unit_id
        AND sp.space_id = wi.space_id AND sp.status = 'active'
      JOIN law_work_item_types AS t ON t.organization_id = wi.organization_id AND t.unit_id = wi.unit_id
        AND t.space_id = wi.space_id AND t.item_type_id = wi.item_type_id
      JOIN law_workflow_states AS s ON s.organization_id = wi.organization_id AND s.unit_id = wi.unit_id
        AND s.space_id = wi.space_id AND s.workflow_id = wi.workflow_id AND s.state_id = wi.state_id
      LEFT JOIN law_work_items AS parent ON parent.organization_id = wi.organization_id AND parent.unit_id = wi.unit_id
        AND parent.space_id = wi.space_id AND parent.work_item_id = wi.parent_item_id
      JOIN law_processes AS p ON p.organization_id = wi.organization_id AND p.unit_id = wi.unit_id
        AND p.process_id = COALESCE(parent.process_id, wi.process_id)
      WHERE wi.organization_id = ? AND wi.unit_id = ? AND t.code NOT IN ('expedition', 'determination')
        AND s.is_terminal = FALSE AND wi.due_at >= ? AND wi.due_at < ?
      GROUP BY p.confidentiality_level`,
    [unit.organizationId, unit.unitId, namedZonedDayBounds(today, zone).start, namedZonedDayBounds(addCivilDays(today, DUE_SOON_DAYS), zone).end]);
    const due = new Map(dueRows.map((row) => [Number(row.level), Number(row.total)]));
    // Uma linha por nível, mesmo zerada: assim um dia gravado com zero não se confunde com um dia sem registro.
    await this.pool.execute(`INSERT INTO law_process_daily_counts
        (organization_id, unit_id, snapshot_day, confidentiality_level, active_processes, due_soon_tasks)
      VALUES ${LEVELS.map(() => '(?, ?, ?, ?, ?, ?)').join(', ')}
      ON DUPLICATE KEY UPDATE active_processes = active_processes`,
    LEVELS.flatMap((level) => [unit.organizationId, unit.unitId, today, level, active.get(level) ?? 0, due.get(level) ?? 0]));
  }

  private async recordMovements(unit: UnitRef, zone: string, today: string, rows: readonly DailyProcessRow[]): Promise<void> {
    // Sem nenhuma consulta concluída não se sabe quantos andamentos houve: fica a lacuna, não um zero.
    if (!rows.some((row) => row.datajudEntries !== null)) return;
    const from = addCivilDays(today, -MOVEMENT_WINDOW_DAYS);
    const counts = movementsByDay(rows, from, addCivilDays(today, -1), zone);
    const cells = Array.from({ length: MOVEMENT_WINDOW_DAYS }, (_, offset) => addCivilDays(from, offset))
      .flatMap((day) => LEVELS.map((level) => [unit.organizationId, unit.unitId, day, level, counts.get(`${day}|${level}`) ?? 0]));
    await this.pool.execute(`INSERT INTO law_process_daily_movements
        (organization_id, unit_id, movement_day, confidentiality_level, movements)
      VALUES ${cells.map(() => '(?, ?, ?, ?, ?)').join(', ')}
      ON DUPLICATE KEY UPDATE movements = VALUES(movements), captured_at = CURRENT_TIMESTAMP(3)`, cells.flat());
  }
}

type CountRow = RowDataPacket & { day: string; active: number | string; dueSoon: number | string };
type MovementRow = RowDataPacket & { day: string; movements: number | string };

export class ProcessDailySeriesService {
  constructor(
    private readonly pool: Pool,
    private readonly now: () => Date = () => new Date(),
    private readonly zones: UnitTimeZoneSource = unitTimeZones(pool),
  ) {}

  /** Série de `days` dias civis terminando hoje. Dia sem registro vem nulo; `readsTasks` falso omite os prazos. */
  async series(session: LawSession, role: LawRole, days: number, readsTasks: boolean): Promise<LawProcessDailySeries> {
    if (!Number.isInteger(days) || days < 1 || days > DAILY_SERIES_MAX_DAYS) throw new InvalidDailySeriesError();
    const timeZone = await this.zones.zoneOf(session.tenant);
    const to = zonedDay(this.now(), timeZone);
    const from = addCivilDays(to, 1 - days);
    const scope = [seriesLevelFor(role), session.tenant.organizationId, session.tenant.unitId, from, to];
    const [counts] = await this.pool.execute<CountRow[]>(`SELECT DATE_FORMAT(x.snapshot_day, '%Y-%m-%d') AS day,
        SUM(IF(x.confidentiality_level <= ?, x.active_processes, 0)) AS active,
        SUM(IF(x.confidentiality_level <= ?, x.due_soon_tasks, 0)) AS dueSoon
      FROM law_process_daily_counts AS x
      WHERE x.organization_id = ? AND x.unit_id = ? AND x.snapshot_day BETWEEN ? AND ?
      GROUP BY x.snapshot_day`, [scope[0]!, ...scope]);
    const [movements] = await this.pool.execute<MovementRow[]>(`SELECT DATE_FORMAT(x.movement_day, '%Y-%m-%d') AS day,
        SUM(IF(x.confidentiality_level <= ?, x.movements, 0)) AS movements
      FROM law_process_daily_movements AS x
      WHERE x.organization_id = ? AND x.unit_id = ? AND x.movement_day BETWEEN ? AND ?
      GROUP BY x.movement_day`, scope);
    const countByDay = new Map(counts.map((row) => [row.day, row]));
    const movementByDay = new Map(movements.map((row) => [row.day, Number(row.movements)]));
    return {
      timeZone, from, to,
      days: Array.from({ length: days }, (_, offset) => {
        const day = addCivilDays(from, offset);
        const count = countByDay.get(day);
        return {
          day,
          activeProcesses: count ? Number(count.active) : null,
          dueSoonTasks: count && readsTasks ? Number(count.dueSoon) : null,
          movements: movementByDay.get(day) ?? null,
        };
      }),
    };
  }
}
