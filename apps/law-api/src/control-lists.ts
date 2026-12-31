import { lawShortName } from '@fokus/contracts';
import { randomBytes, randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { LAW_CONTROL_REPORT_COLUMNS, lawControlListRecordRenewSchema, type LawControlReportConfig, LAW_CONTROL_LIST_PAGE_SIZE, lawControlListDetaineesSchema, lawControlListHistorySchema, lawControlListInputSchema, lawControlListRecordCloseSchema, lawControlListRecordInputSchema,
  lawControlListRecordSchema, lawControlListRecordsSchema, lawControlListRecordUpdateSchema, lawControlListSchema, lawControlListsSchema, type LawControlList, type LawCharge, type LawControlListDetainee, type LawDetaineeCharge,
  type LawControlListField, type LawControlListHistory, type LawControlListInput, type LawControlListPage, type LawControlListRecord, type LawControlListRecordClose, type LawControlListRecordInput,
  type LawControlListRecordUpdate, type LawControlListValues, type LawControlReviewDecision, type LawCustodyType } from '@fokus/contracts';
import type { LawSession } from '@fokus/auth';
import { recordAudit } from './audit-log.js';
import { readAlertLimits } from './alert-limits.js';
import { processVisibilitySql, type LawRole } from './authorization.js';
import { chargesByDefendant } from './charge-records.js';
import { lockPerson } from './custodies.js';
import { completeEvents, loadCustodyEvents } from './custody-events.js';
import { retryingDeadlock } from './deadlock-retry.js';
import { registerDomainErrors, type DomainErrorMapping } from './http-errors.js';
import { lawContext } from './permission-gate.js';
import { formatCnjNumber, ProcessService } from './processes.js';
import { likeContains } from './sql-like.js';
import { calendarDayOf, loadUnitCalendar, REVIEW_LOOKBACK_DAYS, reviewDeadline, unitToday } from './unit-calendar.js';
import { addCivilDays, unitTimeZones } from './unit-time-zone.js';

/**
 * Listas de controle (Jorge, 26/12/2026): a chefia cria as da unidade, em Expedições, para acompanhar o que continua depois que a
 * expedição termina. A lista de origem "custody" (Réus presos) não guarda registros: mostra as prisões ativas, uma linha por pessoa.
 * As demais têm um registro por pessoa e processo. Nada aparece, nem é contado, de processo que o perfil não pode abrir.
 */
export class ControlListNotFoundError extends Error {}
export class ControlListInvalidError extends Error {}
export class ControlListNameTakenError extends Error {}
/** Só uma lista ativa de réus presos por unidade: todas mostrariam o mesmo. */
export class ControlListCustodyExistsError extends Error {}
export class ControlListArchivedError extends Error {}
/** Um modelo em uso, ou uma tarefa ainda aberta, inclui nela: arquivá-la faria a conclusão deixar de incluir em silêncio. */
export class ControlListSectorError extends Error {}
/** A decisão responde a um ciclo que outra pessoa acabou de encerrar. */
export class ControlReviewChangedError extends Error {}
export class ControlListInUseError extends Error {}
export class ControlRecordNotFoundError extends Error {}
export class ControlRecordInvalidError extends Error {}
export class ControlRecordDuplicateError extends Error {}
export class ControlRecordPersonError extends Error {}
export class ControlRecordProcessError extends Error {}

type ListRow = RowDataPacket & { id: string; name: string; description: string | null; source: 'manual' | 'custody'; reviewDays: number | null; alertDays: number | null; reviewSpaceId: string | null; reviewSectorId: string | null; reviewSectorName: string | null; report: unknown;
  fields: unknown; closeReasons: unknown; archived: number };
type RecordRow = RowDataPacket & { id: string; listId: string; cnjDigits: string; personId: string; personName: string; baseOn: string; nextReviewOn: string | null; reason: string;
  fieldValues: unknown; closedOn: string | null; closeReason: string | null };
type Queryable = Pool | PoolConnection;
/** O processo vai com o id, para achar as imputações; ele não sai na resposta. */
type DetaineeRow = Omit<LawControlListDetainee, 'processes'> & { processes: (Omit<LawControlListDetainee['processes'][number], 'charges' | 'startType' | 'lastDecision'> & { processId: string; custodyId: string | null; reviewBaseOn: string | null })[] };
const detaineeCharge = ({ title, reference, receivedOn, stage, expectedSentenceOn, sentenceKind, sentenceOn, appliedDays, fineOnly, regime, prescription }: LawCharge): LawDetaineeCharge =>
  ({ title, reference, receivedOn, stage, expectedSentenceOn, sentenceKind, sentenceOn, appliedDays, fineOnly, regime, prescriptionOn: prescription.limitOn });
type NewRecord = Pick<LawControlListRecordInput, 'personId' | 'baseOn' | 'reason' | 'values'> & { processId: string; origin?: { spaceId: string; taskId: string } };
export type ControlListFilter = { status?: 'active' | 'closed'; review?: 'overdue' | 'upcoming'; q?: string; page?: number };

export const json = <T>(value: unknown): T => (typeof value === 'string' ? JSON.parse(value) : value) as T;
const clean = (value: string) => value.trim().replace(/\s+/g, ' ');
export const isDay = (value: unknown): value is string => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
};
const dup = (error: unknown): string | null => ((error as { code?: string }).code === 'ER_DUP_ENTRY' ? String((error as Error).message) : null);
export const shown = (value: string | boolean | null | undefined): string | null => (value === null || value === undefined ? null
  : typeof value === 'boolean' ? (value ? 'Sim' : 'Não') : isDay(value) ? value.split('-').reverse().join('/') : value);

/** Colunas da lista: as que já existem mantêm o id e o tipo, as novas ganham id. */
export function normalizedFields(input: LawControlListInput['fields'], current: readonly LawControlListField[]): LawControlListField[] {
  const labels = new Set<string>();
  const ids = new Set<string>();
  return input.map((field) => {
    const known = field.id ? current.find((item) => item.id === field.id) : undefined;
    if (field.id && (!known || known.type !== field.type || ids.has(field.id))) throw new ControlListInvalidError();
    const label = clean(field.label);
    const options = field.type === 'option' ? [...new Set((field.options ?? []).map(clean))] : [];
    if (!label || labels.has(label.toLowerCase()) || (field.type === 'option' && options.length < 2)) throw new ControlListInvalidError();
    labels.add(label.toLowerCase());
    const id = field.id ?? randomBytes(4).toString('hex');
    ids.add(id);
    return { id, label, type: field.type, options };
  });
}

