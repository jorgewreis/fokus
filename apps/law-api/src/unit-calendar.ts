import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { UnitCalendar, addDays, type CalendarEvent } from './agenda.js';
import { DEFAULT_UNIT_TIME_ZONE, activeUnitsIn, addCivilDays, safeTimeZone, zonedDay, zonedDayStart } from './unit-time-zone.js';
import { recordAudit, type AuditActor } from './audit-log.js';
import { emit } from './domain-events.js';
import { LAW_COMPETENCES, LAW_RECESS_CLASS_CODE, LAW_RECESS_PRIORITY_CODES, lawRecessHasExceptions, type LawDeadlineRule, type LawDoubledTerm } from '@fokus/contracts';

/**
 * Prazos e Agenda (REI-717). Os prazos continuam em dias corridos; o vencimento que cai em dia sem expediente da unidade
 * (fim de semana, feriado, recesso, dia sem expediente) passa para o próximo dia útil, mantendo a hora (CPP, art. 798, § 3º).
 * Esta é a única função de calendário usada pela criação de tarefas, pelo ajuste das abertas, pelas etapas e pela escalada.
 */
/** Janela depois do vencimento em que se procura o próximo dia útil; cobre um recesso de um ano inteiro. */
const LOOKAHEAD_DAYS = 400;

export type UnitScope = { organizationId: string; unitId: string };

/** Dia de calendário (AAAA-MM-DD) do instante no fuso da unidade (REI-836); sem fuso, o padrão das unidades. */
export const calendarDayOf = (instant: Date, zone: string = DEFAULT_UNIT_TIME_ZONE): string => zonedDay(instant, safeTimeZone(zone));

/**
 * O vencimento no próximo dia útil, com a mesma hora do relógio da unidade. A distância até o início do dia local é
 * preservada, então um dia de 23 ou 25 horas (horário de verão) não desloca a hora.
 */
export function adjustToBusinessDay(calendar: UnitCalendar, due: Date): Date {
  const day = calendarDayOf(due, calendar.zone);
  // O vencimento vai ao próximo dia em que o prazo corre (REI-841): sem política gravada, é o próximo dia útil de sempre.
  const next = calendar.nextDeadlineDay(day);
  if (next === day) return due;
  const sinceStart = due.getTime() - zonedDayStart(day, calendar.zone).getTime();
  return new Date(zonedDayStart(next, calendar.zone).getTime() + sinceStart);
}

/** Dias úteis de atraso: os dias úteis depois do dia do vencimento, até hoje, contando hoje. */
export function overdueBusinessDays(calendar: UnitCalendar, due: Date, now: Date): number {
  const dueDay = calendarDayOf(due, calendar.zone);
  const today = calendarDayOf(now, calendar.zone);
  if (today <= dueDay) return 0;
  return calendar.businessDaysBetween(addDays(dueDay, 1), today);
}

/**
 * Motor de prazos (REI-841): vencimento de `days` dias contados de `start`. CPP_798 em dias corridos com o fim levado ao próximo
 * dia em que o prazo corre; CPC_219 só com os dias em que o prazo corre, sem o dia do começo, e fim fora de expediente reduzido.
 */
const DEADLINE_DAY_MS = 24 * 60 * 60 * 1000;

/** O mesmo horário do relógio da unidade, em outro dia civil. */
function atSameLocalTime(calendar: UnitCalendar, start: Date, day: string): Date {
  const startDay = calendarDayOf(start, calendar.zone);
  const sinceStart = start.getTime() - zonedDayStart(startDay, calendar.zone).getTime();
  return new Date(zonedDayStart(day, calendar.zone).getTime() + sinceStart);
}

/**
 * Vencimento de um prazo de `days` dias contado de `start`, pela regra dada, no calendário da unidade. O recesso registrado na Agenda suspende
 * também o prazo em dias corridos (CPP, art. 798-A), salvo no processo que corre nele: para esse, o chamador passa `withoutRecess()`.
 */
