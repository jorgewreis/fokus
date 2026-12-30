import { createCipheriv, createDecipheriv, hkdfSync, randomBytes, randomUUID } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { LawSession } from '@fokus/auth';
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { hasLawPermission } from './authorization.js';
import { registerDomainErrors, type DomainErrorMapping } from './http-errors.js';
import { lawContext } from './permission-gate.js';
import { DEFAULT_UNIT_TIME_ZONE, safeTimeZone, unitTimeZones, zonedDay } from './unit-time-zone.js';
import { recordAudit } from './audit-log.js';
import { emit } from './domain-events.js';
import { lawEventSuspendsDeadlines, lawNationalHolidays } from '@fokus/contracts';

/**
 * Agenda da unidade (REI-715): feriados, dias sem expediente e afastamentos de servidores.
 * Todos na unidade consultam; a chefia edita (agenda.manage e absences.manage). O motivo e a observação de um
 * afastamento ficam cifrados e só saem para quem gerencia afastamentos. Prazos e distribuição leem daqui.
 */
export const EVENT_KINDS = ['national_holiday', 'state_holiday', 'municipal_holiday', 'optional_point', 'recess', 'no_office_day'] as const;
export type CalendarEventKind = typeof EVENT_KINDS[number];
export const EVENT_COVERAGES = ['full', 'half'] as const;
export type CalendarEventCoverage = typeof EVENT_COVERAGES[number];
export const ABSENCE_KINDS = ['vacation', 'medical_leave', 'license', 'training', 'travel', 'other'] as const;
export type AbsenceKind = typeof ABSENCE_KINDS[number];

export type CalendarEvent = {
  id: string;
  kind: CalendarEventKind;
  startsOn: string;
  endsOn: string;
  description: string;
  coverage: CalendarEventCoverage;
  /**
   * Política de suspensão dos prazos (REI-841). Ausente ou nulo: vale o padrão, em que o expediente integral suspende e o
   * meio expediente não. Verdadeiro ou falso grava a decisão do tribunal para aquele evento.
   */
  suspendsDeadlines?: boolean | null;
};
export type CalendarEventInput = Omit<CalendarEvent, 'id'>;

/** Quem só consulta recebe pessoa e período; `kind`, `reason` e `note` existem apenas para quem gerencia afastamentos. */
export type StaffAbsence = {
  id: string;
  subject: string;
  displayName: string | null;
  startsOn: string;
  endsOn: string;
  kind?: AbsenceKind;
  reason?: string | null;
  note?: string | null;
};
export type AbsenceInput = { kind: AbsenceKind; startsOn: string; endsOn: string; reason: string | null; note: string | null };

/** Pedido do próprio afastamento (a chefia aprova ou recusa). Quem pede vê o que escreveu; a chefia, tudo. */
export const REQUEST_STATUSES = ['pending', 'approved', 'rejected', 'cancelled'] as const;
export type AbsenceRequestStatus = typeof REQUEST_STATUSES[number];
export type AbsenceRequest = {
  id: string;
  subject: string;
  displayName: string | null;
  startsOn: string;
  endsOn: string;
  kind: AbsenceKind;
  reason: string | null;
  note: string | null;
  status: AbsenceRequestStatus;
  absenceId: string | null;
  createdAt: string;
};
export type AbsenceRequestInput = AbsenceInput;

export class AgendaInvalidError extends Error {}
export class AgendaConflictError extends Error {}
export class AgendaNotFoundError extends Error {}
export class AgendaPersonNotFoundError extends Error {}

const DAY_MS = 86_400_000;
export const MAX_RANGE_DAYS = 800;
export const REASON_LIMIT = 200;
export const NOTE_LIMIT = 500;

/** Aceita só datas de calendário reais no formato AAAA-MM-DD. */
export function isCalendarDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const time = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(time) && new Date(time).toISOString().startsWith(value);
}

const dayNumber = (date: string): number => Math.round(Date.parse(`${date}T00:00:00Z`) / DAY_MS);
const fromDayNumber = (day: number): string => new Date(day * DAY_MS).toISOString().slice(0, 10);

export function addDays(date: string, days: number): string {
  return fromDayNumber(dayNumber(date) + days);
}

/** Dias corridos de `from` a `to`, contando os dois extremos. */
export function spanInDays(from: string, to: string): number {
  return dayNumber(to) - dayNumber(from) + 1;
}

function requireRange(from: string, to: string): void {
  if (!isCalendarDate(from) || !isCalendarDate(to) || to < from || spanInDays(from, to) > MAX_RANGE_DAYS) throw new AgendaInvalidError('range');
}

/** Hoje no fuso informado (o da unidade; sem ele, o padrão das unidades), em AAAA-MM-DD. */
export function todayInUnit(now: Date = new Date(), zone: string = DEFAULT_UNIT_TIME_ZONE): string {
  return zonedDay(now, safeTimeZone(zone));
}

/**
 * Cadastro novo não aceita data retroativa. Na edição, o período que já estava gravado pode ficar como está
 * (descrição ou tipo mudam sem tocar nas datas); alterado, o início não pode ser anterior a hoje. Um afastamento em
 * andamento (início passado, fim de hoje em diante) continua editável, sobretudo para encurtar ou prorrogar o fim.
 */
export type PeriodGuard = { today?: string; previous?: { startsOn: string; endsOn: string }; allowPast?: boolean };

function requireNotRetroactive(input: { startsOn: string; endsOn: string }, guard: PeriodGuard): void {
  if (guard.allowPast) return;
  const { previous } = guard;
  if (previous && previous.startsOn === input.startsOn && previous.endsOn === input.endsOn) return;
  const today = guard.today ?? todayInUnit();
  const startKept = previous?.startsOn === input.startsOn;
  if ((!startKept && input.startsOn < today) || input.endsOn < today) throw new AgendaInvalidError('retroactive');
}

export function validateEvent(input: CalendarEventInput, guard: PeriodGuard = {}): CalendarEventInput {
  if (!EVENT_KINDS.includes(input.kind) || !EVENT_COVERAGES.includes(input.coverage)) throw new AgendaInvalidError('kind');
  if (input.suspendsDeadlines !== undefined && input.suspendsDeadlines !== null && typeof input.suspendsDeadlines !== 'boolean') throw new AgendaInvalidError('kind');
  if (!isCalendarDate(input.startsOn) || !isCalendarDate(input.endsOn) || input.endsOn < input.startsOn) throw new AgendaInvalidError('period');
  if (spanInDays(input.startsOn, input.endsOn) > 366) throw new AgendaInvalidError('period');
  requireNotRetroactive(input, guard);
  const description = typeof input.description === 'string' ? input.description.trim() : '';
  if (description.length < 1 || description.length > 160) throw new AgendaInvalidError('description');
  return { ...input, description };
}

