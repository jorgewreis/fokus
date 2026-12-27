import { createHash, randomUUID } from 'node:crypto';
import type { LawSession } from '@fokus/auth';
import { LAW_CONTROL_REPORT_COLUMN_LABELS, lawControlReportApprovalSchema, lawControlReportInputSchema, lawControlReportReturnSchema, lawControlReportSchema, lawControlReportSendSchema, lawControlReportsSchema,
  type LawControlListField, type LawControlListValues, type LawControlReport, type LawControlReportColumn, type LawControlReportConfig } from '@fokus/contracts';
import type { FastifyInstance } from 'fastify';
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { recordAudit } from './audit-log.js';
import { hasLawPermission, readsEveryGrade, type AuthorizationService, type LawRole } from './authorization.js';
import { ControlListArchivedError, ControlListNotFoundError, isDay, json, shown } from './control-lists.js';
import { readControlReportMailer } from './control-report-delivery.js';
import { partiesOf, partyNames, partyText, type Party, type RecordParties } from './control-report-parties.js';
import { ControlReportLayoutError, renderControlReport, reportFileName } from './control-report-pdf.js';
import { retryingDeadlock } from './deadlock-retry.js';
import { emit, type NoticeRecipient } from './domain-events.js';
import { registerDomainErrors, type DomainErrorMapping } from './http-errors.js';
import { readLetterhead, type Letterhead } from './pdf-letterhead.js';
import { lawContext } from './permission-gate.js';
import { formatCnjNumber } from './processes.js';
import { backgroundSession } from './system-notices.js';
import { calendarDayOf, systemActor } from './unit-calendar.js';
import { addCivilDays, civilDaysBetween, unitTimeZones } from './unit-time-zone.js';

/**
 * Relação em PDF das listas de controle e conferência da chefia (Jorge, 27/12/2026). Cada versão guarda o arquivo como foi conferido. Se um
 * registro muda antes da aprovação, a versão perde a validade; depois dela, a correção é outra versão, que retifica a aprovada.
 *
 * Com endereço na lista e e-mail ligado no servidor, a aprovação põe o arquivo na fila de envio (control-report-delivery.ts). Quem aprova informa
 * se a tela disse que haveria envio; se não coincidir com a situação real, a aprovação é recusada. O que foi aprovado sem essa indicação não sai.
 *
 * A relação reúne processos de qualquer grau de sigilo, então só magistrada e chefia, que leem todos, a preparam, abrem e conferem.
 */
export class ControlReportForbiddenError extends Error {}
export class ControlReportNotConfiguredError extends Error {}
export class ControlReportPeriodError extends Error {}
export class ControlReportTooLargeError extends Error {}
/** A última versão aprovada do período já diz o mesmo. */
export class ControlReportUnchangedError extends Error {}
export class ControlReportNotFoundError extends Error {}
/** Devolvida, substituída ou aprovada por outra pessoa. */
export class ControlReportDecidedError extends Error {}
/** Os registros, ou a configuração da relação, mudaram depois do preparo. */
export class ControlReportOutdatedError extends Error {}
/** A relação mostra CPF ou CNPJ inteiro, e o perfil não pode vê-lo (REI-842). */
export class ControlReportDocumentsError extends Error {}
/** A tela de quem aprova dizia uma coisa sobre o envio, e a situação é outra. */
export class ControlReportSendingChangedError extends Error {}
/** Sem endereço, sem e-mail ligado, já enviada, em envio ou fora da guarda. */
export class ControlReportNotSendableError extends Error {}

export const REPORT_SUBJECT = 'system/control-reports';
export const REPORT_SYSTEM_NAME = 'Relações das listas de controle (sistema)';
const MAX_RECORDS = 2000;
const MAX_DAYS = 366;
const LISTED = 60;
const REMIND_EVERY_DAYS = 7;

type Queryable = Pool | PoolConnection;
type Column = { key: string; label: string };
type ListRow = RowDataPacket & { name: string; report: unknown; fields: unknown; archived: number };
export type SourceRow = RowDataPacket & { processId: string; personId: string; parties?: RecordParties; cnjDigits: string; person: string; entered: string; reason: string; fieldValues: unknown; closedOn: string | null; closeReason: string | null; level: number };
type ReportRow = RowDataPacket & { id: string; from: string; to: string; version: number; rectifies: number | null; status: LawControlReport['status']; listName: string; recipient: string; columns: unknown;
  records: number; restricted: number; contentHash: string; pdfHash: string; hasPdf: number; preparedBy: string | null; preparedAt: Date; decidedBy: string | null; decidedAt: Date | null; returnReason: string | null; newest: number;
  email: string | null; coreHash: string | null; delivery: NonNullable<LawControlReport['delivery']>['status'] | null; deliveryCode: string | null; sentAt: Date | null; expiredAt: Date | null };