export function countDeadline(calendar: UnitCalendar, start: Date, days: number, rule: LawDeadlineRule = 'CPP_798'): Date {
  if (!Number.isInteger(days) || days < 0 || days > 3650) throw new RangeError('Invalid deadline days.');
  let day = calendarDayOf(start, calendar.zone);
  let counted = 0;
  if (rule === 'CPP_798') {
    const plain = new Date(start.getTime() + days * DEADLINE_DAY_MS);
    if (days === 0 || !calendar.hasRecess(addCivilDays(day, 1), calendarDayOf(plain, calendar.zone))) return adjustToBusinessDay(calendar, plain);
    for (let guard = 0; counted < days; guard += 1) {
      if (guard > days + LOOKAHEAD_DAYS * 10) throw new RangeError('Deadline beyond the calendar.');
      day = addCivilDays(day, 1);
      if (!calendar.isRecessDay(day)) counted += 1;
    }
    return atSameLocalTime(calendar, start, calendar.nextDeadlineDay(day));
  }
  // Prazo de zero dias vence no próprio dia, se o prazo correr nele; senão no próximo em que corre.
  if (days === 0) return atSameLocalTime(calendar, start, calendar.nextDeadlineDay(day));
  for (let guard = 0; counted < days; guard += 1) {
    if (guard > days + LOOKAHEAD_DAYS * 10) throw new RangeError('Deadline beyond the calendar.');
    day = addCivilDays(day, 1);
    if (calendar.isDeadlineDay(day)) counted += 1;
  }
  for (let guard = 0; calendar.isReducedDay(day); guard += 1) {
    if (guard > LOOKAHEAD_DAYS) throw new RangeError('Deadline beyond the calendar.');
    day = calendar.nextDeadlineDay(addCivilDays(day, 1));
  }
  return atSameLocalTime(calendar, start, day);
}

type Queryable = Pick<Pool, 'execute'> | Pick<PoolConnection, 'execute'>;

/** Fuso gravado da unidade (`law_units.time_zone`), validado; unidade sem registro fica no padrão. */
export async function unitZoneOf(db: Queryable, scope: UnitScope): Promise<string> {
  const [rows] = await db.execute<Array<RowDataPacket & { timeZone: string | null }>>(
    'SELECT time_zone AS timeZone FROM law_units WHERE organization_id = ? AND unit_id = ? LIMIT 1', [scope.organizationId, scope.unitId]);
  return safeTimeZone(rows[0]?.timeZone);
}

/** Hoje, no fuso da unidade. */
export async function unitToday(db: Queryable, scope: UnitScope, now: Date = new Date()): Promise<string> {
  return calendarDayOf(now, await unitZoneOf(db, scope));
}

/** Carrega o calendário da unidade de `from` até `to` (datas AAAA-MM-DD), sem sessão: serve também às rotinas do servidor. */
export async function loadUnitCalendar(db: Queryable, scope: UnitScope, from: string, to: string): Promise<UnitCalendar> {
  const zone = await unitZoneOf(db, scope);
  const [rows] = await db.execute<Array<RowDataPacket & Pick<CalendarEvent, 'coverage' | 'kind'> & { startsOn: string; endsOn: string; suspendsDeadlines?: number | boolean | null }>>(
    `SELECT DATE_FORMAT(starts_on, '%Y-%m-%d') AS startsOn, DATE_FORMAT(ends_on, '%Y-%m-%d') AS endsOn, coverage, kind,
       suspends_deadlines AS suspendsDeadlines
     FROM law_unit_calendar_events WHERE organization_id = ? AND unit_id = ? AND starts_on <= ? AND ends_on >= ?`,
  [scope.organizationId, scope.unitId, to, from]);
  return new UnitCalendar(rows.map((row) => ({ ...row, suspendsDeadlines: row.suspendsDeadlines === null || row.suspendsDeadlines === undefined
    ? null : Boolean(row.suspendsDeadlines) })), zone);
}

/** Calendário que cobre os vencimentos dados e a procura do próximo dia útil depois deles. */
export function loadCalendarFor(db: Queryable, scope: UnitScope, dues: readonly Date[], now = new Date()): Promise<UnitCalendar> {
  // Os dias saem no fuso padrão antes de o da unidade ser lido: um dia de folga para trás cobre qualquer outra zona.
  const days = [...dues.map((due) => calendarDayOf(due)), calendarDayOf(now)].sort();
  return loadUnitCalendar(db, scope, addCivilDays(days[0]!, -1), addDays(days[days.length - 1]!, LOOKAHEAD_DAYS));
}

/** Procura para trás o dia com expediente: cobre recesso e feriados emendados. */
export const REVIEW_LOOKBACK_DAYS = 45;