export function validateAbsence(input: AbsenceInput, guard: PeriodGuard = {}): AbsenceInput {
  if (!ABSENCE_KINDS.includes(input.kind)) throw new AgendaInvalidError('kind');
  if (!isCalendarDate(input.startsOn) || !isCalendarDate(input.endsOn) || input.endsOn < input.startsOn) throw new AgendaInvalidError('period');
  if (spanInDays(input.startsOn, input.endsOn) > 731) throw new AgendaInvalidError('period');
  requireNotRetroactive(input, guard);
  const clean = (value: string | null, limit: number): string | null => {
    if (value === null) return null;
    if (typeof value !== 'string') throw new AgendaInvalidError('text');
    const trimmed = value.trim();
    if (trimmed.length > limit) throw new AgendaInvalidError('text');
    return trimmed === '' ? null : trimmed;
  };
  return { ...input, reason: clean(input.reason, REASON_LIMIT), note: clean(input.note, NOTE_LIMIT) };
}

/** O que a contagem de prazos lê de um evento. Sem o tipo, ele não é recesso. */
export type CalendarPeriod = Pick<CalendarEvent, 'startsOn' | 'endsOn' | 'coverage' | 'suspendsDeadlines'> & { kind?: CalendarEventKind };
const isSuspension = (event: CalendarPeriod): boolean => event.kind === 'recess' && lawEventSuspendsDeadlines(event);

/**
 * Calendário de expediente da unidade. Sábado e domingo não são dias úteis; também não são os dias cobertos por um
 * evento de expediente integral (feriado, ponto facultativo, recesso ou dia sem expediente). Meio expediente continua
 * sendo dia útil. Serve à distribuição (REI-718) e ao atraso em dias úteis.
 *
 * Os prazos (REI-717, REI-841) perguntam outra coisa: se o prazo corre no dia. Isso segue a política de suspensão de cada
 * evento (`lawEventSuspendsDeadlines`); sem política gravada, coincide com o expediente integral.
 */
export class UnitCalendar {
  private readonly closed: Array<{ startsOn: string; endsOn: string }>;
  private readonly suspended: Array<{ startsOn: string; endsOn: string }>;
  private readonly reduced: Array<{ startsOn: string; endsOn: string }>;
  private readonly recess: Array<{ startsOn: string; endsOn: string }>;
  private readonly events: ReadonlyArray<CalendarPeriod>;

  /** `zone`: fuso da unidade (REI-836), com que os instantes de prazo viram dias deste calendário. */
  constructor(events: ReadonlyArray<CalendarPeriod>, readonly zone: string = DEFAULT_UNIT_TIME_ZONE) {
    this.events = events;
    this.recess = events.filter(isSuspension).map(({ startsOn, endsOn }) => ({ startsOn, endsOn }));
    this.closed = events.filter((event) => event.coverage === 'full').map(({ startsOn, endsOn }) => ({ startsOn, endsOn }));
    this.suspended = events.filter((event) => lawEventSuspendsDeadlines(event)).map(({ startsOn, endsOn }) => ({ startsOn, endsOn }));
    this.reduced = events.filter((event) => event.coverage === 'half' && !lawEventSuspendsDeadlines(event)).map(({ startsOn, endsOn }) => ({ startsOn, endsOn }));
  }

  /** Dia de recesso registrado, em que nem o prazo em dias corridos é contado (CPP, art. 798-A). Feriado não é recesso: só adia o vencimento. */
  isRecessDay(date: string): boolean {
    return this.recess.some((event) => event.startsOn <= date && date <= event.endsOn);
  }

  /** Há recesso registrado em algum dia do período, contando os dois extremos. */
  hasRecess(from: string, to: string): boolean {
    return this.recess.some((event) => event.startsOn <= to && from <= event.endsOn);
  }

  /** O calendário de quem corre no recesso (réu preso, Maria da Penha, urgência): feriados e fins de semana continuam valendo. */
  withoutRecess(): UnitCalendar {
    return this.recess.length ? new UnitCalendar(this.events.filter((event) => !isSuspension(event)), this.zone) : this;
  }

  /** Expediente reduzido que não suspende prazos (meio expediente): o prazo corre, mas o vencimento não fica nele no CPC. */
  isReducedDay(date: string): boolean {
    return this.reduced.some((event) => event.startsOn <= date && date <= event.endsOn);
  }

  isBusinessDay(date: string): boolean {
    const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
    if (weekday === 0 || weekday === 6) return false;
    return !this.closed.some((event) => event.startsOn <= date && date <= event.endsOn);
  }

  /** O prazo corre neste dia: não é fim de semana nem está dentro de um evento que suspende prazos. */
  isDeadlineDay(date: string): boolean {
    const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
    if (weekday === 0 || weekday === 6) return false;
    return !this.suspended.some((event) => event.startsOn <= date && date <= event.endsOn);
  }

  /** A própria data, se o prazo corre nela; senão o primeiro dia seguinte em que corre (CPP, art. 798, § 3º; CPC, art. 224, § 1º). */
  nextDeadlineDay(date: string): string {
    let day = dayNumber(date);
    for (let guard = 0; guard < 4000; guard += 1, day += 1) if (this.isDeadlineDay(fromDayNumber(day))) return fromDayNumber(day);
    throw new AgendaInvalidError('calendar');
  }

  /** Dias úteis de `from` a `to`, contando os dois extremos. */
  businessDaysBetween(from: string, to: string): number {
    let total = 0;
    for (let day = dayNumber(from); day <= dayNumber(to); day += 1) if (this.isBusinessDay(fromDayNumber(day))) total += 1;
    return total;
  }

  /** A própria data, se for dia útil; senão o primeiro dia útil depois dela (CPP, art. 798, § 3º). */
  nextBusinessDay(date: string): string {
    let day = dayNumber(date);
    for (let guard = 0; guard < 4000; guard += 1, day += 1) if (this.isBusinessDay(fromDayNumber(day))) return fromDayNumber(day);
    throw new AgendaInvalidError('calendar');
  }
}