/** Configuração da relação. A coluna retirada da lista sai dela também; a que nunca existiu é recusada. */
export function normalizedReport(input: LawControlReportConfig | null, fields: readonly LawControlListField[], before: readonly LawControlListField[]): LawControlReportConfig | null {
  if (!input) return null;
  const fixed = LAW_CONTROL_REPORT_COLUMNS as readonly string[];
  const known = (list: readonly LawControlListField[], id: string) => list.some((field) => field.id === id);
  if (input.columns.some((id) => !fixed.includes(id) && !known(fields, id) && !known(before, id))) throw new ControlListInvalidError();
  // A ordem do PDF é a da lista: primeiro as fixas, depois as próprias.
  const columns = [...fixed, ...fields.map((field) => field.id)].filter((id) => input.columns.includes(id));
  const recipient = clean(input.recipient);
  if (!recipient || !columns.length) throw new ControlListInvalidError();
  return { recipient, email: input.email?.trim().toLowerCase() || null, day: input.day, columns };
}

/** Valores conferidos com as colunas. O que não veio fica como estava, e uma opção retirada da lista continua valendo onde já foi gravada. */
export function normalizedValues(fields: readonly LawControlListField[], input: LawControlListValues, current: LawControlListValues = {}): LawControlListValues {
  const result: LawControlListValues = { ...current };
  for (const [id, raw] of Object.entries(input)) {
    const field = fields.find((item) => item.id === id);
    if (!field) throw new ControlRecordInvalidError();
    const value = typeof raw === 'string' ? clean(raw) || null : raw;
    const valid = value === null || (field.type === 'boolean' ? typeof value === 'boolean'
      : typeof value === 'string' && (field.type === 'date' ? isDay(value) : field.type === 'option' ? field.options.includes(value) || current[id] === value : value.length <= 200));
    if (!valid) throw new ControlRecordInvalidError();
    result[id] = value;
  }
  return result;
}

const listColumns = `list_id AS id, name, description, source, review_days AS reviewDays, alert_days AS alertDays, columns_config AS fields,
  close_reasons AS closeReasons, archived_at IS NOT NULL AS archived, report_config AS report, review_space_id AS reviewSpaceId, review_sector_id AS reviewSectorId,
  (SELECT s.name FROM law_sectors AS s WHERE s.organization_id = law_control_lists.organization_id AND s.unit_id = law_control_lists.unit_id AND s.space_id = review_space_id AND s.sector_id = review_sector_id) AS reviewSectorName`;
const toList = (row: ListRow): Omit<LawControlList, 'counts'> => ({
  id: row.id, name: row.name, description: row.description, source: row.source, reviewDays: row.reviewDays === null ? null : Number(row.reviewDays),
  alertDays: row.alertDays === null ? null : Number(row.alertDays), reviewSector: row.reviewSectorId ? { spaceId: row.reviewSpaceId!, id: row.reviewSectorId, name: row.reviewSectorName ?? 'Setor excluído' } : null,
  report: json<LawControlReportConfig | null>(row.report), fields: json<LawControlListField[]>(row.fields), closeReasons: json<string[]>(row.closeReasons), archived: Boolean(Number(row.archived)),
});
/** Junta a `plan` o item de trabalho indicado, se ele ainda não terminou. */
const openItem = (column: string) => `JOIN law_work_items AS wi ON wi.organization_id = plan.organization_id AND wi.unit_id = plan.unit_id AND wi.space_id = plan.space_id AND wi.work_item_id = ${column}
  JOIN law_workflow_states AS st ON st.organization_id = wi.organization_id AND st.unit_id = wi.unit_id AND st.space_id = wi.space_id AND st.workflow_id = wi.workflow_id AND st.state_id = wi.state_id AND st.is_terminal = FALSE`;
const recordColumns = `r.record_id AS id, r.list_id AS listId, p.cnj_digits AS cnjDigits, r.person_id AS personId, pe.full_name AS personName, DATE_FORMAT(r.base_on, '%Y-%m-%d') AS baseOn,
  DATE_FORMAT(r.next_review_on, '%Y-%m-%d') AS nextReviewOn, r.entry_reason AS reason, r.field_values AS fieldValues, DATE_FORMAT(r.closed_on, '%Y-%m-%d') AS closedOn, r.close_reason AS closeReason`;
const recordJoins = `FROM law_control_list_records AS r
  JOIN law_processes AS p ON p.organization_id = r.organization_id AND p.unit_id = r.unit_id AND p.process_id = r.process_id
  JOIN law_people AS pe ON pe.organization_id = r.organization_id AND pe.unit_id = r.unit_id AND pe.person_id = r.person_id`;
const toRecord = (row: RecordRow, fields: readonly LawControlListField[]): LawControlListRecord => {
  const stored = json<LawControlListValues>(row.fieldValues);
  return { id: row.id, cnj: formatCnjNumber(row.cnjDigits), personId: row.personId, personName: row.personName, baseOn: row.baseOn, nextReviewOn: row.nextReviewOn, reason: row.reason,
    values: Object.fromEntries(fields.map((field) => [field.id, stored[field.id] ?? null])), closedOn: row.closedOn, closeReason: row.closeReason };
};

export class ControlListService {
  private readonly processes: ProcessService;
  constructor(private readonly pool: Pool) { this.processes = new ProcessService(pool); }

  async lists(session: LawSession, role: LawRole, archived = false): Promise<LawControlList[]> {
    const [rows] = await this.pool.execute<ListRow[]>(`SELECT ${listColumns} FROM law_control_lists
      WHERE organization_id = ? AND unit_id = ?${archived ? '' : ' AND archived_at IS NULL'} ORDER BY archived_at IS NOT NULL, name`, this.scope(session));
    return this.withCounts(session, role, rows.map(toList));
  }