/**
 * Dia em que a decisão precisa sair: a própria data da revisão ou, sem expediente nela, o último dia útil anterior. É o contrário da regra
 * dos prazos processuais, que adia: a revisão da prisão não pode passar da data.
 */
export function reviewDeadline(calendar: UnitCalendar, reviewOn: string): string {
  for (let day = reviewOn, step = 0; step <= REVIEW_LOOKBACK_DAYS; step += 1, day = addCivilDays(day, -1)) if (calendar.isBusinessDay(day)) return day;
  return reviewOn;
}

/** Quem está afastado em `day` (AAAA-MM-DD, dia da vara): fica fora da distribuição automática (REI-718). */
export async function absentSubjectsOn(db: Queryable, scope: UnitScope, day: string): Promise<Set<string>> {
  const [rows] = await db.execute<Array<RowDataPacket & { subject: string }>>(`SELECT DISTINCT subject FROM law_staff_absences
    WHERE organization_id = ? AND unit_id = ? AND starts_on <= ? AND ends_on >= ?`, [scope.organizationId, scope.unitId, day, day]);
  return new Set(rows.map((row) => row.subject));
}

type OpenTaskRow = RowDataPacket & {
  organizationId: string; unitId: string; spaceId: string; taskId: string; dueAt: Date;
  assigneeIssuer?: string | null; assigneeSubject?: string | null; processId?: string | null;
  /** Origem da contagem (REI-841): presente, o prazo é recontado inteiro pela regra; ausente, só vai ao próximo dia em que corre. */
  deadlineRule?: string | null; deadlineStartedAt?: Date | null; deadlineDays?: number | null;
  /** Tarefa de revisão de lista de controle: o vencimento se antecipa, nunca se adia. */
  review?: number;
  /** Processo em que o prazo corre no recesso. */
  runsInRecess?: number;
  /** Prazo da defesa com Defensor público, ou do ente público e do Ministério Público no cível: conta em dobro. */
  doubled?: number;
};

/** O vencimento certo da tarefa no calendário atual: recontado pela regra quando há origem, senão só levado ao dia em que o prazo corre. */
export function expectedDue(calendar: UnitCalendar, task: Pick<OpenTaskRow, 'dueAt' | 'deadlineRule' | 'deadlineStartedAt' | 'deadlineDays' | 'doubled'>): Date {
  const rule = task.deadlineRule;
  if ((rule === 'CPP_798' || rule === 'CPC_219') && task.deadlineStartedAt && task.deadlineDays !== null && task.deadlineDays !== undefined) {
    return countDeadline(calendar, new Date(task.deadlineStartedAt), termDays(Number(task.deadlineDays), Boolean(Number(task.doubled ?? 0))), rule);
  }
  return adjustToBusinessDay(calendar, new Date(task.dueAt));
}

/** O vencimento da revisão que ficou em dia sem expediente volta ao último dia útil. Se ele já passou, a data fica como está. */
export function expectedReviewDue(calendar: UnitCalendar, due: Date, now: Date): Date {
  const day = calendarDayOf(due, calendar.zone);
  const earlier = reviewDeadline(calendar, day);
  if (earlier === day || earlier < calendarDayOf(now, calendar.zone)) return due;
  return atSameLocalTime(calendar, due, earlier);
}

/** Ator técnico do ajuste. A barra não existe nos identificadores do Cloud, então não colide com conta real. */
export const CALENDAR_SUBJECT = 'system/unit-calendar';
const CALENDAR_DISPLAY_NAME = 'Agenda da unidade (sistema)';

/**
 * Autor, no histórico, do que o próprio sistema faz. A auditoria só aceita autor com lotação na unidade (chave estrangeira), então o ator técnico
 * tem a dele, suspensa e sem papel, como a da carga inicial: não entra no sistema nem aparece em Membros. O emissor é o das
 * pessoas da unidade, com que as telas de histórico procuram o nome.
 */