/**
 * Proteção do motivo e da observação dos afastamentos. AES-256-GCM com chave derivada do segredo de identidade da API,
 * em contexto próprio, e o escopo da linha como dado autenticado: um texto copiado para outra linha não abre.
 */
export class AbsenceProtector {
  private readonly key: Buffer;

  constructor(secret: string) {
    if (Buffer.byteLength(secret) < 32) throw new Error('Absence secret must have at least 32 bytes.');
    this.key = Buffer.from(hkdfSync('sha256', secret, 'fokus-law', 'fokus-law:absence-details:v1', 32));
  }

  seal(text: string, scope: string): Buffer {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key, iv);
    cipher.setAAD(Buffer.from(scope, 'utf8'));
    const body = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), body]);
  }

  open(sealed: Buffer, scope: string): string {
    const decipher = createDecipheriv('aes-256-gcm', this.key, sealed.subarray(0, 12));
    decipher.setAAD(Buffer.from(scope, 'utf8'));
    decipher.setAuthTag(sealed.subarray(12, 28));
    return Buffer.concat([decipher.update(sealed.subarray(28)), decipher.final()]).toString('utf8');
  }
}

type EventRow = RowDataPacket & {
  id: string; kind: CalendarEventKind; startsOn: string; endsOn: string; description: string; coverage: CalendarEventCoverage; suspendsDeadlines?: number | boolean | null;
};
type AbsenceRow = RowDataPacket & {
  id: string; subject: string; displayName: string | null; startsOn: string; endsOn: string; kind: AbsenceKind;
  reasonSealed: Buffer | null; noteSealed: Buffer | null;
};

const eventColumns = `event_id AS id, kind, DATE_FORMAT(starts_on, '%Y-%m-%d') AS startsOn, DATE_FORMAT(ends_on, '%Y-%m-%d') AS endsOn, description, coverage,
  suspends_deadlines AS suspendsDeadlines`;

const FOLLOW_UP_TASKS = 20;
export type AbsenceFollowUp = {
  absence: Pick<StaffAbsence, 'id' | 'subject' | 'displayName' | 'startsOn' | 'endsOn'>;
  /** Até 21: mais que o limite mostrado indica que há mais. */
  openTaskCount: number; moreTasks: boolean;
  tasks: Array<{ id: string; title: string; dueAt: string | null }>;
  isLead: boolean; canAssignSubstitute: boolean;
  candidates: Array<{ subject: string; displayName: string | null }>;
  substituteSubject: string | null;
};

export class AgendaService {
  private readonly protector: AbsenceProtector;

  /** `afterCalendarChange` roda depois de criar ou alterar um evento: leva ao dia útil as tarefas abertas cujo prazo passou a cair em dia sem expediente. */
  constructor(private readonly pool: Pool, secret: string, private readonly afterCalendarChange?: (scope: { organizationId: string; unitId: string }) => Promise<unknown>) {
    this.protector = new AbsenceProtector(secret);
  }

  /** Fuso da unidade da sessão (REI-836): o "hoje" da regra de retroatividade e o dia dos prazos seguem a unidade. */
  private zone(session: LawSession): Promise<string> {
    return unitTimeZones(this.pool).zoneOf(session.tenant);
  }

  private async today(session: LawSession): Promise<string> {
    return todayInUnit(new Date(), await this.zone(session));
  }

  private async calendarChanged(session: LawSession): Promise<void> {
    // O evento já está gravado; se o ajuste falhar, a rotina periódica do servidor o refaz.
    // Quem monta o serviço registra a falha (server.ts); o aviso não diz que os prazos foram revistos quando não foram.
    const revised = await Promise.resolve(this.afterCalendarChange?.({ organizationId: session.tenant.organizationId, unitId: session.tenant.unitId }))
      .then(() => true, () => false);
    // Evento calendario.alterado (REI-841): os administradores da unidade ficam sabendo pela central de avisos (REI-840).
    await emit(this.pool, { type: 'calendar_changed', ...session.tenant, recipients: 'unit_administrators', link: '/sistema/agenda',
      title: revised ? 'A agenda da unidade foi alterada e os prazos abertos foram revistos.'
        : 'A agenda da unidade foi alterada, mas os prazos abertos ainda não foram revistos. O sistema tentará de novo.', dedupeKey: `calendar:${randomUUID()}` }).catch(() => undefined);
  }

  async listEvents(session: LawSession, from: string, to: string): Promise<CalendarEvent[]> {
    requireRange(from, to);
    const [rows] = await this.pool.execute<EventRow[]>(`SELECT ${eventColumns} FROM law_unit_calendar_events
      WHERE organization_id = ? AND unit_id = ? AND starts_on <= ? AND ends_on >= ? ORDER BY starts_on, event_id`,
    [session.tenant.organizationId, session.tenant.unitId, to, from]);
    return rows.map(toEvent);
  }

