import type { LawSession } from '@fokus/auth';
import { randomUUID } from 'node:crypto';
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { recordAudit } from './audit-log.js';
import type { UnitCalendar } from './agenda.js';
import { ExpeditionService } from './expeditions.js';
import { formatCnjNumber } from './processes.js';
import { calendarDayOf, loadUnitCalendar, REVIEW_LOOKBACK_DAYS, reviewDeadline, systemActor, type UnitScope } from './unit-calendar.js';
import { addCivilDays, namedZonedDayBounds } from './unit-time-zone.js';

/** Ator técnico das revisões. A barra não existe nos identificadores do Cloud, então não colide com conta real. */
export const REVIEW_SUBJECT = 'system/control-reviews';
/** Outra execução abriu, ou o registro mudou, entre a leitura e a gravação. */
class ReviewNotDueError extends Error {}

type DueRow = RowDataPacket & { organizationId: string; unitId: string; listId: string; listName: string; alertDays: number | null; spaceId: string; sectorId: string;
  recordId: string | null; custodyId: string | null; cnjDigits: string; baseOn: string; nextReviewOn: string };

const openTask = `EXISTS (SELECT 1 FROM law_work_items AS wi
  JOIN law_workflow_states AS st ON st.organization_id = wi.organization_id AND st.unit_id = wi.unit_id AND st.space_id = wi.space_id AND st.workflow_id = wi.workflow_id AND st.state_id = wi.state_id AND st.is_terminal = FALSE
  WHERE wi.organization_id = rv.organization_id AND wi.unit_id = rv.unit_id AND wi.space_id = rv.space_id AND wi.work_item_id = rv.task_id)`;
const from = (kind: 'record' | 'custody') => (kind === 'record'
  ? `SELECT l.organization_id AS organizationId, l.unit_id AS unitId, l.list_id AS listId, l.name AS listName, l.alert_days AS alertDays, l.review_space_id AS spaceId, l.review_sector_id AS sectorId,
      r.record_id AS recordId, NULL AS custodyId, p.cnj_digits AS cnjDigits, DATE_FORMAT(r.base_on, '%Y-%m-%d') AS baseOn, DATE_FORMAT(r.next_review_on, '%Y-%m-%d') AS nextReviewOn
    FROM law_control_lists AS l
    JOIN law_control_list_records AS r ON r.organization_id = l.organization_id AND r.unit_id = l.unit_id AND r.list_id = l.list_id AND r.closed_on IS NULL AND r.next_review_on IS NOT NULL
    JOIN law_processes AS p ON p.organization_id = r.organization_id AND p.unit_id = r.unit_id AND p.process_id = r.process_id
    WHERE l.source = 'manual' AND r.next_review_on <= DATE_ADD(?, INTERVAL COALESCE(l.alert_days, 0) + ${REVIEW_LOOKBACK_DAYS + 1} DAY) AND NOT EXISTS (SELECT 1 FROM law_control_list_reviews AS rv
      WHERE rv.organization_id = r.organization_id AND rv.unit_id = r.unit_id AND rv.record_id = r.record_id AND (rv.base_on = r.base_on OR ${openTask}))`
  : `SELECT l.organization_id AS organizationId, l.unit_id AS unitId, l.list_id AS listId, l.name AS listName, l.alert_days AS alertDays, l.review_space_id AS spaceId, l.review_sector_id AS sectorId,
      NULL AS recordId, c.custody_id AS custodyId, p.cnj_digits AS cnjDigits, DATE_FORMAT(c.review_base_on, '%Y-%m-%d') AS baseOn, DATE_FORMAT(DATE_ADD(c.review_base_on, INTERVAL l.review_days DAY), '%Y-%m-%d') AS nextReviewOn
    FROM law_control_lists AS l
    JOIN law_person_custodies AS c ON c.organization_id = l.organization_id AND c.unit_id = l.unit_id AND c.ended_on IS NULL AND c.custody_type = 'preventive' AND c.process_id IS NOT NULL
    JOIN law_processes AS p ON p.organization_id = c.organization_id AND p.unit_id = c.unit_id AND p.process_id = c.process_id
    WHERE l.source = 'custody' AND l.review_days IS NOT NULL AND DATE_ADD(c.review_base_on, INTERVAL l.review_days DAY) <= DATE_ADD(?, INTERVAL COALESCE(l.alert_days, 0) + ${REVIEW_LOOKBACK_DAYS + 1} DAY)
      AND NOT EXISTS (SELECT 1 FROM law_control_list_reviews AS rv
      WHERE rv.organization_id = c.organization_id AND rv.unit_id = c.unit_id AND rv.custody_id = c.custody_id AND (rv.base_on = c.review_base_on OR ${openTask}))`)
  + ` AND l.archived_at IS NULL AND l.review_sector_id IS NOT NULL
    AND EXISTS (SELECT 1 FROM law_work_spaces AS sp WHERE sp.organization_id = l.organization_id AND sp.unit_id = l.unit_id AND sp.space_id = l.review_space_id AND sp.status = 'active')
    AND (? IS NULL OR (l.organization_id = ? AND l.unit_id = ?))`;

/**
 * Abre a expedição de revisão (Jorge, 27/12/2026) de cada registro ou prisão preventiva que entrou no prazo de aviso da lista, para o setor
 * responsável. Uma por ciclo: se for cancelada, o sistema não insiste, e o registro continua em destaque na lista.
 */