export async function systemActor(connection: Queryable, unit: UnitScope, subject: string, displayName: string): Promise<AuditActor> {
  const [people] = await connection.execute<Array<RowDataPacket & { issuer: string }>>(
    'SELECT issuer FROM law_user_unit_assignments WHERE organization_id = ? AND unit_id = ? ORDER BY created_at, issuer LIMIT 1', [unit.organizationId, unit.unitId]);
  const actor = { organizationId: unit.organizationId, unitId: unit.unitId, issuer: people[0]?.issuer ?? 'system', subject };
  await connection.execute(`INSERT IGNORE INTO law_user_unit_assignments (issuer, subject, organization_id, unit_id, display_name, status)
    VALUES (?, ?, ?, ?, ?, 'suspended')`, [actor.issuer, actor.subject, actor.organizationId, actor.unitId, displayName]);
  return actor;
}

/**
 * Processo em que o prazo corre no recesso (CPP, art. 798-A, I a III): réu preso nele, violência doméstica (a prioridade ou a classe 1268,
 * medidas protetivas da Lei Maria da Penha) ou decisão do juiz, marcada na ficha. Preso só em outro processo não conta, e a exceção não alcança a
 * competência de dias úteis (CPC, art. 220). `p` é `law_processes`.
 */
const suspendedCompetences = LAW_COMPETENCES.filter((entry) => !lawRecessHasExceptions(entry.code)).map((entry) => `'${entry.code}'`).join(', ');
export const runsInRecessSql = (p: string): string => `COALESCE(${p}.competence_code, '') NOT IN (${suspendedCompetences}) AND (COALESCE(${p}.runs_in_recess, FALSE) OR COALESCE(${p}.class_code, 0) = ${LAW_RECESS_CLASS_CODE}
          OR EXISTS (SELECT 1 FROM law_process_legal_priorities AS lp WHERE lp.organization_id = ${p}.organization_id AND lp.unit_id = ${p}.unit_id
            AND lp.process_id = ${p}.process_id AND lp.priority_code IN (${LAW_RECESS_PRIORITY_CODES.map((code) => `'${code}'`).join(', ')})))`;

/** Se o prazo do processo corre no recesso. Sem processo, não. */
export async function processRunsInRecess(db: Queryable, scope: UnitScope, processId: string | null): Promise<boolean> {
  if (!processId) return false;
  const [rows] = await db.execute<Array<RowDataPacket & { runs: number }>>(`SELECT (${runsInRecessSql('p')}) AS runs FROM law_processes AS p
    WHERE p.organization_id = ? AND p.unit_id = ? AND p.process_id = ? LIMIT 1`, [scope.organizationId, scope.unitId, processId]);
  return Boolean(Number(rows[0]?.runs ?? 0));
}

/**
 * Processo com Defensor público entre as pessoas. A Defensoria tem prazo em dobro para todas as manifestações, no cível e no crime (CPC, art. 186, e
 * LC 80/1994, arts. 44, I, 89, I, e 128, I). O advogado, inclusive o dativo, não tem. `p` é `law_processes`.
 */
export const publicDefenderSql = (p: string): string => `EXISTS (SELECT 1 FROM law_process_people AS pd WHERE pd.organization_id = ${p}.organization_id
          AND pd.unit_id = ${p}.unit_id AND pd.process_id = ${p}.process_id AND pd.role_code = 'public_defender')`;

/**
 * Processo em que o ente público e o Ministério Público têm o prazo em dobro (CPC, arts. 180 e 183): o das competências que seguem o CPC. Não há
 * dobra no crime, no Juizado da Fazenda (Lei 12.153/2009, art. 7º) nem na Infância e Juventude (ECA, art. 152, § 2º). Sem competência definida, vale
 * o prazo simples, que vence antes. O prazo que a lei fixa só para um deles não dobra (arts. 180, § 2º, e 183, § 2º): o modelo não o marca.
 */
const doublingCompetences = LAW_COMPETENCES.filter((entry) => entry.doubleTermForPublicEntity).map((entry) => `'${entry.code}'`).join(', ');
export const publicTermSql = (p: string): string => `COALESCE(${p}.competence_code, '') IN (${doublingCompetences})`;

/** De quem é o prazo, conforme o modelo de tarefa. Sem marca, é das partes em geral e não dobra. */
export type TermOwner = { defense?: boolean; publicTerm?: boolean };
/** Quais prazos o processo dobra. */
export type TermDoubling = { defense: boolean; publicTerm: boolean };