type List = { name: string; report: LawControlReportConfig | null; fields: LawControlListField[]; archived: boolean; letterhead: Letterhead };

const hash = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');
const monthEnd = (day: string) => { const [year, month] = day.split('-').map(Number); return new Date(Date.UTC(year!, month!, 0)).toISOString().slice(0, 10); };
export const isMonthly = (from: string, to: string): boolean => from.endsWith('-01') && monthEnd(from) === to;
/** Primeiro e último dia do mês anterior ao de `today`. */
export const previousMonth = (today: string): { from: string; to: string } => {
  const to = addCivilDays(`${today.slice(0, 7)}-01`, -1);
  return { from: `${to.slice(0, 7)}-01`, to };
};

const columnsOf = (list: List): Column[] => list.report!.columns.map((key) => ({ key, label: LAW_CONTROL_REPORT_COLUMN_LABELS[key as LawControlReportColumn] ?? list.fields.find((field) => field.id === key)?.label ?? key }));
const inPeriod = (rows: readonly SourceRow[], from: string, to: string) => rows.filter((row) => row.entered >= from && row.entered <= to);
/** O texto de cada célula. O encerramento só conta até o fim do período: a revogação posterior não altera a relação já aprovada. */
export function cellsOf(rows: readonly SourceRow[], columns: readonly Column[], to: string, party: (people: readonly Party[], role: string) => string = partyText): string[][] {
  return rows.map((row) => {
    const values = json<LawControlListValues>(row.fieldValues);
    const fixed: Record<LawControlReportColumn, string> = {
      cnj: formatCnjNumber(row.cnjDigits), person: row.person, accused: party(row.parties?.accused ?? [], 'Réu'), victim: party(row.parties?.victim ?? [], 'Vítima'), entered: shown(row.entered)!, reason: row.reason,
      closing: row.closedOn && row.closedOn <= to ? `${shown(row.closedOn)}: ${row.closeReason}` : '',
    };
    return columns.map(({ key }) => fixed[key as LawControlReportColumn] ?? shown(values[key]) ?? '');
  });
}
const PARTY_COLUMNS = ['accused', 'victim'];
const showsParties = (columns: readonly Column[]) => columns.some((column) => PARTY_COLUMNS.includes(column.key));
/** Registros de processo, ou com réu ou vítima mostrados, em grau 2 a 5: pedem o aviso a quem confere. */
const restrictedIn = (rows: readonly SourceRow[], columns: readonly Column[]) => rows.filter((row) => Number(row.level) >= 2
  || PARTY_COLUMNS.some((key) => columns.some((column) => column.key === key) && row.parties?.[key as keyof RecordParties].some((person) => person.level >= 2))).length;
/** Com o cabeçalho, na pendente: o PDF conferido não pode sair com endereço ou telefone antigo da unidade. */
const contentHash = (columns: readonly Column[], cells: readonly string[][], letterhead?: readonly string[]) => hash(JSON.stringify([columns, cells, ...(letterhead ? [letterhead] : [])]));
/** O conteúdo sem CPF, telefone e endereço: a relação aprovada não pede retificação porque alguém mudou de telefone, mas pede se a pessoa for outra, ainda que de mesmo nome. */
const coreHash = (rows: readonly SourceRow[], columns: readonly Column[], to: string) => contentHash(columns, cellsOf(rows, columns, to, partyNames));

const reportColumns = `rp.report_id AS id, DATE_FORMAT(rp.period_from, '%Y-%m-%d') AS \`from\`, DATE_FORMAT(rp.period_to, '%Y-%m-%d') AS \`to\`, rp.version, rp.rectifies_version AS rectifies, rp.status, rp.list_name AS listName,
  rp.recipient, rp.columns_snapshot AS \`columns\`, rp.record_count AS records, rp.restricted_count AS restricted, rp.content_hash AS contentHash, rp.pdf_hash AS pdfHash, rp.pdf IS NOT NULL AS hasPdf,
  prepared.display_name AS preparedBy, rp.prepared_at AS preparedAt, decided.display_name AS decidedBy, rp.decided_at AS decidedAt, rp.return_reason AS returnReason, rp.recipient_email AS email, rp.core_hash AS coreHash,
  rp.delivery_status AS delivery, rp.delivery_code AS deliveryCode, rp.sent_at AS sentAt, rp.pdf_expired_at AS expiredAt,
  rp.version = (SELECT MAX(n.version) FROM law_control_list_reports AS n WHERE n.organization_id = rp.organization_id AND n.unit_id = rp.unit_id AND n.list_id = rp.list_id AND n.period_from = rp.period_from AND n.period_to = rp.period_to) AS newest`;