export class ControlReviewOpener {
  constructor(private readonly pool: Pool, private readonly now: () => Date = () => new Date()) {}

  /** `limit` serve à chamada feita dentro de uma requisição; o restante fica para a rotina de hora em hora. */
  async run(scope?: UnitScope, limit = Infinity): Promise<number> {
    // Folga de um dia: o corte exato, no fuso de cada unidade, vem adiante.
    const values = [this.now().toISOString().slice(0, 10), scope?.organizationId ?? null, scope?.organizationId ?? null, scope?.unitId ?? null];
    const due: DueRow[] = [];
    for (const kind of ['record', 'custody'] as const) due.push(...(await this.pool.execute<DueRow[]>(from(kind), values))[0]);
    due.sort((a, b) => a.nextReviewOn.localeCompare(b.nextReviewOn));
    const calendars = new Map<string, UnitCalendar>();
    const failures: unknown[] = [];
    let opened = 0;
    for (const row of due) {
      if (opened >= limit) break;
      try {
        const unit = { organizationId: row.organizationId, unitId: row.unitId };
        const key = `${unit.organizationId}/${unit.unitId}`;
        const calendar = calendars.get(key) ?? await loadUnitCalendar(this.pool, unit, addCivilDays(due[0]!.nextReviewOn, -REVIEW_LOOKBACK_DAYS), addCivilDays(due.at(-1)!.nextReviewOn, 1));
        calendars.set(key, calendar);
        const today = calendarDayOf(this.now(), calendar.zone);
        const deadline = reviewDeadline(calendar, row.nextReviewOn);
        if (addCivilDays(deadline, -Number(row.alertDays ?? 0)) > today) continue;
        const dueOn = deadline >= today ? deadline : row.nextReviewOn >= today ? row.nextReviewOn : today;
        await this.open(row, new Date(namedZonedDayBounds(dueOn, calendar.zone).end.getTime() - 1000));
        opened += 1;
      } catch (error) { if (!(error instanceof ReviewNotDueError)) failures.push(error); }
    }
    // Uma falha não impede as outras revisões, mas aparece no registro da rotina.
    if (failures.length) throw new AggregateError(failures, `${failures.length} revisões de lista de controle não foram abertas`);
    return opened;
  }

  private async open(row: DueRow, dueAt: Date): Promise<void> {
    const actor = await systemActor(this.pool, row, REVIEW_SUBJECT, 'Revisões das listas de controle (sistema)');
    const session = { issuer: actor.issuer, subject: actor.subject, tenant: { organizationId: row.organizationId, unitId: row.unitId } } as LawSession;
    await new ExpeditionService(this.pool).openBySystem(session, row.spaceId, {
      processCnj: formatCnjNumber(row.cnjDigits), origin: 'Lista de controle', priority: 'high', determinationTitle: `Revisão: ${row.listName}`,
      tasks: [{ title: `Revisar ${row.listName}`, dueAt: dueAt.toISOString() }],
    }, row.sectorId, (connection, expeditionId, [taskId]) => this.register(connection, session, row, expeditionId, taskId!));
  }

  /** Liga a expedição ao ciclo, na transação em que ela nasce. A chave única impede a segunda. */
  private async register(connection: PoolConnection, session: LawSession, row: DueRow, expeditionId: string, taskId: string): Promise<void> {
    const scope = [row.organizationId, row.unitId];
    // A lista pode ter sido arquivada, ou ficado sem setor, depois da seleção. Travada até o fim: arquivar espera esta revisão existir, e então recusa.
    const [list] = await connection.execute<RowDataPacket[]>(`SELECT 1 FROM law_control_lists WHERE organization_id = ? AND unit_id = ? AND list_id = ?
      AND archived_at IS NULL AND review_space_id = ? AND review_sector_id = ? FOR SHARE`, [...scope, row.listId, row.spaceId, row.sectorId]);
    if (!list.length) throw new ReviewNotDueError();
    const [current] = await connection.execute<RowDataPacket[]>(row.recordId
      ? 'SELECT 1 FROM law_control_list_records WHERE organization_id = ? AND unit_id = ? AND record_id = ? AND base_on = ? AND closed_on IS NULL FOR SHARE'
      : `SELECT 1 FROM law_person_custodies WHERE organization_id = ? AND unit_id = ? AND custody_id = ? AND review_base_on = ? AND ended_on IS NULL AND custody_type = 'preventive' FOR SHARE`,
    [...scope, row.recordId ?? row.custodyId, row.baseOn]);
    if (!current.length) throw new ReviewNotDueError();
    const reviewId = randomUUID();
    try {
      await connection.execute(`INSERT INTO law_control_list_reviews (organization_id, unit_id, review_id, list_id, record_id, custody_id, base_on, space_id, expedition_id, task_id)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [...scope, reviewId, row.listId, row.recordId, row.custodyId, row.baseOn, row.spaceId, expeditionId, taskId]);
    } catch (error) {
      if ((error as { code?: string }).code === 'ER_DUP_ENTRY') throw new ReviewNotDueError();
      throw error;
    }
    await recordAudit(connection, session, { action: 'work.control_list.review_opened', resourceType: 'control_list', resourceId: row.listId, data: { reviewId, expeditionId, taskId, reviewOn: row.nextReviewOn } });
  }
}