export async function processTermDoubling(db: Queryable, scope: UnitScope, processId: string | null): Promise<TermDoubling> {
  if (!processId) return { defense: false, publicTerm: false };
  const [rows] = await db.execute<Array<RowDataPacket & { defense: number; publicTerm: number }>>(`SELECT ${publicDefenderSql('p')} AS defense, ${publicTermSql('p')} AS publicTerm
    FROM law_processes AS p WHERE p.organization_id = ? AND p.unit_id = ? AND p.process_id = ? LIMIT 1`, [scope.organizationId, scope.unitId, processId]);
  return { defense: Boolean(Number(rows[0]?.defense ?? 0)), publicTerm: Boolean(Number(rows[0]?.publicTerm ?? 0)) };
}

/** Por que o prazo conta em dobro, ou nulo. */
export const doubledBy = (owner: TermOwner | undefined, doubling: TermDoubling): LawDoubledTerm | null =>
  (owner?.defense && doubling.defense ? 'public_defender' : owner?.publicTerm && doubling.publicTerm ? 'public_entity' : null);

/** Os dias que o motor conta: o dobro, quando a lei dobra o prazo. O início da contagem não muda. */
export const termDays = (days: number, doubled: LawDoubledTerm | boolean | null): number => (doubled ? days * 2 : days);

/** O que muda a conta de um processo: o recesso (prisão, prioridade, classe, decisão do juiz) ou a entrada e a saída da Defensoria. */
export type RecountReason = 'process_recess' | 'public_defender';

/**
 * Reconta as tarefas abertas dos processos cuja situação mudou, depois da gravação. Uma falha aqui não desfaz a mudança já gravada: a rotina diária
 * do `DeadlineAdjuster` refaz a conta.
 */
export async function recountProcessDeadlines(pool: Pool, scope: UnitScope, processIds: readonly string[], reason: RecountReason = 'process_recess'): Promise<void> {
  await new DeadlineAdjuster(pool).run({ organizationId: scope.organizationId, unitId: scope.unitId }, processIds, reason).catch(() => undefined);
}

/**
 * Transição (REI-717): leva ao próximo dia útil as tarefas abertas cujo vencimento caiu em dia sem expediente, com registro
 * no histórico de cada uma. Roda quando a chefia cria ou altera um evento da Agenda e, de tempos em tempos, no servidor.
 * Não devolve a data ao apagar um evento: o prazo já informado a quem cumpre não volta atrás sozinho.
 */
export class DeadlineAdjuster {
  constructor(private readonly pool: Pool, private readonly now: () => Date = () => new Date()) {}

  /** O ajuste de todas as unidades ativas de um fuso (job diário à meia-noite de cada zona, REI-836). */
  async runInZone(zone: string): Promise<number> {
    let adjusted = 0;
    for (const unit of await activeUnitsIn(this.pool, zone)) adjusted += await this.run(unit);
    return adjusted;
  }