  async save(session: LawSession, role: LawRole, input: LawControlListInput, listId?: string): Promise<LawControlList> {
    const id = listId ?? randomUUID();
    await this.transaction(async (connection) => {
      const before = listId ? await this.list(session, listId, connection, true) : null;
      if (before?.archived) throw new ControlListArchivedError();
      if (before && before.source !== input.source) throw new ControlListInvalidError();
      const custody = input.source === 'custody';
      const reasons = [...new Set(input.closeReasons.map(clean))];
      if (custody ? input.fields.length > 0 || reasons.length > 0 : reasons.length === 0) throw new ControlListInvalidError();
      const next = {
        name: clean(input.name), description: input.description ? clean(input.description) || null : null, reviewDays: input.reviewDays,
        alertDays: input.reviewDays === null ? null : input.alertDays, fields: normalizedFields(input.fields, before?.fields ?? []), closeReasons: reasons,
      };
      // Quem não informa o setor não o altera. Sem revisão periódica, não há o que abrir.
      const chosen = input.reviewSector === undefined ? before?.reviewSector ?? null : input.reviewSector;
      const sector = next.reviewDays !== null && chosen ? await this.reviewSector(connection, session, chosen, before?.reviewSector?.id === chosen.id) : null;
      const report = input.report === undefined ? before?.report ?? null : input.report;
      const nextReport = custody ? null : normalizedReport(report, next.fields, before?.fields ?? []);
      const values = [next.name, next.description, next.reviewDays, next.alertDays, JSON.stringify(next.fields), JSON.stringify(next.closeReasons), sector?.spaceId ?? null, sector?.id ?? null, nextReport ? JSON.stringify(nextReport) : null];
      try {
        if (before) {
          await connection.execute(`UPDATE law_control_lists SET name = ?, description = ?, review_days = ?, alert_days = ?, columns_config = ?, close_reasons = ?, review_space_id = ?, review_sector_id = ?, report_config = ?
            WHERE organization_id = ? AND unit_id = ? AND list_id = ?`, [...values, ...this.scope(session), id]);
        } else {
          await connection.execute(`INSERT INTO law_control_lists (name, description, review_days, alert_days, columns_config, close_reasons, review_space_id, review_sector_id, report_config, organization_id, unit_id, list_id, source,
            created_by_issuer, created_by_subject) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [...values, ...this.scope(session), id, input.source, session.issuer, session.subject]);
        }
      } catch (error) { throw this.conflict(error); }
      const summary = (list: Pick<LawControlList, 'name' | 'reviewDays' | 'alertDays' | 'fields' | 'closeReasons'>, reviewSector: { name: string } | null, listed: LawControlReportConfig | null) => ({
        name: list.name, reviewSector: reviewSector?.name ?? null, reviewDays: list.reviewDays, alertDays: list.alertDays, columns: list.fields.map((field) => field.label).join(', '), closeReasons: list.closeReasons.join(', '), reportRecipient: listed?.recipient ?? null, reportDay: listed?.day ?? null, reportColumns: listed?.columns.join(', ') ?? null });
      await recordAudit(connection, session, { action: before ? 'work.control_list.updated' : 'work.control_list.created', resourceType: 'control_list', resourceId: id,
        ...(before ? { before: summary(before, before.reviewSector, before.report), after: summary(next, sector, nextReport) } : { data: { name: next.name, source: input.source } }) });
    });
    return this.find(session, role, id);
  }

  async setArchived(session: LawSession, role: LawRole, listId: string, archived: boolean): Promise<LawControlList> {
    await this.transaction(async (connection) => {
      const list = await this.list(session, listId, connection, true);
      if (list.archived === archived) return;
      if (archived) {
        // Contam o modelo em uso, a tarefa aberta, que segue a versão com que nasceu, e a que a expedição ainda vai liberar, mesmo de modelo arquivado.
        const [using] = await connection.execute<RowDataPacket[]>(`SELECT 1 FROM law_task_model_versions AS v
          JOIN law_task_models AS m ON m.organization_id = v.organization_id AND m.unit_id = v.unit_id AND m.space_id = v.space_id AND m.model_id = v.model_id
          WHERE v.organization_id = ? AND v.unit_id = ? AND v.control_list_id = ? AND (
            (m.current_version_number = v.version_number AND (m.status <> 'archived' OR EXISTS (SELECT 1 FROM law_expedition_plan_tasks AS plan ${openItem('plan.expedition_id')}
              WHERE plan.organization_id = v.organization_id AND plan.unit_id = v.unit_id AND plan.space_id = v.space_id AND plan.task_model_id = v.model_id AND plan.task_id IS NULL)))
            OR EXISTS (SELECT 1 FROM law_task_model_tracking AS plan ${openItem('plan.task_id')}
              WHERE plan.organization_id = v.organization_id AND plan.unit_id = v.unit_id AND plan.space_id = v.space_id AND plan.model_id = v.model_id AND plan.model_version_number = v.version_number)) LIMIT 1`,
        [...this.scope(session), listId]);
        // Revisão aberta ainda espera a decisão, que só vale em lista ativa.
        const [reviewing] = await connection.execute<RowDataPacket[]>(`SELECT 1 FROM law_control_list_reviews AS plan ${openItem('plan.task_id')}
          WHERE plan.organization_id = ? AND plan.unit_id = ? AND plan.list_id = ? LIMIT 1`, [...this.scope(session), listId]);
        if (using.length || reviewing.length) throw new ControlListInUseError();
      }
      try {
        await connection.execute(`UPDATE law_control_lists SET archived_at = ${archived ? 'CURRENT_TIMESTAMP(3)' : 'NULL'} WHERE organization_id = ? AND unit_id = ? AND list_id = ?`,
          [...this.scope(session), listId]);
      } catch (error) { throw this.conflict(error); }
      await recordAudit(connection, session, { action: archived ? 'work.control_list.archived' : 'work.control_list.restored', resourceType: 'control_list', resourceId: listId, data: { name: list.name } });
    });
    return this.find(session, role, listId);
  }

  async records(session: LawSession, role: LawRole, listId: string, filter: ControlListFilter): Promise<LawControlListPage<LawControlListRecord>> {
    const list = await this.find(session, role, listId);
    if (list.source !== 'manual') throw new ControlListNotFoundError();
    const today = await unitToday(this.pool, session.tenant);
    const visibility = processVisibilitySql('p', session, role);
    const conditions = ['r.organization_id = ?', 'r.unit_id = ?', 'r.list_id = ?', visibility.sql, `r.closed_on IS ${filter.status === 'closed' ? 'NOT ' : ''}NULL`];
    const values: (string | number)[] = [...this.scope(session), listId, ...visibility.values];
    if (filter.review === 'overdue') { conditions.push('r.next_review_on < ?'); values.push(today); }
    if (filter.review === 'upcoming') { conditions.push('r.next_review_on BETWEEN ? AND ?'); values.push(today, addCivilDays(today, list.alertDays ?? 0)); }
    const query = filter.q?.trim();
    if (query) {
      const digits = query.replace(/\D/g, '');
      conditions.push(`(pe.full_name LIKE ?${digits ? ' OR p.cnj_digits LIKE ?' : ''})`);
      values.push(likeContains(query), ...(digits ? [`%${digits}%`] : []));
    }
    const where = conditions.join(' AND ');
    const [[count]] = await this.pool.execute<Array<RowDataPacket & { total: number }>>(`SELECT COUNT(*) AS total ${recordJoins} WHERE ${where}`, values);
    const total = Number(count!.total);
    const page = this.page(filter.page, total);
    // Página e tamanho são inteiros conferidos: o MySQL não aceita os dois como parâmetros preparados.
    const [rows] = await this.pool.execute<RecordRow[]>(`SELECT ${recordColumns} ${recordJoins} WHERE ${where}
      ORDER BY ${filter.status === 'closed' ? 'r.closed_on DESC' : 'r.next_review_on IS NULL, r.next_review_on'}, pe.full_name, r.record_id
      LIMIT ${LAW_CONTROL_LIST_PAGE_SIZE} OFFSET ${(page - 1) * LAW_CONTROL_LIST_PAGE_SIZE}`, values);
    const reviews = await this.openReviews(session, 'record', rows.map((row) => row.id));
    const reviewBy = await this.reviewDeadlines(session, rows.map((row) => row.nextReviewOn));
    return { list, total, page, pageSize: LAW_CONTROL_LIST_PAGE_SIZE, today, items: rows.map((row) => ({ ...toRecord(row, list.fields), reviewTaskId: reviews.get(row.id) ?? null, reviewBy: reviewBy(row.nextReviewOn) })) };
  }

  /** Lista de réus presos: uma linha por pessoa, com a situação em cada processo dela que o perfil abre. */
  async detainees(session: LawSession, role: LawRole, listId: string, filter: ControlListFilter): Promise<LawControlListPage<LawControlListDetainee>> {
    const list = await this.find(session, role, listId);
    if (list.source !== 'custody') throw new ControlListNotFoundError();
    const today = await unitToday(this.pool, session.tenant);
    const query = filter.q?.trim().toLowerCase() ?? '';
    const digits = query.replace(/\D/g, '');
    const plain = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const items = (await this.allDetainees(session, role, list.reviewDays)).filter((item) => this.inReview(item.nextReviewOn, filter.review, today, list.alertDays)
      && (!query || plain(item.personName).includes(plain(query)) || (digits !== '' && item.processes.some((process) => process.cnj.replace(/\D/g, '').includes(digits)))));
    const page = this.page(filter.page, items.length);
    const shown = items.slice((page - 1) * LAW_CONTROL_LIST_PAGE_SIZE, page * LAW_CONTROL_LIST_PAGE_SIZE);
    // Crime e pena só dos que aparecem, e só dos processos que o perfil abre: os demais não chegam a `processes`.
    const charges = shown.length ? await chargesByDefendant(this.pool, session.tenant, { today, limits: await readAlertLimits(this.pool, session.tenant) }) : new Map<string, LawCharge[]>();
    const events = await loadCustodyEvents(this.pool, session.tenant, shown.flatMap((item) => item.processes.flatMap((process) => process.custodyId ?? [])));
    const pathOf = (process: { type: LawCustodyType | null; startedOn: string | null; facility: string | null }, custodyId: string | null, reviewBaseOn: string | null) => {
      if (!custodyId) return { startType: null, lastDecision: null };
      const [start, ...later] = completeEvents({ type: process.type!, startedOn: process.startedOn!, reviewBaseOn: reviewBaseOn!, facility: process.facility }, events.get(custodyId) ?? []);
      const last = later.filter((event) => event.kind !== 'transfer').at(-1);
      return { startType: start!.type, lastDecision: last ? { kind: last.kind, on: last.on } : null };
    };
    return { list, total: items.length, page, pageSize: LAW_CONTROL_LIST_PAGE_SIZE, today, items: shown.map((item) => ({ ...item, processes: item.processes.map(({ processId, custodyId, reviewBaseOn, ...process }) => ({
      ...process, ...pathOf(process, custodyId, reviewBaseOn), charges: (charges.get(`${processId}:${item.personId}`) ?? []).map(detaineeCharge) })) })) };
  }

  async include(session: LawSession, role: LawRole, listId: string, input: LawControlListRecordInput): Promise<LawControlListRecord> {
    const process = await this.processes.findByCnj(session, role, input.cnj);
    if (!process) throw new ControlRecordProcessError();
    const today = await unitToday(this.pool, session.tenant);
    if (input.baseOn > today) throw new ControlRecordInvalidError();
    const id = randomUUID();
    await this.transaction(async (connection) => {
      const list = await this.writable(session, listId, connection);
      await this.linked(connection, session, process.id, input.personId);
      await this.insert(connection, session, list, id, { ...input, processId: process.id });
    });
    return this.record(session, role, listId, id);
  }

  /** Prorrogação decidida fora de uma tarefa de revisão, pela própria lista. */
  async renew(session: LawSession, role: LawRole, listId: string, recordId: string, input: { decidedOn: string }): Promise<LawControlListRecord> {
    const today = await unitToday(this.pool, session.tenant);
    await this.transaction((connection) => this.decide(connection, session, role, listId, recordId, { outcome: 'renewed', decidedOn: input.decidedOn }, today));
    return this.record(session, role, listId, recordId);
  }

  /** Decisão da revisão. Prorrogar exige data posterior à data-base, e o prazo recomeça nela; os demais dados não mudam. */
  async decide(connection: PoolConnection, session: LawSession, role: LawRole, listId: string, recordId: string, decision: LawControlReviewDecision, today: string, reviewedBaseOn?: string): Promise<void> {
    const list = await this.writable(session, listId, connection);
    const row = await this.openRecord(connection, session, role, listId, recordId);
    // Com o registro travado: se foi prorrogado enquanto a tarefa era concluída, a resposta não vale para a nova medida.
    if (reviewedBaseOn !== undefined && row.baseOn !== reviewedBaseOn) throw new ControlReviewChangedError();
    if (decision.outcome === 'closed') { await this.finish(connection, session, list, row, { closedOn: decision.decidedOn, reason: decision.reason }, today); return; }
    if (decision.decidedOn <= row.baseOn || decision.decidedOn > today) throw new ControlRecordInvalidError();
    const nextReviewOn = list.reviewDays === null ? null : addCivilDays(decision.decidedOn, list.reviewDays);
    await connection.execute(`UPDATE law_control_list_records SET entered_base_on = COALESCE(entered_base_on, base_on), base_on = ?, next_review_on = ? WHERE organization_id = ? AND unit_id = ? AND record_id = ?`, [decision.decidedOn, nextReviewOn, ...this.scope(session), recordId]);
    await this.log(connection, session, recordId, 'renewed', [{ label: 'Data da decisão', before: shown(row.baseOn), after: shown(decision.decidedOn) },
      { label: 'Próxima revisão', before: shown(row.nextReviewOn), after: shown(nextReviewOn) }], listId);
  }

  private async finish(connection: PoolConnection, session: LawSession, list: Omit<LawControlList, 'counts'>, row: RecordRow, input: LawControlListRecordClose, today: string): Promise<void> {
    if (!list.closeReasons.includes(input.reason) || input.closedOn > today || input.closedOn < row.baseOn) throw new ControlRecordInvalidError();
    await connection.execute(`UPDATE law_control_list_records SET closed_on = ?, close_reason = ? WHERE organization_id = ? AND unit_id = ? AND record_id = ?`,
      [input.closedOn, input.reason, ...this.scope(session), row.id]);
    await this.log(connection, session, row.id, 'closed', [{ label: 'Motivo do encerramento', before: null, after: input.reason }, { label: 'Data do encerramento', before: null, after: shown(input.closedOn) }], list.id);
  }

  /** Inclusão pela conclusão de uma tarefa, na transação dela. Quem já está ativo na lista, pelo mesmo processo, continua com o registro que tem. */
  async enter(connection: PoolConnection, session: LawSession, listId: string, input: Omit<NewRecord, 'personId'> & { personIds: readonly string[] }): Promise<void> {
    const list = await this.writable(session, listId, connection);
    // O fuso é lido pela conexão da transação: pedir outra ao pool, com todas em uso, travaria a API.
    if (input.baseOn > calendarDayOf(new Date(), await unitTimeZones(this.pool).zoneOf(session.tenant, connection))) throw new ControlRecordInvalidError();
    for (const personId of [...new Set(input.personIds)].sort()) {
      await this.linked(connection, session, input.processId, personId);
      const [active] = await connection.execute<RowDataPacket[]>(`SELECT 1 FROM law_control_list_records WHERE organization_id = ? AND unit_id = ? AND list_id = ? AND process_id = ? AND person_id = ? AND closed_on IS NULL LIMIT 1`,
        [...this.scope(session), listId, input.processId, personId]);
      if (!active.length) await this.insert(connection, session, list, randomUUID(), { ...input, personId });
    }
  }

  /** Leva os registros ativos da pessoa para o processo ligado, com a data-base e a revisão que tinham. Nada é encerrado nem refeito.
   *  O histórico não cita os números: quem abre a lista pode não abrir o processo de onde o registro veio. */
  async follow(connection: PoolConnection, session: LawSession, personId: string, from: { id: string }, to: { id: string }): Promise<number> {
    const [rows] = await connection.execute<Array<RowDataPacket & { id: string; listId: string }>>(`SELECT record_id AS id, list_id AS listId FROM law_control_list_records
      WHERE organization_id = ? AND unit_id = ? AND process_id = ? AND person_id = ? AND closed_on IS NULL ORDER BY record_id FOR UPDATE`, [...this.scope(session), from.id, personId]);
    for (const { id, listId } of rows) {
      try {
        await connection.execute('UPDATE law_control_list_records SET process_id = ? WHERE organization_id = ? AND unit_id = ? AND record_id = ?', [to.id, ...this.scope(session), id]);
      } catch (error) {
        if (dup(error)) throw new ControlRecordDuplicateError();
        throw error;
      }
      await this.log(connection, session, id, 'updated', [{ label: 'Processo', before: null, after: 'Passou para um processo ligado' }], listId);
    }
    return rows.length;
  }

  async configuration(session: LawSession, listId: string): Promise<Omit<LawControlList, 'counts'>> { return this.list(session, listId, this.pool); }

  /** Trava a pessoa e confere o vínculo dela com o processo. */
  private async linked(connection: PoolConnection, session: LawSession, processId: string, personId: string): Promise<void> {
    await lockPerson(connection, session.tenant, personId);
    const [links] = await connection.execute<RowDataPacket[]>(`SELECT 1 FROM law_process_people WHERE organization_id = ? AND unit_id = ? AND process_id = ? AND person_id = ? FOR SHARE`,
      [...this.scope(session), processId, personId]);
    if (!links[0]) throw new ControlRecordPersonError();
  }

  private async insert(connection: PoolConnection, session: LawSession, list: Omit<LawControlList, 'counts'>, id: string, input: NewRecord): Promise<void> {
    const values = normalizedValues(list.fields, input.values);
    const nextReviewOn = list.reviewDays === null ? null : addCivilDays(input.baseOn, list.reviewDays);
    try {
      await connection.execute(`INSERT INTO law_control_list_records (organization_id, unit_id, record_id, list_id, process_id, person_id, base_on, next_review_on, entry_reason, field_values,
        created_by_issuer, created_by_subject, origin_space_id, origin_task_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [...this.scope(session), id, list.id, input.processId, input.personId, input.baseOn, nextReviewOn, clean(input.reason), JSON.stringify(values), session.issuer, session.subject,
        input.origin?.spaceId ?? null, input.origin?.taskId ?? null]);
    } catch (error) {
      if (dup(error)) throw new ControlRecordDuplicateError();
      throw error;
    }
    // Os valores iniciais entram no histórico: a coluna pode ser retirada da lista depois.
    const filled = list.fields.filter((field) => (values[field.id] ?? null) !== null).map((field) => ({ label: field.label, before: null, after: shown(values[field.id]) }));
    await this.log(connection, session, id, 'included', [{ label: 'Motivo da inclusão', before: null, after: clean(input.reason) }, { label: 'Data-base', before: null, after: shown(input.baseOn) }, ...filled], list.id);
  }

  async update(session: LawSession, role: LawRole, listId: string, recordId: string, input: LawControlListRecordUpdate): Promise<LawControlListRecord> {
    const today = await unitToday(this.pool, session.tenant);
    if (input.baseOn && input.baseOn > today) throw new ControlRecordInvalidError();
    await this.transaction(async (connection) => {
      const list = await this.writable(session, listId, connection);
      const row = await this.openRecord(connection, session, role, listId, recordId);
      const current = json<LawControlListValues>(row.fieldValues);
      const values = normalizedValues(list.fields, input.values ?? {}, current);
      const baseOn = input.baseOn ?? row.baseOn;
      // A próxima revisão só é recontada quando a data-base muda: a configuração nova da lista não mexe em data já gravada.
      const nextReviewOn = baseOn === row.baseOn ? row.nextReviewOn : list.reviewDays === null ? null : addCivilDays(baseOn, list.reviewDays);
      const changes = [
        ...(baseOn === row.baseOn ? [] : [{ label: 'Data-base', before: shown(row.baseOn), after: shown(baseOn) }]),
        ...list.fields.filter((field) => (values[field.id] ?? null) !== (current[field.id] ?? null)).map((field) => ({ label: field.label, before: shown(current[field.id]), after: shown(values[field.id]) })),
      ];
      if (changes.length === 0) return;
      await connection.execute(`UPDATE law_control_list_records SET base_on = ?, next_review_on = ?, field_values = ? WHERE organization_id = ? AND unit_id = ? AND record_id = ?`,
        [baseOn, nextReviewOn, JSON.stringify(values), ...this.scope(session), recordId]);
      await this.log(connection, session, recordId, 'updated', changes, listId);
    });
    return this.record(session, role, listId, recordId);
  }

  async close(session: LawSession, role: LawRole, listId: string, recordId: string, input: LawControlListRecordClose): Promise<LawControlListRecord> {
    const today = await unitToday(this.pool, session.tenant);
    await this.transaction(async (connection) => {
      const list = await this.writable(session, listId, connection);
      const row = await this.openRecord(connection, session, role, listId, recordId);
      await this.finish(connection, session, list, row, input, today);
    });
    return this.record(session, role, listId, recordId);
  }

  async history(session: LawSession, role: LawRole, listId: string, recordId: string): Promise<LawControlListHistory> {
    await this.record(session, role, listId, recordId);
    const [rows] = await this.pool.execute<Array<RowDataPacket & { id: string; action: LawControlListHistory['events'][number]['action']; actor: string | null; at: Date; changes: unknown }>>(`
      SELECT h.event_id AS id, h.action, a.display_name AS actor, h.occurred_at AS at, h.changes FROM law_control_list_history AS h
      LEFT JOIN law_user_unit_assignments AS a ON a.organization_id = h.organization_id AND a.unit_id = h.unit_id AND a.issuer = h.actor_issuer AND a.subject = h.actor_subject
      WHERE h.organization_id = ? AND h.unit_id = ? AND h.record_id = ? ORDER BY h.occurred_at DESC, h.event_id LIMIT 100`, [...this.scope(session), recordId]);
    return { events: rows.map((row) => ({ id: row.id, action: row.action, actor: lawShortName(row.actor) || 'Não informado', at: new Date(row.at).toISOString(), changes: json(row.changes) })) };
  }

  /** Setor que recebe as revisões. Um setor arquivado depois continua gravado, mas não pode ser escolhido. */
  private async reviewSector(connection: PoolConnection, session: LawSession, chosen: { spaceId: string; id: string }, kept: boolean): Promise<{ spaceId: string; id: string; name: string }> {
    const [rows] = await connection.execute<Array<RowDataPacket & { name: string }>>(`SELECT name FROM law_sectors WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND sector_id = ?${kept ? '' : ` AND status = 'active'
        AND EXISTS (SELECT 1 FROM law_work_spaces AS sp WHERE sp.organization_id = law_sectors.organization_id AND sp.unit_id = law_sectors.unit_id AND sp.space_id = law_sectors.space_id AND sp.status = 'active')`} FOR SHARE`,
      [...this.scope(session), chosen.spaceId, chosen.id]);
    if (!rows[0]) throw new ControlListSectorError();
    return { spaceId: chosen.spaceId, id: chosen.id, name: rows[0].name };
  }

  /** Tarefa de revisão em andamento de cada registro, ou prisão. */
  private async openReviews(session: LawSession, kind: 'record' | 'custody', ids: readonly string[]): Promise<Map<string, string>> {
    if (ids.length === 0) return new Map();
    const [rows] = await this.pool.execute<Array<RowDataPacket & { id: string; taskId: string }>>(`SELECT plan.${kind}_id AS id, plan.task_id AS taskId
      FROM law_control_list_reviews AS plan ${openItem('plan.task_id')} WHERE plan.organization_id = ? AND plan.unit_id = ? AND plan.${kind}_id IN (${ids.map(() => '?').join(', ')})`, [...this.scope(session), ...ids]);
    return new Map(rows.map((row) => [row.id, row.taskId]));
  }

  /** Até quando decidir, quando a data da revisão cai em dia sem expediente. Nulo quando não há o que antecipar. */
  private async reviewDeadlines(session: LawSession, dates: readonly (string | null)[]): Promise<(date: string | null) => string | null> {
    const days = dates.filter((date): date is string => date !== null).sort();
    if (days.length === 0) return () => null;
    const calendar = await loadUnitCalendar(this.pool, session.tenant, addCivilDays(days[0]!, -REVIEW_LOOKBACK_DAYS), days.at(-1)!);
    return (date) => { const deadline = date && reviewDeadline(calendar, date); return deadline === date ? null : deadline; };
  }

  private scope(session: LawSession): [string, string] { return [session.tenant.organizationId, session.tenant.unitId]; }

  private page(requested: number | undefined, total: number): number {
    return Math.min(Math.max(1, Math.trunc(requested ?? 1)), Math.max(1, Math.ceil(total / LAW_CONTROL_LIST_PAGE_SIZE)));
  }

  private inReview(date: string | null, review: ControlListFilter['review'], today: string, alertDays: number | null): boolean {
    if (!review) return true;
    if (!date) return false;
    return review === 'overdue' ? date < today : date >= today && date <= addCivilDays(today, alertDays ?? 0);
  }

  private async list(session: LawSession, listId: string, db: Queryable, lock = false): Promise<Omit<LawControlList, 'counts'>> {
    const [rows] = await db.execute<ListRow[]>(`SELECT ${listColumns} FROM law_control_lists WHERE organization_id = ? AND unit_id = ? AND list_id = ?${lock ? ' FOR UPDATE' : ''}`, [...this.scope(session), listId]);
    if (!rows[0]) throw new ControlListNotFoundError();
    return toList(rows[0]);
  }

  private async find(session: LawSession, role: LawRole, listId: string): Promise<LawControlList> {
    return (await this.withCounts(session, role, [await this.list(session, listId, this.pool)]))[0]!;
  }

  /** Lista que aceita registros. A leitura trava a configuração até o registro ser gravado. */
  private async writable(session: LawSession, listId: string, connection: PoolConnection): Promise<Omit<LawControlList, 'counts'>> {
    const [rows] = await connection.execute<ListRow[]>(`SELECT ${listColumns} FROM law_control_lists WHERE organization_id = ? AND unit_id = ? AND list_id = ? FOR SHARE`, [...this.scope(session), listId]);
    if (!rows[0] || rows[0].source !== 'manual') throw new ControlListNotFoundError();
    const list = toList(rows[0]);
    if (list.archived) throw new ControlListArchivedError();
    return list;
  }

  private async withCounts(session: LawSession, role: LawRole, lists: Array<Omit<LawControlList, 'counts'>>): Promise<LawControlList[]> {
    if (lists.length === 0) return [];
    const today = await unitToday(this.pool, session.tenant);
    const visibility = processVisibilitySql('p', session, role);
    const [rows] = await this.pool.execute<Array<RowDataPacket & { listId: string; active: number; overdue: number | string; upcoming: number | string }>>(`SELECT r.list_id AS listId, COUNT(*) AS active,
        COALESCE(SUM(r.next_review_on < ?), 0) AS overdue, COALESCE(SUM(r.next_review_on >= ? AND r.next_review_on <= DATE_ADD(?, INTERVAL COALESCE(cl.alert_days, 0) DAY)), 0) AS upcoming
      FROM law_control_list_records AS r
      JOIN law_control_lists AS cl ON cl.organization_id = r.organization_id AND cl.unit_id = r.unit_id AND cl.list_id = r.list_id
      JOIN law_processes AS p ON p.organization_id = r.organization_id AND p.unit_id = r.unit_id AND p.process_id = r.process_id
      WHERE r.organization_id = ? AND r.unit_id = ? AND r.closed_on IS NULL AND ${visibility.sql} GROUP BY r.list_id`, [today, today, today, ...this.scope(session), ...visibility.values]);
    const manual = new Map(rows.map((row) => [row.listId, { active: Number(row.active), overdue: Number(row.overdue), upcoming: Number(row.upcoming) }]));
    return Promise.all(lists.map(async (list) => {
      if (list.source === 'manual') return { ...list, counts: manual.get(list.id) ?? { active: 0, overdue: 0, upcoming: 0 } };
      const people = await this.allDetainees(session, role, list.reviewDays);
      return { ...list, counts: { active: people.length, overdue: people.filter((item) => this.inReview(item.nextReviewOn, 'overdue', today, list.alertDays)).length,
        upcoming: people.filter((item) => this.inReview(item.nextReviewOn, 'upcoming', today, list.alertDays)).length } };
    }));
  }

  private async allDetainees(session: LawSession, role: LawRole, reviewDays: number | null): Promise<DetaineeRow[]> {
    const visibility = processVisibilitySql('p', session, role);
    // Todo processo que o perfil abre em que a pessoa presa é ré, com a prisão por ele, se houver.
    const [links] = await this.pool.execute<Array<RowDataPacket & { personId: string; personName: string; birthDate: string | null; processId: string; cnjDigits: string; custodyId: string | null; type: LawCustodyType | null; startedOn: string | null; reviewBaseOn: string | null; facility: string | null }>>(`
      SELECT l.person_id AS personId, pe.full_name AS personName, DATE_FORMAT(pe.birth_date, '%Y-%m-%d') AS birthDate, p.process_id AS processId, p.cnj_digits AS cnjDigits, c.custody_id AS custodyId, c.custody_type AS type, DATE_FORMAT(c.started_on, '%Y-%m-%d') AS startedOn,
        DATE_FORMAT(c.review_base_on, '%Y-%m-%d') AS reviewBaseOn, c.facility
      FROM law_process_people AS l
      JOIN law_people AS pe ON pe.organization_id = l.organization_id AND pe.unit_id = l.unit_id AND pe.person_id = l.person_id
      JOIN law_processes AS p ON p.organization_id = l.organization_id AND p.unit_id = l.unit_id AND p.process_id = l.process_id
      LEFT JOIN law_person_custodies AS c ON c.organization_id = l.organization_id AND c.unit_id = l.unit_id AND c.person_id = l.person_id AND c.process_id = l.process_id AND c.ended_on IS NULL
      WHERE l.organization_id = ? AND l.unit_id = ? AND l.role_code = 'defendant' AND ${visibility.sql}
        AND EXISTS (SELECT 1 FROM law_person_custodies AS a WHERE a.organization_id = l.organization_id AND a.unit_id = l.unit_id AND a.person_id = l.person_id AND a.ended_on IS NULL)
      ORDER BY pe.full_name, l.person_id, c.custody_id IS NULL, p.cnj_digits`, [...this.scope(session), ...visibility.values]);
    if (links.length === 0) return [];
    const [others] = await this.pool.execute<Array<RowDataPacket & { personId: string; internal: number; readable: number | null; process: string | null; court: string | null; type: LawCustodyType; startedOn: string; facility: string | null; checkedOn: string | null }>>(`
      SELECT c.person_id AS personId, c.process_id IS NOT NULL AS internal, ${visibility.sql} AS readable, c.external_process AS process, c.external_court AS court, c.custody_type AS type, DATE_FORMAT(c.started_on, '%Y-%m-%d') AS startedOn, c.facility,
        DATE_FORMAT(c.checked_on, '%Y-%m-%d') AS checkedOn
      FROM law_person_custodies AS c
      LEFT JOIN law_processes AS p ON p.organization_id = c.organization_id AND p.unit_id = c.unit_id AND p.process_id = c.process_id
      WHERE c.organization_id = ? AND c.unit_id = ? AND c.ended_on IS NULL ORDER BY c.started_on, c.custody_id`, [...visibility.values, ...this.scope(session)]);
    const reviewOf = (row: (typeof links)[number]) => (row.type === 'preventive' && row.reviewBaseOn && reviewDays !== null ? addCivilDays(row.reviewBaseOn, reviewDays) : null);
    const reviews = await this.openReviews(session, 'custody', links.flatMap((row) => (row.custodyId ? [row.custodyId] : [])));
    const reviewBy = await this.reviewDeadlines(session, links.map(reviewOf));
    const people = new Map<string, DetaineeRow>();
    const since = (person: DetaineeRow, day: string | null) => { if (day && (!person.detainedSince || day < person.detainedSince)) person.detainedSince = day; };
    for (const row of links) {
      const person = people.get(row.personId) ?? { personId: row.personId, personName: row.personName, birthDate: row.birthDate, detainedSince: null, processes: [], external: [], restrictedActive: false, nextReviewOn: null };
      const nextReviewOn = reviewOf(row);
      since(person, row.startedOn);
      person.processes.push({ processId: row.processId, custodyId: row.custodyId, reviewBaseOn: row.reviewBaseOn, cnj: formatCnjNumber(row.cnjDigits), situation: row.type ? 'detained' : 'released', type: row.type, startedOn: row.startedOn, facility: row.facility, nextReviewOn,
        reviewTaskId: (row.custodyId && reviews.get(row.custodyId)) || null, reviewBy: reviewBy(nextReviewOn) });
      if (nextReviewOn && (!person.nextReviewOn || nextReviewOn < person.nextReviewOn)) person.nextReviewOn = nextReviewOn;
      people.set(row.personId, person);
    }
    for (const row of others) {
      const person = people.get(row.personId);
      if (!person) continue;
      if (!Number(row.internal)) { since(person, row.startedOn); person.external.push({ process: row.process, court: row.court!, type: row.type, startedOn: row.startedOn, facility: row.facility, checkedOn: row.checkedOn! }); }
      else if (Number(row.readable) !== 1) person.restrictedActive = true;
    }
    // Quem está preso há mais tempo vem primeiro (Jorge, 31/12/2026).
    return [...people.values()].sort((a, b) => (a.detainedSince ?? '9999').localeCompare(b.detainedSince ?? '9999') || a.personName.localeCompare(b.personName, 'pt-BR'));
  }

  private async record(session: LawSession, role: LawRole, listId: string, recordId: string): Promise<LawControlListRecord> {
    const list = await this.list(session, listId, this.pool);
    return toRecord(await this.readRecord(this.pool, session, role, listId, recordId), list.fields);
  }

  private async readRecord(db: Queryable, session: LawSession, role: LawRole, listId: string, recordId: string, lock = ''): Promise<RecordRow> {
    const visibility = processVisibilitySql('p', session, role);
    const [rows] = await db.execute<RecordRow[]>(`SELECT ${recordColumns} ${recordJoins} WHERE r.organization_id = ? AND r.unit_id = ? AND r.list_id = ? AND r.record_id = ? AND ${visibility.sql}${lock}`,
      [...this.scope(session), listId, recordId, ...visibility.values]);
    if (!rows[0]) throw new ControlRecordNotFoundError();
    return rows[0];
  }

  private async openRecord(connection: PoolConnection, session: LawSession, role: LawRole, listId: string, recordId: string): Promise<RecordRow> {
    const row = await this.readRecord(connection, session, role, listId, recordId, ' FOR UPDATE OF r');
    if (row.closedOn) throw new ControlRecordNotFoundError();
    return row;
  }

  private async log(connection: PoolConnection, session: LawSession, recordId: string, action: LawControlListHistory['events'][number]['action'], changes: LawControlListHistory['events'][number]['changes'], listId: string): Promise<void> {
    await connection.execute(`INSERT INTO law_control_list_history (organization_id, unit_id, event_id, record_id, action, changes, actor_issuer, actor_subject) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [...this.scope(session), randomUUID(), recordId, action, JSON.stringify(changes), session.issuer, session.subject]);
    // A auditoria guarda a ação, os ids e os nomes das colunas; os valores ficam só no histórico do registro.
    await recordAudit(connection, session, { action: `work.control_list.record_${action}`, resourceType: 'control_list_record', resourceId: recordId, data: { listId, fields: changes.map((change) => change.label) } });
  }

  private conflict(error: unknown): unknown {
    const message = dup(error);
    if (!message) return error;
    return message.includes('law_control_lists_custody') ? new ControlListCustodyExistsError() : new ControlListNameTakenError();
  }

  private transaction(work: (connection: PoolConnection) => Promise<void>): Promise<void> {
    return retryingDeadlock(async () => {
      const connection = await this.pool.getConnection();
      try {
        await connection.beginTransaction();
        await work(connection);
        await connection.commit();
      } catch (error) {
        await connection.rollback();
        throw error;
      } finally {
        connection.release();
      }
    });
  }
}

export const controlListErrors: readonly DomainErrorMapping[] = [
  [ControlListNotFoundError, 404, 'control_list_not_found'],
  [ControlListInvalidError, 422, 'invalid_control_list'],
  [ControlListNameTakenError, 409, 'control_list_name_taken'],
  [ControlListCustodyExistsError, 409, 'control_list_custody_exists'],
  [ControlListArchivedError, 409, 'control_list_archived'],
  [ControlListInUseError, 409, 'control_list_in_use'],
  [ControlReviewChangedError, 409, 'control_review_changed'],
  [ControlListSectorError, 422, 'review_sector_not_found'],
  [ControlRecordNotFoundError, 404, 'control_record_not_found'],
  [ControlRecordInvalidError, 422, 'invalid_control_record'],
  [ControlRecordDuplicateError, 409, 'control_record_already_active'],
  [ControlRecordPersonError, 422, 'person_not_in_process'],
  [ControlRecordProcessError, 404, 'process_not_found'],
];

const id = { type: 'string', minLength: 1, maxLength: 64 } as const;
const listParams = { type: 'object', additionalProperties: false, required: ['listId'], properties: { listId: id } } as const;
const recordParams = { type: 'object', additionalProperties: false, required: ['listId', 'recordId'], properties: { listId: id, recordId: id } } as const;
const pageQuery = { type: 'object', additionalProperties: false, properties: {
  status: { type: 'string', enum: ['active', 'closed'] }, review: { type: 'string', enum: ['overdue', 'upcoming'] }, q: { type: 'string', maxLength: 100 },
  page: { type: 'integer', minimum: 1, maximum: 100_000 } } } as const;
type ListParams = { listId: string };
type RecordParams = { listId: string; recordId: string };

/** Abre as revisões que a gravação acabou de tornar devidas, sem esperar a rotina. Uma falha aqui não desfaz o que foi gravado. */
export type OpenReviews = (scope: { organizationId: string; unitId: string }) => Promise<void>;

export function registerControlListRoutes(app: FastifyInstance, pool: Pool, openReviews: OpenReviews = async () => undefined, service = new ControlListService(pool)): void {
  registerDomainErrors(app, controlListErrors);
  // A lista mostra nome de pessoa e número de processo: exige também as duas leituras.
  const read = { permission: ['work.read', 'process.read', 'person.read'] } as const;
  const write = { permission: ['work.update', 'process.read', 'person.read'] } as const;
  const configure = { permission: ['work.catalog.manage', 'process.read', 'person.read'] } as const;

  app.get<{ Querystring: { archived?: boolean } }>('/control-lists', {
    schema: { querystring: { type: 'object', additionalProperties: false, properties: { archived: { type: 'boolean' } } }, response: { 200: lawControlListsSchema } }, config: read,
  }, async (request) => {
    const { session, authorization } = lawContext(request);
    return { lists: await service.lists(session, authorization.role, request.query.archived === true) };
  });
  app.post<{ Body: LawControlListInput }>('/control-lists', { schema: { body: lawControlListInputSchema, response: { 201: lawControlListSchema } }, config: configure }, async (request, reply) => {
    const { session, authorization } = lawContext(request);
    const saved = await service.save(session, authorization.role, request.body);
    await openReviews(session.tenant);
    return reply.code(201).send(saved);
  });
  app.put<{ Params: ListParams; Body: LawControlListInput }>('/control-lists/:listId', { schema: { params: listParams, body: lawControlListInputSchema, response: { 200: lawControlListSchema } }, config: configure }, async (request) => {
    const { session, authorization } = lawContext(request);
    const saved = await service.save(session, authorization.role, request.body, request.params.listId);
    await openReviews(session.tenant);
    return saved;
  });
  for (const [action, archived] of [['archive', true], ['restore', false]] as const) {
    app.post<{ Params: ListParams }>(`/control-lists/:listId/${action}`, { schema: { params: listParams, response: { 200: lawControlListSchema } }, config: configure }, async (request) => {
      const { session, authorization } = lawContext(request);
      return service.setArchived(session, authorization.role, request.params.listId, archived);
    });
  }
  app.get<{ Params: ListParams; Querystring: ControlListFilter }>('/control-lists/:listId/records', { schema: { params: listParams, querystring: pageQuery, response: { 200: lawControlListRecordsSchema } }, config: read }, async (request) => {
    const { session, authorization } = lawContext(request);
    return service.records(session, authorization.role, request.params.listId, request.query);
  });
  app.get<{ Params: ListParams; Querystring: ControlListFilter }>('/control-lists/:listId/detainees', { schema: { params: listParams, querystring: pageQuery, response: { 200: lawControlListDetaineesSchema } }, config: read }, async (request) => {
    const { session, authorization } = lawContext(request);
    return service.detainees(session, authorization.role, request.params.listId, request.query);
  });
  app.post<{ Params: ListParams; Body: LawControlListRecordInput }>('/control-lists/:listId/records', { schema: { params: listParams, body: lawControlListRecordInputSchema, response: { 201: lawControlListRecordSchema } }, config: write }, async (request, reply) => {
    const { session, authorization } = lawContext(request);
    const included = await service.include(session, authorization.role, request.params.listId, request.body);
    await openReviews(session.tenant);
    return reply.code(201).send(included);
  });
  app.patch<{ Params: RecordParams; Body: LawControlListRecordUpdate }>('/control-lists/:listId/records/:recordId', { schema: { params: recordParams, body: lawControlListRecordUpdateSchema, response: { 200: lawControlListRecordSchema } }, config: write }, async (request) => {
    const { session, authorization } = lawContext(request);
    return service.update(session, authorization.role, request.params.listId, request.params.recordId, request.body);
  });
  app.post<{ Params: RecordParams; Body: LawControlListRecordClose }>('/control-lists/:listId/records/:recordId/close', { schema: { params: recordParams, body: lawControlListRecordCloseSchema, response: { 200: lawControlListRecordSchema } }, config: write }, async (request) => {
    const { session, authorization } = lawContext(request);
    return service.close(session, authorization.role, request.params.listId, request.params.recordId, request.body);
  });
  app.post<{ Params: RecordParams; Body: { decidedOn: string } }>('/control-lists/:listId/records/:recordId/renew', { schema: { params: recordParams, body: lawControlListRecordRenewSchema, response: { 200: lawControlListRecordSchema } }, config: write }, async (request) => {
    const { session, authorization } = lawContext(request);
    return service.renew(session, authorization.role, request.params.listId, request.params.recordId, request.body);
  });
  app.get<{ Params: RecordParams }>('/control-lists/:listId/records/:recordId/history', { schema: { params: recordParams, response: { 200: lawControlListHistorySchema } }, config: read }, async (request) => {
    const { session, authorization } = lawContext(request);
    return service.history(session, authorization.role, request.params.listId, request.params.recordId);
  });
}