const reportSource = `FROM law_control_list_reports AS rp
  LEFT JOIN law_user_unit_assignments AS prepared ON prepared.organization_id = rp.organization_id AND prepared.unit_id = rp.unit_id AND prepared.issuer = rp.prepared_by_issuer AND prepared.subject = rp.prepared_by_subject
  LEFT JOIN law_user_unit_assignments AS decided ON decided.organization_id = rp.organization_id AND decided.unit_id = rp.unit_id AND decided.issuer = rp.decided_by_issuer AND decided.subject = rp.decided_by_subject`;

export class ControlReportService {
  /** `secret`: abre o CPF gravado. `sender`: endereço de envio; nulo com o e-mail desligado. */
  constructor(private readonly pool: Pool, private readonly now: () => Date = () => new Date(), private readonly options: { secret?: string; sender?: string | null } = {}) {}

  async list(session: LawSession, role: LawRole, listId: string): Promise<{ today: string; sender: string | null; headerMissing: string[]; reports: LawControlReport[] }> {
    this.allow(role);
    const list = await this.read(this.pool, session, listId);
    const [rows] = await this.pool.execute<ReportRow[]>(`SELECT ${reportColumns} ${reportSource} WHERE rp.organization_id = ? AND rp.unit_id = ? AND rp.list_id = ?
      ORDER BY rp.period_to DESC, rp.period_from DESC, rp.version DESC LIMIT ${LISTED}`, [...this.scope(session), listId]);
    return { today: calendarDayOf(this.now(), await unitTimeZones(this.pool).zoneOf(session.tenant)), sender: this.options.sender ?? null, headerMissing: list.letterhead.missing, reports: await this.views(session, listId, list, rows) };
  }