  /** `holidayLoad`: a carga de feriados nacionais do ano traz datas que já passaram; só ela pode gravar feriado, ponto facultativo ou recesso retroativo. */
  async createEvent(session: LawSession, input: CalendarEventInput, holidayLoad = false): Promise<CalendarEvent> {
    const event = validateEvent(input, {
      today: await this.today(session),
      allowPast: holidayLoad && (input.kind === 'national_holiday' || input.kind === 'optional_point' || input.kind === 'recess'),
    });
    const id = randomUUID();
    await this.inTransaction(async (connection) => {
      await connection.execute(`INSERT INTO law_unit_calendar_events
        (organization_id, unit_id, event_id, kind, starts_on, ends_on, description, coverage, created_by, suspends_deadlines) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [session.tenant.organizationId, session.tenant.unitId, id, event.kind, event.startsOn, event.endsOn, event.description, event.coverage, session.subject,
        event.suspendsDeadlines ?? null]);
      await this.audit(connection, session, 'agenda.event.created', 'agenda_event', id, { ...event });
    });
    await this.calendarChanged(session);
    return { id, ...event };
  }

  async updateEvent(session: LawSession, id: string, input: CalendarEventInput): Promise<CalendarEvent> {
    let event!: CalendarEventInput;
    const today = await this.today(session);
    await this.inTransaction(async (connection) => {
      const [current] = await connection.execute<EventRow[]>(`SELECT ${eventColumns} FROM law_unit_calendar_events
        WHERE organization_id = ? AND unit_id = ? AND event_id = ? FOR UPDATE`, [session.tenant.organizationId, session.tenant.unitId, id]);
      if (!current[0]) throw new AgendaNotFoundError();
      event = validateEvent(input, { today, previous: { startsOn: current[0].startsOn, endsOn: current[0].endsOn } });
      await connection.execute(`UPDATE law_unit_calendar_events SET kind = ?, starts_on = ?, ends_on = ?, description = ?, coverage = ?,
        suspends_deadlines = ? WHERE organization_id = ? AND unit_id = ? AND event_id = ?`,
      [event.kind, event.startsOn, event.endsOn, event.description, event.coverage, event.suspendsDeadlines ?? null,
        session.tenant.organizationId, session.tenant.unitId, id]);
      await this.audit(connection, session, 'agenda.event.updated', 'agenda_event', id, { ...event, previous: toEvent(current[0]) });
    });
    await this.calendarChanged(session);
    return { id, ...event };
  }

  async deleteEvent(session: LawSession, id: string): Promise<void> {
    await this.inTransaction(async (connection) => {
      const [current] = await connection.execute<EventRow[]>(`SELECT ${eventColumns} FROM law_unit_calendar_events
        WHERE organization_id = ? AND unit_id = ? AND event_id = ? FOR UPDATE`, [session.tenant.organizationId, session.tenant.unitId, id]);
      if (!current[0]) throw new AgendaNotFoundError();
      await connection.execute(`DELETE FROM law_unit_calendar_events WHERE organization_id = ? AND unit_id = ? AND event_id = ?`,
        [session.tenant.organizationId, session.tenant.unitId, id]);
      await this.audit(connection, session, 'agenda.event.deleted', 'agenda_event', id, { ...toEvent(current[0]) });
    });
    await this.calendarChanged(session);
  }

  async listAbsences(session: LawSession, from: string, to: string, withDetails: boolean): Promise<StaffAbsence[]> {
    requireRange(from, to);
    const [rows] = await this.pool.execute<AbsenceRow[]>(`${absenceSelect} AND a.starts_on <= ? AND a.ends_on >= ? ORDER BY a.starts_on, a.absence_id`,
      [session.tenant.organizationId, session.tenant.unitId, to, from]);
    return rows.map((row) => this.toAbsence(session, row, withDetails));
  }

  async absentOn(session: LawSession, date: string): Promise<StaffAbsence[]> {
    return this.listAbsences(session, date, date, false);
  }

  async createAbsence(session: LawSession, subject: string, input: AbsenceInput): Promise<StaffAbsence> {
    const absence = validateAbsence(input, { today: await this.today(session) });
    const id = randomUUID();
    await this.inTransaction(async (connection) => {
      await this.requireMember(connection, session, subject);
      await this.insertAbsence(connection, session, id, subject, absence);
    });
    return this.get(session, id);
  }

  private async insertAbsence(connection: PoolConnection, session: LawSession, id: string, subject: string, absence: AbsenceInput): Promise<void> {
    const scope = this.scope(session, id);
    await connection.execute(`INSERT INTO law_staff_absences
      (organization_id, unit_id, absence_id, subject_issuer, subject, starts_on, ends_on, kind, reason_sealed, note_sealed, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [session.tenant.organizationId, session.tenant.unitId, id, session.issuer, subject, absence.startsOn, absence.endsOn, absence.kind,
      absence.reason === null ? null : this.protector.seal(absence.reason, scope),
      absence.note === null ? null : this.protector.seal(absence.note, scope), session.subject]);
    // A auditoria guarda quem se afasta e o período; o tipo, o motivo e a observação ficam só na agenda.
    await this.audit(connection, session, 'agenda.absence.created', 'staff_absence', id, { subject, startsOn: absence.startsOn, endsOn: absence.endsOn });
  }

  /** Qualquer pessoa da unidade pede o próprio afastamento; nada entra na agenda até a chefia aprovar. */
  async requestAbsence(session: LawSession, input: AbsenceRequestInput): Promise<AbsenceRequest> {
    const absence = validateAbsence(input, { today: await this.today(session) });
    const id = randomUUID();
    await this.inTransaction(async (connection) => {
      await this.requireMember(connection, session, session.subject);
      const scope = this.requestScope(session, id);
      await connection.execute(`INSERT INTO law_staff_absence_requests
        (organization_id, unit_id, request_id, subject_issuer, subject, starts_on, ends_on, kind, reason_sealed, note_sealed)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [session.tenant.organizationId, session.tenant.unitId, id, session.issuer, session.subject, absence.startsOn, absence.endsOn, absence.kind,
        absence.reason === null ? null : this.protector.seal(absence.reason, scope),
        absence.note === null ? null : this.protector.seal(absence.note, scope)]);
      await this.audit(connection, session, 'agenda.absence.requested', 'staff_absence', id,
        { subject: session.subject, startsOn: absence.startsOn, endsOn: absence.endsOn });
    });
    return this.getRequest(session, id);
  }

  /** A chefia lê os pedidos em aberto; os demais só os próprios, de qualquer situação. */
  async listAbsenceRequests(session: LawSession, asManager: boolean): Promise<AbsenceRequest[]> {
    const [rows] = asManager
      ? await this.pool.execute<RequestRow[]>(`${requestSelect} AND r.status = 'pending' ORDER BY r.starts_on, r.request_id`,
        [session.tenant.organizationId, session.tenant.unitId])
      : await this.pool.execute<RequestRow[]>(`${requestSelect} AND r.subject_issuer = ? AND r.subject = ? ORDER BY r.created_at DESC, r.request_id LIMIT 20`,
        [session.tenant.organizationId, session.tenant.unitId, session.issuer, session.subject]);
    return rows.map((row) => this.toRequest(session, row));
  }

  /** Aprovar cria o afastamento na agenda; recusar só encerra o pedido. A decisão e o pedido ficam na mesma transação. */
  async decideAbsenceRequest(session: LawSession, id: string, decision: 'approve' | 'reject'): Promise<{ request: AbsenceRequest; absence: StaffAbsence | null }> {
    let absenceId: string | null = null;
    await this.inTransaction(async (connection) => {
      const [rows] = await connection.execute<RequestRow[]>(`${requestSelect} AND r.request_id = ? FOR UPDATE`,
        [session.tenant.organizationId, session.tenant.unitId, id]);
      const current = rows[0];
      if (!current) throw new AgendaNotFoundError();
      if (current.status !== 'pending') throw new AgendaConflictError();
      const request = this.toRequest(session, current);
      if (decision === 'approve') {
        await this.requireMember(connection, session, request.subject);
        absenceId = randomUUID();
        // O afastamento nasce em nome de quem pediu, com o mesmo tipo, período, motivo e observação.
        await this.insertAbsence(connection, session, absenceId, request.subject,
          { kind: request.kind, startsOn: request.startsOn, endsOn: request.endsOn, reason: request.reason, note: request.note });
      }
      await connection.execute(`UPDATE law_staff_absence_requests SET status = ?, absence_id = ?, decided_by = ?, decided_at = CURRENT_TIMESTAMP(3)
        WHERE organization_id = ? AND unit_id = ? AND request_id = ?`,
      [decision === 'approve' ? 'approved' : 'rejected', absenceId, session.subject, session.tenant.organizationId, session.tenant.unitId, id]);
      await this.audit(connection, session, decision === 'approve' ? 'agenda.absence.request_approved' : 'agenda.absence.request_rejected',
        'staff_absence', id, { subject: request.subject, startsOn: request.startsOn, endsOn: request.endsOn });
    });
    return { request: await this.getRequest(session, id), absence: absenceId ? await this.get(session, absenceId) : null };
  }

  /** Quem pediu pode desistir enquanto o pedido estiver em aberto. */
  async cancelAbsenceRequest(session: LawSession, id: string): Promise<void> {
    await this.inTransaction(async (connection) => {
      const [rows] = await connection.execute<RequestRow[]>(`${requestSelect} AND r.request_id = ? AND r.subject_issuer = ? AND r.subject = ? FOR UPDATE`,
        [session.tenant.organizationId, session.tenant.unitId, id, session.issuer, session.subject]);
      const current = rows[0];
      if (!current) throw new AgendaNotFoundError();
      if (current.status !== 'pending') throw new AgendaConflictError();
      await connection.execute(`UPDATE law_staff_absence_requests SET status = 'cancelled', decided_by = ?, decided_at = CURRENT_TIMESTAMP(3)
        WHERE organization_id = ? AND unit_id = ? AND request_id = ?`, [session.subject, session.tenant.organizationId, session.tenant.unitId, id]);
      await this.audit(connection, session, 'agenda.absence.request_cancelled', 'staff_absence', id,
        { subject: current.subject, startsOn: current.startsOn, endsOn: current.endsOn });
    });
  }

  async updateAbsence(session: LawSession, id: string, input: AbsenceInput): Promise<StaffAbsence> {
    let absence!: AbsenceInput;
    const today = await this.today(session);
    await this.inTransaction(async (connection) => {
      const [current] = await connection.execute<RowDataPacket[]>(`SELECT subject, DATE_FORMAT(starts_on, '%Y-%m-%d') AS startsOn,
        DATE_FORMAT(ends_on, '%Y-%m-%d') AS endsOn FROM law_staff_absences WHERE organization_id = ? AND unit_id = ? AND absence_id = ? FOR UPDATE`,
      [session.tenant.organizationId, session.tenant.unitId, id]);
      if (!current[0]) throw new AgendaNotFoundError();
      absence = validateAbsence(input, { today, previous: { startsOn: current[0].startsOn, endsOn: current[0].endsOn } });
      const scope = this.scope(session, id);
      await connection.execute(`UPDATE law_staff_absences SET starts_on = ?, ends_on = ?, kind = ?, reason_sealed = ?, note_sealed = ?
        WHERE organization_id = ? AND unit_id = ? AND absence_id = ?`,
      [absence.startsOn, absence.endsOn, absence.kind, absence.reason === null ? null : this.protector.seal(absence.reason, scope),
        absence.note === null ? null : this.protector.seal(absence.note, scope), session.tenant.organizationId, session.tenant.unitId, id]);
      await this.audit(connection, session, 'agenda.absence.updated', 'staff_absence', id, {
        subject: current[0].subject, startsOn: absence.startsOn, endsOn: absence.endsOn,
        previous: { startsOn: current[0].startsOn, endsOn: current[0].endsOn },
      });
    });
    return this.get(session, id);
  }

  async deleteAbsence(session: LawSession, id: string): Promise<void> {
    await this.inTransaction(async (connection) => {
      const [current] = await connection.execute<RowDataPacket[]>(`SELECT subject, DATE_FORMAT(starts_on, '%Y-%m-%d') AS startsOn,
        DATE_FORMAT(ends_on, '%Y-%m-%d') AS endsOn FROM law_staff_absences WHERE organization_id = ? AND unit_id = ? AND absence_id = ? FOR UPDATE`,
      [session.tenant.organizationId, session.tenant.unitId, id]);
      if (!current[0]) throw new AgendaNotFoundError();
      await connection.execute(`DELETE FROM law_staff_absences WHERE organization_id = ? AND unit_id = ? AND absence_id = ?`,
        [session.tenant.organizationId, session.tenant.unitId, id]);
      await this.audit(connection, session, 'agenda.absence.deleted', 'staff_absence', id,
        { subject: current[0].subject, startsOn: current[0].startsOn, endsOn: current[0].endsOn });
    });
  }

  /** Calendário de expediente a partir de `from`; o fim da janela cobre recessos longos. */
  async calendar(session: LawSession, from: string, to: string): Promise<UnitCalendar> {
    return new UnitCalendar(await this.listEvents(session, from, to), await this.zone(session));
  }

  async nextBusinessDay(session: LawSession, date: string): Promise<string> {
    if (!isCalendarDate(date)) throw new AgendaInvalidError('date');
    return (await this.calendar(session, date, addDays(date, MAX_RANGE_DAYS - 1))).nextBusinessDay(date);
  }

  private async get(session: LawSession, id: string): Promise<StaffAbsence> {
    const [rows] = await this.pool.execute<AbsenceRow[]>(`${absenceSelect} AND a.absence_id = ?`,
      [session.tenant.organizationId, session.tenant.unitId, id]);
    if (!rows[0]) throw new AgendaNotFoundError();
    return this.toAbsence(session, rows[0], true);
  }

  /**
   * O que a chefia precisa saber logo após registrar um afastamento (REI-718): as tarefas abertas que a pessoa segura e, se
   * quem se afasta é de chefia, quem pode substituí-la no período (servidores que não estão afastados em nenhum dia dele).
   */
  async followUp(session: LawSession, id: string): Promise<AbsenceFollowUp> {
    const absence = await this.get(session, id);
    const scope = { organizationId: session.tenant.organizationId, unitId: session.tenant.unitId };
    const [tasks] = await this.pool.execute<Array<RowDataPacket & { id: string; title: string; dueAt: Date | string | null }>>(`SELECT wi.work_item_id AS id, wi.title,
        wi.due_at AS dueAt
      FROM law_work_items AS wi
      JOIN law_work_item_types AS t ON t.organization_id = wi.organization_id AND t.unit_id = wi.unit_id
        AND t.space_id = wi.space_id AND t.item_type_id = wi.item_type_id AND t.code NOT IN ('expedition', 'determination')
      JOIN law_workflow_states AS s ON s.organization_id = wi.organization_id AND s.unit_id = wi.unit_id
        AND s.space_id = wi.space_id AND s.workflow_id = wi.workflow_id AND s.state_id = wi.state_id AND s.is_terminal = FALSE
      WHERE wi.organization_id = ? AND wi.unit_id = ? AND wi.assignee_issuer = ? AND wi.assignee_subject = ?
      ORDER BY wi.due_at IS NULL, wi.due_at, wi.work_item_id LIMIT ${FOLLOW_UP_TASKS + 1}`,
    [scope.organizationId, scope.unitId, session.issuer, absence.subject]);
    const [leads] = await this.pool.execute<Array<RowDataPacket & { isLead: number }>>(`SELECT EXISTS (SELECT 1 FROM law_user_unit_role_profiles AS p
      WHERE p.issuer = ? AND p.subject = ? AND p.organization_id = ? AND p.unit_id = ? AND p.role_code = 'lead') AS isLead`,
    [session.issuer, absence.subject, scope.organizationId, scope.unitId]);
    const isLead = Boolean(leads[0]?.isLead);
    let candidates: AbsenceFollowUp['candidates'] = [];
    if (isLead) {
      const [rows] = await this.pool.execute<Array<RowDataPacket & { subject: string; displayName: string | null }>>(`SELECT r.subject, a.display_name AS displayName
        FROM law_user_unit_roles AS r
        JOIN law_user_unit_assignments AS a ON a.issuer = r.issuer AND a.subject = r.subject
          AND a.organization_id = r.organization_id AND a.unit_id = r.unit_id AND a.status = 'active'
        WHERE r.organization_id = ? AND r.unit_id = ? AND r.issuer = ? AND r.status = 'active' AND r.subject <> ?
          AND EXISTS (SELECT 1 FROM law_user_unit_role_profiles AS p WHERE p.issuer = r.issuer AND p.subject = r.subject
            AND p.organization_id = r.organization_id AND p.unit_id = r.unit_id AND p.role_code = 'server')
          AND NOT EXISTS (SELECT 1 FROM law_staff_absences AS x WHERE x.organization_id = r.organization_id AND x.unit_id = r.unit_id
            AND x.subject = r.subject AND x.starts_on <= ? AND x.ends_on >= ?)
        ORDER BY a.display_name, r.subject`,
      [scope.organizationId, scope.unitId, session.issuer, absence.subject, absence.endsOn, absence.startsOn]);
      candidates = rows.map((row) => ({ subject: row.subject, displayName: row.displayName }));
    }
    const [existing] = await this.pool.execute<Array<RowDataPacket & { substituteSubject: string }>>(`SELECT substitute_subject AS substituteSubject
      FROM law_unit_substitutes WHERE organization_id = ? AND unit_id = ? AND lead_issuer = ? AND lead_subject = ? AND status = 'active' AND absence_id = ? LIMIT 1`,
    [scope.organizationId, scope.unitId, session.issuer, absence.subject, id]);
    return {
      absence: { id, subject: absence.subject, displayName: absence.displayName, startsOn: absence.startsOn, endsOn: absence.endsOn },
      openTaskCount: Math.min(tasks.length, FOLLOW_UP_TASKS + 1),
      moreTasks: tasks.length > FOLLOW_UP_TASKS,
      tasks: tasks.slice(0, FOLLOW_UP_TASKS).map((task) => ({ id: task.id, title: task.title, dueAt: task.dueAt === null ? null : new Date(task.dueAt).toISOString() })),
      isLead,
      // Só quem é de chefia indica o próprio substituto (a regra de /authorization/substitutes).
      canAssignSubstitute: isLead && session.subject === absence.subject,
      candidates,
      substituteSubject: existing[0]?.substituteSubject ?? null,
    };
  }

  private async getRequest(session: LawSession, id: string): Promise<AbsenceRequest> {
    const [rows] = await this.pool.execute<RequestRow[]>(`${requestSelect} AND r.request_id = ?`, [session.tenant.organizationId, session.tenant.unitId, id]);
    if (!rows[0]) throw new AgendaNotFoundError();
    return this.toRequest(session, rows[0]);
  }

  private requestScope(session: LawSession, requestId: string): string {
    return `${session.tenant.organizationId}/${session.tenant.unitId}/request/${requestId}`;
  }

  private toRequest(session: LawSession, row: RequestRow): AbsenceRequest {
    const scope = this.requestScope(session, row.id);
    return {
      id: row.id, subject: row.subject, displayName: row.displayName, startsOn: row.startsOn, endsOn: row.endsOn, kind: row.kind,
      reason: row.reasonSealed ? this.protector.open(row.reasonSealed, scope) : null,
      note: row.noteSealed ? this.protector.open(row.noteSealed, scope) : null,
      status: row.status, absenceId: row.absenceId, createdAt: new Date(row.createdAt).toISOString(),
    };
  }

  private scope(session: LawSession, absenceId: string): string {
    return `${session.tenant.organizationId}/${session.tenant.unitId}/${absenceId}`;
  }

  private toAbsence(session: LawSession, row: AbsenceRow, withDetails: boolean): StaffAbsence {
    const base: StaffAbsence = { id: row.id, subject: row.subject, displayName: row.displayName, startsOn: row.startsOn, endsOn: row.endsOn };
    if (!withDetails) return base;
    const scope = this.scope(session, row.id);
    return {
      ...base, kind: row.kind,
      reason: row.reasonSealed ? this.protector.open(row.reasonSealed, scope) : null,
      note: row.noteSealed ? this.protector.open(row.noteSealed, scope) : null,
    };
  }

  private async requireMember(connection: PoolConnection, session: LawSession, subject: string): Promise<void> {
    const [rows] = await connection.execute<RowDataPacket[]>(`SELECT 1 FROM law_user_unit_assignments
      WHERE issuer = ? AND subject = ? AND organization_id = ? AND unit_id = ? AND status = 'active' LIMIT 1`,
    [session.issuer, subject, session.tenant.organizationId, session.tenant.unitId]);
    if (!rows.length) throw new AgendaPersonNotFoundError();
  }

  private async inTransaction(operation: (connection: PoolConnection) => Promise<void>): Promise<void> {
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      await operation(connection);
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  private async audit(connection: PoolConnection, session: LawSession, action: string, resourceType: string, resourceId: string,
    eventData: Record<string, unknown>): Promise<void> {
    await recordAudit(connection, session, { action: action, resourceType: resourceType, resourceId: resourceId, data: eventData });
  }
}

type RequestRow = RowDataPacket & {
  id: string; subject: string; displayName: string | null; startsOn: string; endsOn: string; kind: AbsenceKind;
  reasonSealed: Buffer | null; noteSealed: Buffer | null; status: AbsenceRequestStatus; absenceId: string | null; createdAt: Date | string;
};
const requestSelect = `SELECT r.request_id AS id, r.subject, n.display_name AS displayName, DATE_FORMAT(r.starts_on, '%Y-%m-%d') AS startsOn,
    DATE_FORMAT(r.ends_on, '%Y-%m-%d') AS endsOn, r.kind, r.reason_sealed AS reasonSealed, r.note_sealed AS noteSealed, r.status,
    r.absence_id AS absenceId, r.created_at AS createdAt
  FROM law_staff_absence_requests AS r
  LEFT JOIN law_user_unit_assignments AS n ON n.issuer = r.subject_issuer AND n.subject = r.subject
    AND n.organization_id = r.organization_id AND n.unit_id = r.unit_id
  WHERE r.organization_id = ? AND r.unit_id = ?`;
const absenceSelect = `SELECT a.absence_id AS id, a.subject, n.display_name AS displayName, DATE_FORMAT(a.starts_on, '%Y-%m-%d') AS startsOn,
    DATE_FORMAT(a.ends_on, '%Y-%m-%d') AS endsOn, a.kind, a.reason_sealed AS reasonSealed, a.note_sealed AS noteSealed
  FROM law_staff_absences AS a
  LEFT JOIN law_user_unit_assignments AS n ON n.issuer = a.subject_issuer AND n.subject = a.subject
    AND n.organization_id = a.organization_id AND n.unit_id = a.unit_id
  WHERE a.organization_id = ? AND a.unit_id = ?`;

function toEvent(row: EventRow): CalendarEvent {
  const suspends = row.suspendsDeadlines;
  return { id: row.id, kind: row.kind, startsOn: row.startsOn, endsOn: row.endsOn, description: row.description, coverage: row.coverage,
    ...(suspends === null || suspends === undefined ? {} : { suspendsDeadlines: Boolean(suspends) }) };
}

const dateText = { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' } as const;
const rangeQuery = {
  type: 'object', additionalProperties: false, required: ['from', 'to'], properties: { from: dateText, to: dateText },
} as const;
const idParams = {
  type: 'object', additionalProperties: false, required: ['id'], properties: { id: { type: 'string', minLength: 1, maxLength: 36 } },
} as const;
const eventBody = {
  type: 'object', additionalProperties: false, required: ['kind', 'startsOn', 'endsOn', 'description', 'coverage'], properties: {
    kind: { type: 'string', enum: [...EVENT_KINDS] }, startsOn: dateText, endsOn: dateText,
    description: { type: 'string', minLength: 1, maxLength: 160 }, coverage: { type: 'string', enum: [...EVENT_COVERAGES] },
    suspendsDeadlines: { anyOf: [{ type: 'boolean' }, { type: 'null' }] },
  },
} as const;
const absenceFields = {
  kind: { type: 'string', enum: [...ABSENCE_KINDS] }, startsOn: dateText, endsOn: dateText,
  reason: { anyOf: [{ type: 'string', maxLength: REASON_LIMIT }, { type: 'null' }] },
  note: { anyOf: [{ type: 'string', maxLength: NOTE_LIMIT }, { type: 'null' }] },
} as const;
const absenceCreateBody = {
  type: 'object', additionalProperties: false, required: ['subject', 'kind', 'startsOn', 'endsOn', 'reason', 'note'],
  properties: { subject: { type: 'string', minLength: 1, maxLength: 255 }, ...absenceFields },
} as const;
const absenceUpdateBody = {
  type: 'object', additionalProperties: false, required: ['kind', 'startsOn', 'endsOn', 'reason', 'note'], properties: absenceFields,
} as const;

/** O motivo da recusa (`retroactive`, etc.) acompanha o 422 quando o serviço o informa. */
export const agendaErrors: readonly DomainErrorMapping[] = [
  [AgendaInvalidError, (error) => ({ statusCode: 422, body: { error: 'invalid_agenda', reason: error.message || undefined } })],
  [AgendaNotFoundError, 404, 'agenda_not_found'],
  [AgendaConflictError, 409, 'agenda_conflict'],
  [AgendaPersonNotFoundError, 422, 'invalid_person'],
];

export function registerAgendaRoutes(app: FastifyInstance, pool: Pool, secret: string,
  afterCalendarChange?: ConstructorParameters<typeof AgendaService>[2]): void {
  const service = new AgendaService(pool, secret, afterCalendarChange);
  registerDomainErrors(app, agendaErrors);
  /** Consultar a agenda vale para quem tem perfil ativo na unidade com o módulo habilitado; `'authorized'` não verifica o módulo. */
  const moduleEnabled = (request: FastifyRequest): boolean => lawContext(request).authorization.moduleEnabled;
  const session = (request: FastifyRequest): LawSession => lawContext(request).session;

  // Catálogo de feriados nacionais do ano (REI-841): só leitura. A chefia revisa e importa pela carga de feriados.
  app.get<{ Querystring: { year: number } }>('/agenda/holiday-catalog', {
    schema: { querystring: { type: 'object', additionalProperties: false, required: ['year'], properties: { year: { type: 'integer', minimum: 2000, maximum: 2100 } } } },
    config: { permission: 'authorized' },
  }, async (request) => ({ year: request.query.year, holidays: lawNationalHolidays(request.query.year) }));
  app.get<{ Querystring: { from: string; to: string } }>('/agenda/events', { schema: { querystring: rangeQuery }, config: { permission: 'authorized' } }, async (request, reply) => {
    if (!moduleEnabled(request)) return reply.code(403).send({ error: 'permission_denied' });
    return service.listEvents(session(request), request.query.from, request.query.to);
  });
  app.post<{ Body: CalendarEventInput; Querystring: { holidayLoad?: boolean } }>('/agenda/events', {
    schema: { body: eventBody, querystring: { type: 'object', additionalProperties: false, properties: { holidayLoad: { type: 'boolean' } } } },
    config: { permission: 'agenda.manage' },
  }, async (request, reply) => reply.code(201).send(await service.createEvent(session(request), request.body, request.query.holidayLoad === true)));
  app.put<{ Params: { id: string }; Body: CalendarEventInput }>('/agenda/events/:id', { schema: { params: idParams, body: eventBody }, config: { permission: 'agenda.manage' } },
    async (request) => service.updateEvent(session(request), request.params.id, request.body));
  app.delete<{ Params: { id: string } }>('/agenda/events/:id', { schema: { params: idParams }, config: { permission: 'agenda.manage' } }, async (request, reply) => {
    await service.deleteEvent(session(request), request.params.id);
    return reply.code(204).send();
  });

  app.get<{ Querystring: { from: string; to: string } }>('/agenda/absences', { schema: { querystring: rangeQuery }, config: { permission: 'authorized' } }, async (request, reply) => {
    const { session: current, authorization } = lawContext(request);
    if (!authorization.moduleEnabled) return reply.code(403).send({ error: 'permission_denied' });
    return service.listAbsences(current, request.query.from, request.query.to, hasLawPermission(authorization, 'absences.manage'));
  });
  app.post<{ Body: AbsenceInput & { subject: string } }>('/agenda/absences', { schema: { body: absenceCreateBody }, config: { permission: 'absences.manage' } }, async (request, reply) => {
    const { subject, ...input } = request.body;
    return reply.code(201).send(await service.createAbsence(session(request), subject, input));
  });
  app.put<{ Params: { id: string }; Body: AbsenceInput }>('/agenda/absences/:id', { schema: { params: idParams, body: absenceUpdateBody }, config: { permission: 'absences.manage' } },
    async (request) => service.updateAbsence(session(request), request.params.id, request.body));
  app.get<{ Params: { id: string } }>('/agenda/absences/:id/follow-up', { schema: { params: idParams }, config: { permission: 'absences.manage' } },
    async (request) => service.followUp(session(request), request.params.id));
  app.delete<{ Params: { id: string } }>('/agenda/absences/:id', { schema: { params: idParams }, config: { permission: 'absences.manage' } }, async (request, reply) => {
    await service.deleteAbsence(session(request), request.params.id);
    return reply.code(204).send();
  });

  // Pedido do próprio afastamento: qualquer pessoa da unidade pede; só a chefia (absences.manage) decide.
  app.post<{ Body: AbsenceInput }>('/agenda/absence-requests', { schema: { body: absenceUpdateBody }, config: { permission: 'authorized' } }, async (request, reply) => {
    if (!moduleEnabled(request)) return reply.code(403).send({ error: 'permission_denied' });
    return reply.code(201).send(await service.requestAbsence(session(request), request.body));
  });
  app.get('/agenda/absence-requests', { config: { permission: 'authorized' } }, async (request, reply) => {
    const { session: current, authorization } = lawContext(request);
    if (!authorization.moduleEnabled) return reply.code(403).send({ error: 'permission_denied' });
    return service.listAbsenceRequests(current, hasLawPermission(authorization, 'absences.manage'));
  });
  for (const decision of ['approve', 'reject'] as const) {
    app.post<{ Params: { id: string } }>(`/agenda/absence-requests/:id/${decision}`, { schema: { params: idParams }, config: { permission: 'absences.manage' } },
      async (request) => service.decideAbsenceRequest(session(request), request.params.id, decision));
  }
  app.delete<{ Params: { id: string } }>('/agenda/absence-requests/:id', { schema: { params: idParams }, config: { permission: 'authorized' } }, async (request, reply) => {
    if (!moduleEnabled(request)) return reply.code(403).send({ error: 'permission_denied' });
    await service.cancelAbsenceRequest(session(request), request.params.id);
    return reply.code(204).send();
  });

  // Consultas para prazos e distribuição: quantos dias úteis há entre duas datas, qual é o próximo dia útil e quem está afastado.
  app.get<{ Querystring: { from: string; to: string } }>('/agenda/business-days', { schema: { querystring: rangeQuery }, config: { permission: 'authorized' } }, async (request, reply) => {
    if (!moduleEnabled(request)) return reply.code(403).send({ error: 'permission_denied' });
    const calendar = await service.calendar(session(request), request.query.from, request.query.to);
    return { from: request.query.from, to: request.query.to, businessDays: calendar.businessDaysBetween(request.query.from, request.query.to) };
  });
  app.get<{ Querystring: { date: string } }>('/agenda/next-business-day', {
    schema: { querystring: { type: 'object', additionalProperties: false, required: ['date'], properties: { date: dateText } } },
    config: { permission: 'authorized' },
  }, async (request, reply) => {
    if (!moduleEnabled(request)) return reply.code(403).send({ error: 'permission_denied' });
    return { date: request.query.date, nextBusinessDay: await service.nextBusinessDay(session(request), request.query.date) };
  });
  app.get<{ Querystring: { date: string } }>('/agenda/absent', {
    schema: { querystring: { type: 'object', additionalProperties: false, required: ['date'], properties: { date: dateText } } },
    config: { permission: 'authorized' },
  }, async (request, reply) => {
    if (!moduleEnabled(request)) return reply.code(403).send({ error: 'permission_denied' });
    return service.absentOn(session(request), request.query.date);
  });
}