  /** `processIds`: só as tarefas desses processos, quando muda o que altera a conta deles. */
  async run(scope?: UnitScope, processIds?: readonly string[], reason: RecountReason = 'process_recess'): Promise<number> {
    if (processIds && !processIds.length) return 0;
    const [rows] = await this.pool.execute<OpenTaskRow[]>(`SELECT wi.organization_id AS organizationId, wi.unit_id AS unitId,
        wi.space_id AS spaceId, wi.work_item_id AS taskId, wi.due_at AS dueAt,
        wi.assignee_issuer AS assigneeIssuer, wi.assignee_subject AS assigneeSubject, COALESCE(parent.process_id, wi.process_id) AS processId,
        wi.deadline_rule AS deadlineRule, wi.deadline_started_at AS deadlineStartedAt, wi.deadline_days AS deadlineDays,
        EXISTS (SELECT 1 FROM law_control_list_reviews AS rv WHERE rv.organization_id = wi.organization_id AND rv.unit_id = wi.unit_id AND rv.space_id = wi.space_id AND rv.task_id = wi.work_item_id) AS review,
        (${runsInRecessSql('p')}) AS runsInRecess, ((wi.deadline_defense AND ${publicDefenderSql('p')}) OR (wi.deadline_public AND ${publicTermSql('p')})) AS doubled
      FROM law_work_items AS wi
      LEFT JOIN law_work_items AS parent ON parent.organization_id = wi.organization_id AND parent.unit_id = wi.unit_id
        AND parent.space_id = wi.space_id AND parent.work_item_id = wi.parent_item_id
      LEFT JOIN law_processes AS p ON p.organization_id = wi.organization_id AND p.unit_id = wi.unit_id AND p.process_id = COALESCE(parent.process_id, wi.process_id)
      JOIN law_workflow_states AS s ON s.organization_id = wi.organization_id AND s.unit_id = wi.unit_id AND s.space_id = wi.space_id
        AND s.workflow_id = wi.workflow_id AND s.state_id = wi.state_id AND s.is_terminal = FALSE
      WHERE wi.due_at IS NOT NULL AND (wi.parent_item_id IS NOT NULL OR wi.deadline_rule IS NOT NULL)
        AND (? IS NULL OR (wi.organization_id = ? AND wi.unit_id = ?))${processIds ? ` AND p.process_id IN (${processIds.map(() => '?').join(', ')})` : ''}`,
    [scope?.organizationId ?? null, scope?.organizationId ?? null, scope?.unitId ?? null, ...(processIds ?? [])]);
    const byUnit = new Map<string, OpenTaskRow[]>();
    for (const row of rows) byUnit.set(`${row.organizationId}/${row.unitId}`, [...(byUnit.get(`${row.organizationId}/${row.unitId}`) ?? []), row]);
    let adjusted = 0;
    for (const tasks of byUnit.values()) {
      const unit = { organizationId: tasks[0]!.organizationId, unitId: tasks[0]!.unitId };
      const calendar = await loadCalendarFor(this.pool, unit, tasks.flatMap((task) => [new Date(task.dueAt),
        ...(Number(task.review) ? [new Date(new Date(task.dueAt).getTime() - REVIEW_LOOKBACK_DAYS * DEADLINE_DAY_MS)] : []), ...(task.deadlineStartedAt ? [new Date(task.deadlineStartedAt)] : [])]));
      const inRecess = calendar.withoutRecess();
      const moves = tasks.map((task) => ({ task, to: Number(task.review) ? expectedReviewDue(calendar, new Date(task.dueAt), this.now())
        : expectedDue(Number(task.runsInRecess) ? inRecess : calendar, task) }))
        .filter(({ task, to }) => to.getTime() !== new Date(task.dueAt).getTime());
      if (!moves.length) continue;
      const connection = await this.pool.getConnection();
      try {
        await connection.beginTransaction();
        const actor = await systemActor(connection, unit, CALENDAR_SUBJECT, CALENDAR_DISPLAY_NAME);
        for (const { task, to } of moves) {
          const [updated] = await connection.execute<RowDataPacket[] & { affectedRows: number }>(`UPDATE law_work_items SET due_at = ?
            WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND work_item_id = ? AND due_at = ?`,
          [to, task.organizationId, task.unitId, task.spaceId, task.taskId, task.dueAt]);
          if ((updated as unknown as { affectedRows: number }).affectedRows !== 1) continue;
          await recordAudit(connection, actor, { action: 'work.task.updated', resourceType: 'work_item', resourceId: task.taskId, data: {
            reason: processIds ? reason : 'unit_calendar', ...(task.deadlineRule ? { deadlineRule: task.deadlineRule } : {}),
            changes: { dueAt: { from: new Date(task.dueAt).toISOString(), to: to.toISOString() } },
          } });
          // Quem responde pela tarefa recebe o aviso (REI-840); o aviso é de processo, então respeita o sigilo de quem lê.
          if (task.assigneeIssuer && task.assigneeSubject) {
            await emit(connection, { type: 'deadline_adjusted', organizationId: task.organizationId, unitId: task.unitId,
              recipients: [{ issuer: task.assigneeIssuer, subject: task.assigneeSubject }], processId: task.processId ?? null,
              link: '/expedicoes/tarefas', title: `Um prazo de tarefa foi recalculado ${!processIds ? 'pela agenda da unidade' : reason === 'public_defender' ? 'pela atuação da Defensoria Pública' : 'pela situação do processo'}: vence em ${calendarDayOf(to, calendar.zone).split('-').reverse().join('/')}.`,
              dedupeKey: `deadline:${task.taskId}:${to.toISOString()}` });
          }
          adjusted += 1;
        }
        await connection.commit();
      } catch (error) { await connection.rollback(); throw error; } finally { connection.release(); }
    }
    return adjusted;
  }
}