  /** Prepara a relação do período. A pendente que não mudou é devolvida como está; a que mudou é substituída; a aprovada é retificada. */
  async prepare(session: LawSession, role: LawRole, listId: string, period: { from: string; to: string }): Promise<LawControlReport> {
    this.allow(role);
    const { from, to } = period;
    const zone = await unitTimeZones(this.pool).zoneOf(session.tenant);
    if (!isDay(from) || !isDay(to) || from > to || to > calendarDayOf(this.now(), zone) || civilDaysBetween(from, to) >= MAX_DAYS) throw new ControlReportPeriodError();
    const reportId = await this.transaction(async (connection) => {
      const list = await this.read(connection, session, listId, true);
      if (list.archived) throw new ControlListArchivedError();
      if (!list.report) throw new ControlReportNotConfiguredError();
      const columns = columnsOf(list);
      const rows = await this.source(connection, session, listId, from, to, columns, true, MAX_RECORDS);
      const email = list.report.email ?? null;
      const cells = cellsOf(rows, columns, to);
      const content = contentHash(columns, cells, list.letterhead.lines);
      const restricted = restrictedIn(rows, columns);
      const [versions] = await connection.execute<Array<RowDataPacket & { id: string; version: number; status: LawControlReport['status']; contentHash: string; coreHash: string | null; recipient: string; email: string | null; listName: string; restricted: number }>>(`SELECT report_id AS id, version, status,
          restricted_count AS restricted, content_hash AS contentHash, core_hash AS coreHash, recipient, recipient_email AS email, list_name AS listName FROM law_control_list_reports
        WHERE organization_id = ? AND unit_id = ? AND list_id = ? AND period_from = ? AND period_to = ? ORDER BY version DESC FOR UPDATE`, [...this.scope(session), listId, from, to]);
      const last = versions[0];
      // O resumo com a identidade entra na conta: um homônimo sem nenhum dado diferente ainda é outra pessoa.
      const core = coreHash(rows, columns, to);
      const same = (other: { contentHash: string; coreHash: string | null; recipient: string; email: string | null; listName: string }) => other.contentHash === content && (other.coreHash === null || other.coreHash === core) && other.email === email && other.recipient === list.report!.recipient && other.listName === list.name;
      if (last?.status === 'pending' && same(last) && last.restricted === restricted) return last.id;
      const approved = versions.find((item) => item.status === 'approved');
      if (approved && approved === last && same(approved)) throw new ControlReportUnchangedError();
      if (last?.status === 'pending') await connection.execute(`UPDATE law_control_list_reports SET status = 'replaced', pdf = NULL WHERE organization_id = ? AND unit_id = ? AND report_id = ?`, [...this.scope(session), last.id]);
      const [[unit]] = await connection.execute<Array<RowDataPacket & { name: string }>>('SELECT display_name AS name FROM law_units WHERE organization_id = ? AND unit_id = ?', this.scope(session));
      const preparedAt = this.now();
      const version = (last?.version ?? 0) + 1;
      const pdf = await renderControlReport({ unitName: unit!.name, letterhead: list.letterhead.lines, listName: list.name, recipient: list.report.recipient, from, to, monthly: isMonthly(from, to), version, rectifies: approved?.version ?? null,
        preparedAt, timeZone: zone, columns, rows: cells });
      const id = randomUUID();
      await connection.execute(`INSERT INTO law_control_list_reports (organization_id, unit_id, report_id, list_id, period_from, period_to, version, rectifies_version, list_name, recipient, columns_snapshot, record_count, restricted_count,
          content_hash, core_hash, recipient_email, pdf, pdf_hash, prepared_by_issuer, prepared_by_subject, prepared_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [...this.scope(session), id, listId, from, to, version, approved?.version ?? null, list.name, list.report.recipient, JSON.stringify(columns), rows.length, restricted,
        content, core, email, pdf, hash(pdf), session.issuer, session.subject, preparedAt]);
      await recordAudit(connection, session, { action: 'work.control_report.prepared', resourceType: 'control_report', resourceId: id, data: { listId, from, to, version, records: rows.length } });
      return id;
    });
    return this.one(session, listId, reportId);
  }

  /** O PDF com réu ou vítima traz o documento inteiro: abrir, aprovar e enviar pedem a mesma permissão que o revela na ficha da pessoa. */
  async assertDocuments(session: LawSession, listId: string, reportId: string, allowed: boolean): Promise<void> {
    if (allowed) return;
    const [rows] = await this.pool.execute<Array<RowDataPacket & { columns: unknown }>>('SELECT columns_snapshot AS `columns` FROM law_control_list_reports WHERE organization_id = ? AND unit_id = ? AND list_id = ? AND report_id = ?', [...this.scope(session), listId, reportId]);
    if (rows[0] && showsParties(json<Column[]>(rows[0].columns))) throw new ControlReportDocumentsError();
  }

  /** O arquivo da versão, com a abertura registrada na auditoria. */
  async file(session: LawSession, role: LawRole, listId: string, reportId: string): Promise<{ pdf: Buffer; name: string }> {
    this.allow(role);
    const [rows] = await this.pool.execute<Array<RowDataPacket & { pdf: Buffer | null; from: string; to: string; version: number; rectifies: number | null }>>(`SELECT pdf, DATE_FORMAT(period_from, '%Y-%m-%d') AS \`from\`,
        DATE_FORMAT(period_to, '%Y-%m-%d') AS \`to\`, version, rectifies_version AS rectifies FROM law_control_list_reports
      WHERE organization_id = ? AND unit_id = ? AND list_id = ? AND report_id = ?`, [...this.scope(session), listId, reportId]);
    const row = rows[0];
    if (!row?.pdf) throw new ControlReportNotFoundError();
    await recordAudit(this.pool, session, { action: 'work.control_report.opened', resourceType: 'control_report', resourceId: reportId, data: { listId, version: row.version } });
    return { pdf: row.pdf, name: reportFileName(row) };
  }

  /** Aprova exatamente o arquivo conferido: quem aprova informa o resumo dele e se a tela disse que haveria envio. Repetir a mesma aprovação não faz nada. */
  async approve(session: LawSession, role: LawRole, listId: string, reportId: string, pdfHash: string, send = false): Promise<LawControlReport> {
    this.allow(role);
    await this.transaction(async (connection) => {
      const list = await this.read(connection, session, listId, true);
      const report = await this.locked(connection, session, listId, reportId);
      if (report.status === 'approved' && report.pdfHash === pdfHash) return;
      if (report.status !== 'pending' || report.pdfHash !== pdfHash) throw new ControlReportDecidedError();
      if (list.archived) throw new ControlListArchivedError();
      if (this.outdated(report, list, await this.source(connection, session, listId, report.from, report.to, json<Column[]>(report.columns)))) throw new ControlReportOutdatedError();
      if (send !== Boolean(this.options.sender && report.email)) throw new ControlReportSendingChangedError();
      await this.decide(connection, session, reportId, 'approved', null);
      if (send) await this.enqueue(connection, session, reportId);
      await recordAudit(connection, session, { action: 'work.control_report.approved', resourceType: 'control_report', resourceId: reportId, data: { listId, version: report.version, records: report.records, pdfHash, send } });
    });
    return this.one(session, listId, reportId);
  }

  /** Manda enviar a versão aprovada que não saiu, ou cuja saída não se confirmou. Decisão de quem confere: o sistema nunca repete sozinho o que pode ter saído. */
  async send(session: LawSession, role: LawRole, listId: string, reportId: string, pdfHash: string): Promise<LawControlReport> {
    this.allow(role);
    await this.transaction(async (connection) => {
      await this.read(connection, session, listId, true);
      const report = await this.locked(connection, session, listId, reportId);
      if (report.status !== 'approved' || report.pdfHash !== pdfHash || Number(report.newest) !== 1) throw new ControlReportDecidedError();
      if (!this.options.sender || !report.email || Number(report.hasPdf) !== 1 || !(report.delivery === null || report.delivery === 'failed' || report.delivery === 'unknown')) throw new ControlReportNotSendableError();
      await this.enqueue(connection, session, reportId);
      await recordAudit(connection, session, { action: 'work.control_report.send_requested', resourceType: 'control_report', resourceId: reportId, data: { listId, version: report.version, previous: report.delivery } });
    });
    return this.one(session, listId, reportId);
  }

  private async enqueue(connection: PoolConnection, session: LawSession, reportId: string): Promise<void> {
    await connection.execute(`UPDATE law_control_list_reports SET delivery_status = 'queued', delivery_attempts = 0, delivery_at = ?, delivery_code = NULL WHERE organization_id = ? AND unit_id = ? AND report_id = ?`,
      [this.now(), ...this.scope(session), reportId]);
  }

  /** Devolve com o motivo. O arquivo sai: o que vale é a versão nova. */
  async returnBack(session: LawSession, role: LawRole, listId: string, reportId: string, reason: string): Promise<LawControlReport> {
    this.allow(role);
    await this.transaction(async (connection) => {
      await this.read(connection, session, listId, true);
      const report = await this.locked(connection, session, listId, reportId);
      if (report.status !== 'pending') throw new ControlReportDecidedError();
      await this.decide(connection, session, reportId, 'returned', reason.trim());
      await recordAudit(connection, session, { action: 'work.control_report.returned', resourceType: 'control_report', resourceId: reportId, data: { listId, version: report.version } });
    });
    return this.one(session, listId, reportId);
  }

  /** Mudou algo que a versão mostra? Na pendente contam também a configuração atual e o sigilo dos processos, que decide o aviso a quem confere; na aprovada, só os dados das colunas com que ela saiu. */
  private outdated(report: ReportRow, list: List, rows: readonly SourceRow[]): boolean {
    const columns = json<Column[]>(report.columns);
    if (report.coreHash && coreHash(rows, columns, report.to) !== report.coreHash) return true;
    if (report.status === 'approved' && report.coreHash) return false;
    // Aprovada antes de existir o resumo sem os dados pessoais: vale a conta daquela época.
    if (contentHash(columns, cellsOf(rows, columns, report.to), report.status === 'pending' ? list.letterhead.lines : undefined) !== report.contentHash) return true;
    return report.status === 'pending' && (report.restricted !== restrictedIn(rows, columns) || !list.report || list.report.recipient !== report.recipient || (list.report.email ?? null) !== report.email || list.name !== report.listName || JSON.stringify(columnsOf(list)) !== JSON.stringify(columns));
  }

  private async views(session: LawSession, listId: string, list: List, reports: readonly ReportRow[]): Promise<LawControlReport[]> {
    const current = reports.filter((report) => Number(report.newest) === 1 && (report.status === 'pending' || report.status === 'approved'));
    const source = current.length ? await this.source(this.pool, session, listId, current.map((item) => item.from).sort()[0]!, current.map((item) => item.to).sort().at(-1)!, current.flatMap((item) => json<Column[]>(item.columns)), false) : [];
    return reports.map((report) => ({
      id: report.id, from: report.from, to: report.to, monthly: isMonthly(report.from, report.to), version: report.version, rectifies: report.rectifies, status: report.status, latest: Number(report.newest) === 1,
      outdated: current.includes(report) && this.outdated(report, list, inPeriod(source, report.from, report.to)), recipient: report.recipient, columns: json<Column[]>(report.columns).map((column) => column.label),
      records: report.records, restricted: report.restricted, pdfHash: Number(report.hasPdf) === 1 ? report.pdfHash : null, preparedBy: report.preparedBy ?? 'Pessoa sem lotação na unidade', preparedAt: new Date(report.preparedAt).toISOString(),
      decidedBy: report.decidedAt ? report.decidedBy ?? 'Pessoa sem lotação na unidade' : null, decidedAt: report.decidedAt ? new Date(report.decidedAt).toISOString() : null, returnReason: report.returnReason, documents: showsParties(json<Column[]>(report.columns)), email: report.email, expiredAt: report.expiredAt ? new Date(report.expiredAt).toISOString() : null,
      delivery: report.delivery ? { status: report.delivery, sentAt: report.sentAt ? new Date(report.sentAt).toISOString() : null, code: report.deliveryCode } : null,
    }));
  }

  private async one(session: LawSession, listId: string, reportId: string): Promise<LawControlReport> {
    const [rows] = await this.pool.execute<ReportRow[]>(`SELECT ${reportColumns} ${reportSource} WHERE rp.organization_id = ? AND rp.unit_id = ? AND rp.list_id = ? AND rp.report_id = ?`, [...this.scope(session), listId, reportId]);
    if (!rows[0]) throw new ControlReportNotFoundError();
    return (await this.views(session, listId, await this.read(this.pool, session, listId), rows))[0]!;
  }

  private async locked(connection: PoolConnection, session: LawSession, listId: string, reportId: string): Promise<ReportRow> {
    const [rows] = await connection.execute<ReportRow[]>(`SELECT ${reportColumns} ${reportSource} WHERE rp.organization_id = ? AND rp.unit_id = ? AND rp.list_id = ? AND rp.report_id = ? FOR UPDATE OF rp`, [...this.scope(session), listId, reportId]);
    if (!rows[0]) throw new ControlReportNotFoundError();
    return rows[0];
  }

  private async decide(connection: PoolConnection, session: LawSession, reportId: string, status: 'approved' | 'returned', reason: string | null): Promise<void> {
    await connection.execute(`UPDATE law_control_list_reports SET status = ?, decided_by_issuer = ?, decided_by_subject = ?, decided_at = CURRENT_TIMESTAMP(3), return_reason = ?${status === 'returned' ? ', pdf = NULL' : ''}
      WHERE organization_id = ? AND unit_id = ? AND report_id = ?`, [status, session.issuer, session.subject, reason, ...this.scope(session), reportId]);
  }

  /**
   * Registros que entraram no período, pela data-base original. Na transação da decisão a leitura é a atual, com trava compartilhada também em processo e pessoa: uma
   * alteração em curso termina antes, e a seguinte espera.
   */
  private async source(db: Queryable, session: LawSession, listId: string, from: string, to: string, columns: readonly Column[], lock = true, limit = Infinity): Promise<SourceRow[]> {
    const [rows] = await db.execute<SourceRow[]>(`SELECT r.process_id AS processId, r.person_id AS personId, p.cnj_digits AS cnjDigits, pe.full_name AS person, DATE_FORMAT(COALESCE(r.entered_base_on, r.base_on), '%Y-%m-%d') AS entered, r.entry_reason AS reason,
        r.field_values AS fieldValues, DATE_FORMAT(r.closed_on, '%Y-%m-%d') AS closedOn, r.close_reason AS closeReason, p.confidentiality_level AS level
      FROM law_control_list_records AS r
      JOIN law_processes AS p ON p.organization_id = r.organization_id AND p.unit_id = r.unit_id AND p.process_id = r.process_id
      JOIN law_people AS pe ON pe.organization_id = r.organization_id AND pe.unit_id = r.unit_id AND pe.person_id = r.person_id
      WHERE r.organization_id = ? AND r.unit_id = ? AND r.list_id = ? AND COALESCE(r.entered_base_on, r.base_on) BETWEEN ? AND ?
      ORDER BY COALESCE(r.entered_base_on, r.base_on), p.cnj_digits, pe.full_name, r.record_id${lock ? ' FOR SHARE' : ''}`, [...this.scope(session), listId, from, to]);
    if (rows.length > limit) throw new ControlReportTooLargeError();
    if (showsParties(columns) && rows.length) {
      if (!this.options.secret) throw new Error('Control report parties require the document secret.');
      const parties = await partiesOf(db, this.scope(session), rows, this.options.secret, lock);
      rows.forEach((row, index) => { row.parties = parties[index]!; });
    }
    return rows;
  }

  private async read(db: Queryable, session: LawSession, listId: string, lock = false): Promise<List> {
    const [rows] = await db.execute<ListRow[]>(`SELECT name, report_config AS report, columns_config AS fields, archived_at IS NOT NULL AS archived FROM law_control_lists
      WHERE organization_id = ? AND unit_id = ? AND list_id = ? AND source = 'manual'${lock ? ' FOR UPDATE' : ''}`, [...this.scope(session), listId]);
    if (!rows[0]) throw new ControlListNotFoundError();
    return { name: rows[0].name, report: json<LawControlReportConfig | null>(rows[0].report), fields: json<LawControlListField[]>(rows[0].fields), archived: Number(rows[0].archived) === 1, letterhead: await readLetterhead(db, session.tenant) };
  }

  private allow(role: LawRole): void { if (!readsEveryGrade(role)) throw new ControlReportForbiddenError(); }
  private scope(session: LawSession): [string, string] { return [session.tenant.organizationId, session.tenant.unitId]; }

  private transaction<T>(work: (connection: PoolConnection) => Promise<T>): Promise<T> {
    return retryingDeadlock(async () => {
      const connection = await this.pool.getConnection();
      try {
        await connection.beginTransaction();
        const result = await work(connection);
        await connection.commit();
        return result;
      } catch (error) { await connection.rollback(); throw error; } finally { connection.release(); }
    });
  }
}

/** Prepara a relação do mês anterior no dia que a lista definiu e lembra a chefia, a cada sete dias, do que ainda espera conferência. */
export class ControlReportRoutine {
  private readonly service: ControlReportService;
  constructor(private readonly pool: Pool, private readonly authorization: Pick<AuthorizationService, 'resolve'>, private readonly options: { secret?: string } = {}, private readonly now: () => Date = () => new Date()) {
    this.service = new ControlReportService(pool, now, options);
  }

  async run(): Promise<number> {
    const [lists] = await this.pool.execute<Array<RowDataPacket & { organizationId: string; unitId: string; listId: string; report: unknown; createdAt: Date }>>(`SELECT l.organization_id AS organizationId, l.unit_id AS unitId,
        l.list_id AS listId, l.report_config AS report, l.created_at AS createdAt
      FROM law_control_lists AS l JOIN law_units AS u ON u.organization_id = l.organization_id AND u.unit_id = l.unit_id AND u.status = 'active'
      WHERE l.archived_at IS NULL AND l.source = 'manual' AND l.report_config IS NOT NULL`);
    const failures: unknown[] = [];
    let prepared = 0;
    for (const list of lists) {
      try {
        const unit = { organizationId: list.organizationId, unitId: list.unitId };
        const zone = await unitTimeZones(this.pool).zoneOf(unit);
        const today = calendarDayOf(this.now(), zone);
        const { day } = json<LawControlReportConfig>(list.report);
        // A lista precisa ter existido no mês relatado: criá-la hoje não gera relação de antes dela.
        if (day !== null && Number(today.slice(8)) >= day && calendarDayOf(new Date(list.createdAt), zone) < `${today.slice(0, 7)}-01`) prepared += await this.prepareMonth(unit, list.listId, previousMonth(today));
        await this.remind(unit, list.listId);
      } catch (error) { failures.push(error); }
    }
    if (failures.length) throw new AggregateError(failures, `${failures.length} relações de lista de controle falharam`);
    return prepared;
  }

  private async prepareMonth(unit: { organizationId: string; unitId: string }, listId: string, period: { from: string; to: string }): Promise<number> {
    const [existing] = await this.pool.execute<RowDataPacket[]>('SELECT 1 FROM law_control_list_reports WHERE organization_id = ? AND unit_id = ? AND list_id = ? AND period_from = ? AND period_to = ? LIMIT 1',
      [unit.organizationId, unit.unitId, listId, period.from, period.to]);
    if (existing.length) return 0;
    const actor = await systemActor(this.pool, unit, REPORT_SUBJECT, REPORT_SYSTEM_NAME);
    await this.service.prepare({ issuer: actor.issuer, subject: actor.subject, tenant: unit } as LawSession, 'lead', listId, period);
    return 1;
  }

  private async remind(unit: { organizationId: string; unitId: string }, listId: string): Promise<void> {
    const [pending] = await this.pool.execute<Array<RowDataPacket & { id: string; preparedAt: Date }>>(`SELECT report_id AS id, prepared_at AS preparedAt FROM law_control_list_reports
      WHERE organization_id = ? AND unit_id = ? AND list_id = ? AND status = 'pending'`, [unit.organizationId, unit.unitId, listId]);
    if (!pending.length) return;
    const recipients = await this.approvers(unit);
    for (const report of pending) {
      const round = Math.floor((this.now().getTime() - new Date(report.preparedAt).getTime()) / (REMIND_EVERY_DAYS * 86_400_000));
      await emit(this.pool, { type: 'control_report', ...unit, recipients, title: 'Há uma relação de lista de controle à espera de conferência.', link: `/expedicoes/listas?lista=${listId}&visao=relacoes`,
        dedupeKey: `control-report:${report.id}:${round}` });
    }
  }

  /** Aviso a quem confere, sem dado da relação. */
  async notify(db: Queryable, unit: { organizationId: string; unitId: string }, listId: string, title: string, dedupeKey: string): Promise<void> {
    await emit(db, { type: 'control_report', organizationId: unit.organizationId, unitId: unit.unitId, recipients: await this.approvers(unit), title, link: `/expedicoes/listas?lista=${listId}&visao=relacoes`, dedupeKey });
  }

  /** Quem pode conferir agora, com perfis, substituições e ajustes já considerados. */
  private async approvers(unit: { organizationId: string; unitId: string }): Promise<NoticeRecipient[]> {
    const [members] = await this.pool.execute<Array<RowDataPacket & NoticeRecipient>>(`SELECT r.issuer, r.subject FROM law_user_unit_roles AS r
      JOIN law_user_unit_assignments AS a ON a.issuer = r.issuer AND a.subject = r.subject AND a.organization_id = r.organization_id AND a.unit_id = r.unit_id AND a.status = 'active'
      WHERE r.organization_id = ? AND r.unit_id = ? AND r.status = 'active'`, [unit.organizationId, unit.unitId]);
    const able: NoticeRecipient[] = [];
    for (const { issuer, subject } of members) {
      const snapshot = await this.authorization.resolve(backgroundSession({ issuer, subject, ...unit }));
      if (snapshot?.moduleEnabled && readsEveryGrade(snapshot.role) && hasLawPermission(snapshot, 'work.control_report.approve')) able.push({ issuer, subject });
    }
    return able;
  }
}

export const controlReportErrors: readonly DomainErrorMapping[] = [
  [ControlReportForbiddenError, 403, 'permission_denied'],
  [ControlReportDocumentsError, 403, 'document_reveal_required'],
  [ControlReportNotConfiguredError, 409, 'control_report_not_configured'],
  [ControlReportPeriodError, 422, 'invalid_report_period'],
  [ControlReportTooLargeError, 422, 'control_report_too_large'],
  [ControlReportLayoutError, 422, 'control_report_too_many_columns'],
  [ControlReportUnchangedError, 409, 'control_report_unchanged'],
  [ControlReportNotFoundError, 404, 'control_report_not_found'],
  [ControlReportDecidedError, 409, 'control_report_decided'],
  [ControlReportOutdatedError, 409, 'control_report_outdated'],
  [ControlReportSendingChangedError, 409, 'control_report_sending_changed'],
  [ControlReportNotSendableError, 409, 'control_report_not_sendable'],
];

const id = { type: 'string', minLength: 1, maxLength: 64 } as const;
const listParams = { type: 'object', additionalProperties: false, required: ['listId'], properties: { listId: id } } as const;
const reportParams = { type: 'object', additionalProperties: false, required: ['listId', 'reportId'], properties: { listId: id, reportId: id } } as const;
type ReportParams = { listId: string; reportId: string };

export function registerControlReportRoutes(app: FastifyInstance, pool: Pool, secret?: string, service = new ControlReportService(pool, undefined, { secret, sender: readControlReportMailer(process.env)?.sender ?? null })): void {
  registerDomainErrors(app, controlReportErrors);
  const conferring = { permission: ['work.control_report.approve', 'process.read', 'person.read'] } as const;
  app.get<{ Params: { listId: string } }>('/control-lists/:listId/reports', { schema: { params: listParams, response: { 200: lawControlReportsSchema } }, config: conferring }, async (request) => {
    const { session, authorization } = lawContext(request);
    return service.list(session, authorization.role, request.params.listId);
  });
  app.post<{ Params: { listId: string }; Body: { from: string; to: string } }>('/control-lists/:listId/reports', { schema: { params: listParams, body: lawControlReportInputSchema, response: { 201: lawControlReportSchema } }, config: conferring }, async (request, reply) => {
    const { session, authorization } = lawContext(request);
    return reply.code(201).send(await service.prepare(session, authorization.role, request.params.listId, request.body));
  });
  app.get<{ Params: ReportParams }>('/control-lists/:listId/reports/:reportId/file', { schema: { params: reportParams }, config: conferring }, async (request, reply) => {
    const { session, authorization } = lawContext(request);
    await service.assertDocuments(session, request.params.listId, request.params.reportId, hasLawPermission(authorization, 'person.document.reveal'));
    const { pdf, name } = await service.file(session, authorization.role, request.params.listId, request.params.reportId);
    return reply.header('Content-Type', 'application/pdf').header('Content-Disposition', `inline; filename="${name}"`).header('Cache-Control', 'no-store').send(pdf);
  });
  app.post<{ Params: ReportParams; Body: { pdfHash: string; send?: boolean } }>('/control-lists/:listId/reports/:reportId/approve', { schema: { params: reportParams, body: lawControlReportApprovalSchema, response: { 200: lawControlReportSchema } }, config: conferring }, async (request) => {
    const { session, authorization } = lawContext(request);
    await service.assertDocuments(session, request.params.listId, request.params.reportId, hasLawPermission(authorization, 'person.document.reveal'));
    return service.approve(session, authorization.role, request.params.listId, request.params.reportId, request.body.pdfHash, request.body.send);
  });
  app.post<{ Params: ReportParams; Body: { pdfHash: string } }>('/control-lists/:listId/reports/:reportId/send', { schema: { params: reportParams, body: lawControlReportSendSchema, response: { 200: lawControlReportSchema } }, config: conferring }, async (request) => {
    const { session, authorization } = lawContext(request);
    await service.assertDocuments(session, request.params.listId, request.params.reportId, hasLawPermission(authorization, 'person.document.reveal'));
    return service.send(session, authorization.role, request.params.listId, request.params.reportId, request.body.pdfHash);
  });
  app.post<{ Params: ReportParams; Body: { reason: string } }>('/control-lists/:listId/reports/:reportId/return', { schema: { params: reportParams, body: lawControlReportReturnSchema, response: { 200: lawControlReportSchema } }, config: conferring }, async (request) => {
    const { session, authorization } = lawContext(request);
    return service.returnBack(session, authorization.role, request.params.listId, request.params.reportId, request.body.reason);
  });
}
