import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { LawSession } from '@fokus/auth';
import {
  LAW_CONTROL_LIST_TEMPLATES, LAW_MATTER_ROLES, lawProcessImportInputSchema, lawProcessImportPreviewSchema, lawProcessLinksSchema, lawProcessOffers,
  lawProcessSeveranceInputSchema, lawProcessSeveranceViewSchema, lawRoleLabel, type LawCustodyType, type LawLegalPriorityCode, type LawLinkedCustody,  type LawProcess, type LawProcessImportInput,
  type LawProcessImportPerson, type LawProcessImportPreview, type LawProcessLinkItem, type LawProcessLinks, type LawProcessMatter, type LawProcessPersonRole, type LawProcessSeveranceInput,
  type LawProcessSeveranceView, type LawSeveranceReason,
} from '@fokus/contracts';
import type { Pool, PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { DEFAULT_ALERT_LIMITS } from './alert-limits.js';
import { recordAudit } from './audit-log.js';
import { hasLawPermission, processVisibilitySql, type LawRole } from './authorization.js';
import { CHARGE_COLUMNS, chargeView, loadCharges, type ChargeRecord } from './charge-records.js';
import { ControlListService } from './control-lists.js';
import { CUSTODY_PRIORITIES, CustodyAlreadyActiveError, defendantProcesses, lockPerson, reconcileCustodyPriorities } from './custodies.js';
import { retryingDeadlock } from './deadlock-retry.js';
import { registerDomainErrors, type DomainErrorMapping } from './http-errors.js';
import { unitCatalog } from './penal-overrides.js';
import { lawContext } from './permission-gate.js';
import { classChain, processMatter, roleLabelsOf } from './process-class.js';
import { knownCompetence, unitActiveCompetences } from './process-competence.js';
import { descendantsOf, familyOf, linkKindsFor, suggestsLink, type ImportKind, type ProcessLink } from './process-family.js';
import { ProcessDefendantUnderageError, ProcessRoleNotOfferedError } from './process-people.js';
import { formatCnjNumber, type ProcessService } from './processes.js';
import { recountProcessDeadlines, unitToday } from './unit-calendar.js';
import { acceptsNewCharge } from './unit-competences.js';

/**
 * Processos ligados (Jorge, 31/12/2026). O flagrante, o inquérito e a ação penal têm números diferentes, e o que a unidade já cadastrou num
 * serve ao seguinte. A regra é uma só: o que é retrato de cada fase é copiado (partes, crimes); o que é um fato em curso muda de processo com
 * tudo o que tem (a prisão, com as decisões e a contagem dos 90 dias, e os registros das listas), porque copiado contaria duas vezes. Tarefas,
 * expedições e documentos ficam onde nasceram.
 */
export class ProcessLinkSameError extends Error {}
/** O outro processo já vem depois deste. */
export class ProcessLinkCycleError extends Error {}
export class ProcessLinkNotFoundError extends Error {}
/** A origem é de fase posterior: trazer dela tiraria a prisão e arquivaria o processo errado. */
export class ProcessLinkOrderError extends Error {}
/** Um saiu do outro por desmembramento, e os dois seguem: quem falta levar vai por um novo desmembramento. */
export class ProcessLinkSeveredError extends Error {}
/** O número do desmembrado é de um processo de outra matéria. */
export class ProcessLinkMatterError extends Error {}
/** O réu já está no processo de destino com outro papel. */
export class ProcessLinkOtherRoleError extends Error {}
/** O que se pediu para trazer não está mais no outro processo. */
export class ProcessLinkChangedError extends Error {}
/** O número do desmembramento já está ligado a este processo. */
export class ProcessAlreadyLinkedError extends Error {}
/** O desmembramento precisa deixar ao menos um réu de cada lado. */
export class ProcessSeveranceSplitError extends Error {}
export class ProcessSuspensionDateError extends Error {}

type Queryable = Pick<Pool, 'execute'> | Pick<PoolConnection, 'execute'>;
type LinkRow = RowDataPacket & { id: string; source: string; target: string; kind: ProcessLink['kind']; reason: LawSeveranceReason | null; since: Date | string };
type PersonRow = RowDataPacket & { personId: string; fullName: string; role: LawProcessPersonRole; indicted: number; nature: 'natural' | 'legal'; age: number | null; provisionalId: string | null; indictedOn: string | null };
type Node = { processId: string; cnj: string; className: string | null; classCode: number | null; situation: string | null };

const ADULT_AGE = 18;
const ARCHIVED = 'Arquivado Definitivamente';
const SUSPENDED = 'Suspenso';
const ABSENT_LIST = LAW_CONTROL_LIST_TEMPLATES.find((template) => template.key === 'absent')!.name;
/** Advogado e Defensor defendem réus certos: só vão ao desmembrado se a unidade escolher. */
const DEFENDERS: readonly LawProcessPersonRole[] = ['defense_lawyer', 'public_defender'];
/** O que descreve o crime vale na fase seguinte. O que é marco do processo (denúncia, pronúncia, sentença) não vem: cada ação tem o seu. */
const CRIME_FIELDS: ReadonlySet<string> = new Set(['provisionCode', 'crime', 'device', 'manualMaxDays', 'factOn', 'termOn', 'termReason', 'attempted', 'increase', 'decrease', 'heinous', 'sexualViolenceAgainstWoman', 'imprescriptible']);
const CRIME_COLUMNS = CHARGE_COLUMNS.filter(([field]) => CRIME_FIELDS.has(field)).map(([, column]) => column).join(', ');
const marks = (items: readonly unknown[]) => items.map(() => '?').join(', ');
/**
 * Os crimes da origem que o destino já tem: mesmo réu, mesmo dispositivo e mesma data do fato, um a um. Sem data não há certeza, e o crime vem:
 * registro repetido a unidade vê e apaga, prescrição sem acompanhamento não aparece. Os que já vieram antes contam primeiro, para não esconder outro igual.
 */
function alreadyThere(source: readonly ChargeRecord[], target: readonly ChargeRecord[]): ReadonlySet<string> {
  const key = ({ personId, charge }: ChargeRecord) => [personId, charge.factOn, charge.provisionCode ?? `${charge.crime} ${charge.device}`.toLocaleLowerCase('pt-BR')].join('|');
  const free = new Map<string, number>();
  for (const record of target) if (record.charge.closeReason !== 'mistake' && record.charge.factOn) free.set(key(record), (free.get(key(record)) ?? 0) + 1);
  const found = new Set<string>();
  for (const came of [true, false]) {
    for (const record of source) {
      const left = free.get(key(record)) ?? 0;
      if (left === 0 || (came ? record.charge.closeReason !== 'other_process' : record.charge.closeReason !== null)) continue;
      free.set(key(record), left - 1); found.add(record.id);
    }
  }
  return found;
}
/** O grau da origem, quando é maior que o do processo que recebe. */
const secrecyToRaise = (source: LawProcess, target: LawProcess): number | null => (source.confidentialityLevel > target.confidentialityLevel ? source.confidentialityLevel : null);
const duplicated = (error: unknown) => (error as { code?: string }).code === 'ER_DUP_ENTRY';

export class ProcessLinkService {
  private readonly lists: ControlListService;
  constructor(private readonly pool: Pool, private readonly processes: ProcessService) { this.lists = new ControlListService(pool); }

  private scope(session: LawSession): [string, string] { return [session.tenant.organizationId, session.tenant.unitId]; }

  /** As ligações alcançáveis a partir do processo, em qualquer sentido. O limite de voltas protege de dado corrompido. */
  private async linksAround(db: Queryable, session: LawSession, processId: string): Promise<ProcessLink[]> {
    const links = new Map<string, ProcessLink>();
    let frontier = [processId];
    const known = new Set(frontier);
    for (let round = 0; round < 12 && frontier.length > 0; round += 1) {
      const [rows] = await db.execute<LinkRow[]>(`SELECT link_id AS id, source_process_id AS source, target_process_id AS target, kind, reason, created_at AS since FROM law_process_links
        WHERE organization_id = ? AND unit_id = ? AND (source_process_id IN (${marks(frontier)}) OR target_process_id IN (${marks(frontier)})) ORDER BY created_at, link_id LIMIT 200`,
      [...this.scope(session), ...frontier, ...frontier]);
      for (const row of rows) links.set(row.id, { id: row.id, source: row.source, target: row.target, kind: row.kind, reason: row.reason, since: new Date(row.since).toISOString() });
      frontier = [...new Set(rows.flatMap((row) => [row.source, row.target]))].filter((id) => !known.has(id));
      frontier.forEach((id) => known.add(id));
    }
    return [...links.values()];
  }

  private async readable(session: LawSession, role: LawRole, processIds: readonly string[]): Promise<Map<string, Node>> {
    if (processIds.length === 0) return new Map();
    const visibility = processVisibilitySql('p', session, role);
    const [rows] = await this.pool.execute<Array<RowDataPacket & { processId: string; digits: string; className: string | null; classCode: number | null; situation: string | null }>>(`SELECT p.process_id AS processId,
        p.cnj_digits AS digits, p.class_name AS className, p.class_code AS classCode, p.manual_situation AS situation
      FROM law_processes AS p WHERE p.organization_id = ? AND p.unit_id = ? AND p.process_id IN (${marks(processIds)}) AND ${visibility.sql}`, [...this.scope(session), ...processIds, ...visibility.values]);
    return new Map(rows.map((row) => [row.processId, { processId: row.processId, cnj: formatCnjNumber(row.digits), className: row.className, classCode: row.classCode === null ? null : Number(row.classCode), situation: row.situation }]));
  }

  async read(session: LawSession, role: LawRole, processId: string, seesPeople: boolean): Promise<LawProcessLinks> {
    const links = await this.linksAround(this.pool, session, processId);
    const nodes = await this.readable(session, role, [...new Set([processId, ...links.flatMap((link) => [link.source, link.target])])]);
    const family = familyOf(processId, links, new Set(nodes.keys()));
    const defendants = seesPeople ? await this.defendantsOf(session, family.map((member) => member.processId).filter((id) => nodes.has(id))) : new Map<string, Map<string, string>>();
    const here = defendants.get(processId) ?? new Map<string, string>();
    const items = family.map(({ processId: id, relation, link }): LawProcessLinkItem => {
      const node = nodes.get(id);
      const direct = link && (link.source === processId || link.target === processId) ? link : null;
      const own = [...defendants.get(id) ?? []];
      // Na origem interessa quem ficou nela; nos outros ramos, quem responde neles.
      const people = !node || ['current', 'support', 'supported'].includes(relation) ? [] : relation === 'origin' ? (direct ? own.filter(([personId]) => !here.has(personId)) : []) : own;
      return { linkId: direct?.id ?? null, relation, cnj: node?.cnj ?? null, className: node?.className ?? null, situation: node?.situation ?? null, people: people.map(([, name]) => name),
        reason: node ? link?.reason ?? null : null, since: node ? link?.since ?? null : null };
    });
    return { items, suggestions: seesPeople ? await this.suggestions(session, role, processId, new Set(family.map((member) => member.processId))) : [] };
  }

  private async defendantsOf(session: LawSession, processIds: readonly string[]): Promise<Map<string, Map<string, string>>> {
    const found = new Map<string, Map<string, string>>();
    if (processIds.length === 0) return found;
    const [rows] = await this.pool.execute<Array<RowDataPacket & { processId: string; personId: string; fullName: string }>>(`SELECT l.process_id AS processId, l.person_id AS personId, p.full_name AS fullName
      FROM law_process_people AS l JOIN law_people AS p ON p.organization_id = l.organization_id AND p.unit_id = l.unit_id AND p.person_id = l.person_id
      WHERE l.organization_id = ? AND l.unit_id = ? AND l.role_code = 'defendant' AND l.process_id IN (${marks(processIds)}) ORDER BY p.full_name, p.person_id`, [...this.scope(session), ...processIds]);
    for (const row of rows) found.set(row.processId, (found.get(row.processId) ?? new Map<string, string>()).set(row.personId, row.fullName));
    return found;
  }

  /** Processos de fase anterior, ou de apoio, com réu ou vítima em comum. É sugestão: a unidade escolhe. */
  private async suggestions(session: LawSession, role: LawRole, processId: string, known: ReadonlySet<string>): Promise<LawProcessLinks['suggestions']> {
    const visibility = processVisibilitySql('q', session, role);
    const [rows] = await this.pool.execute<Array<RowDataPacket & { processId: string; digits: string; className: string | null; classCode: number | null; common: number }>>(`SELECT q.process_id AS processId, q.cnj_digits AS digits,
        q.class_name AS className, q.class_code AS classCode, COUNT(DISTINCT b.person_id) AS common
      FROM law_process_people AS a
      JOIN law_process_people AS b ON b.organization_id = a.organization_id AND b.unit_id = a.unit_id AND b.person_id = a.person_id AND b.process_id <> a.process_id AND b.role_code IN ('defendant', 'victim')
      JOIN law_processes AS q ON q.organization_id = b.organization_id AND q.unit_id = b.unit_id AND q.process_id = b.process_id
      WHERE a.organization_id = ? AND a.unit_id = ? AND a.process_id = ? AND a.role_code IN ('defendant', 'victim') AND ${visibility.sql}
      GROUP BY q.process_id, q.cnj_digits, q.class_name, q.class_code, q.created_at ORDER BY common DESC, q.created_at DESC LIMIT 20`, [...this.scope(session), processId, ...visibility.values]);
    const candidates = rows.filter((row) => !known.has(row.processId));
    if (candidates.length === 0) return [];
    const target = await this.chainOf(session, processId);
    const found: LawProcessLinks['suggestions'][number][] = [];
    for (const row of candidates) {
      const chain = await classChain(this.pool, row.classCode === null ? null : Number(row.classCode));
      if (suggestsLink(chain, target)) found.push({ cnj: formatCnjNumber(row.digits), className: row.className, kind: linkKindsFor(chain, target)[0]!, common: Number(row.common) });
    }
    return found.slice(0, 5);
  }

  private async chainOf(session: LawSession, processId: string): Promise<number[]> {
    const [rows] = await this.pool.execute<Array<RowDataPacket & { classCode: number | null }>>('SELECT class_code AS classCode FROM law_processes WHERE organization_id = ? AND unit_id = ? AND process_id = ?', [...this.scope(session), processId]);
    return classChain(this.pool, rows[0]?.classCode === null || rows[0]?.classCode === undefined ? null : Number(rows[0].classCode));
  }

  private async peopleOf(db: Queryable, session: LawSession, processId: string, today: string): Promise<PersonRow[]> {
    const [rows] = await db.execute<PersonRow[]>(`SELECT l.person_id AS personId, p.full_name AS fullName, l.role_code AS role, l.indicted_on IS NOT NULL AS indicted, p.person_nature AS nature,
        TIMESTAMPDIFF(YEAR, p.birth_date, ?) AS age, l.provisional_id AS provisionalId, DATE_FORMAT(l.indicted_on, '%Y-%m-%d') AS indictedOn
      FROM law_process_people AS l JOIN law_people AS p ON p.organization_id = l.organization_id AND p.unit_id = l.unit_id AND p.person_id = l.person_id
      WHERE l.organization_id = ? AND l.unit_id = ? AND l.process_id = ? ORDER BY p.full_name, l.person_id`, [today, ...this.scope(session), processId]);
    return rows;
  }

  /** Prisões ativas e listas em que a pessoa está, por este processo. */
  private async inCourse(session: LawSession, processId: string): Promise<{ custodies: Map<string, LawLinkedCustody>; lists: Map<string, string[]> }> {
    const [custodies] = await this.pool.execute<Array<RowDataPacket & { personId: string; type: LawCustodyType; startedOn: string }>>(`SELECT person_id AS personId, custody_type AS type, DATE_FORMAT(started_on, '%Y-%m-%d') AS startedOn
      FROM law_person_custodies WHERE organization_id = ? AND unit_id = ? AND process_id = ? AND ended_on IS NULL`, [...this.scope(session), processId]);
    const [records] = await this.pool.execute<Array<RowDataPacket & { personId: string; name: string }>>(`SELECT r.person_id AS personId, l.name FROM law_control_list_records AS r
      JOIN law_control_lists AS l ON l.organization_id = r.organization_id AND l.unit_id = r.unit_id AND l.list_id = r.list_id
      WHERE r.organization_id = ? AND r.unit_id = ? AND r.process_id = ? AND r.closed_on IS NULL ORDER BY l.name`, [...this.scope(session), processId]);
    const lists = new Map<string, string[]>();
    for (const row of records) lists.set(row.personId, [...(lists.get(row.personId) ?? []), row.name]);
    return { custodies: new Map(custodies.map((row) => [row.personId, { type: row.type, startedOn: row.startedOn }])), lists };
  }

  private refusalOf(person: PersonRow, matter: LawProcessMatter): LawProcessImportPerson['refusal'] {
    if (!LAW_MATTER_ROLES[matter].includes(person.role)) return 'role';
    return matter === 'criminal' && person.role === 'defendant' && person.nature === 'natural' && person.age !== null && Number(person.age) < ADULT_AGE ? 'underage' : null;
  }

  /** As de prisão ficam de fora: vêm com a própria prisão, e não por cópia. */
  private newPriorities(source: LawProcess, target: LawProcess, active: Awaited<ReturnType<typeof unitActiveCompetences>>): LawLegalPriorityCode[] {
    const has = new Set(target.legalPriorities.map((priority) => priority.code));
    return source.legalPriorities.map((priority) => priority.code)
      .filter((code) => !has.has(code) && !(CUSTODY_PRIORITIES as readonly string[]).includes(code) && lawProcessOffers('legalPriorities', code, knownCompetence(target.competence), active));
  }

  async preview(session: LawSession, target: LawProcess, source: LawProcess, chosen?: ImportKind): Promise<LawProcessImportPreview> {
    const kinds = await this.kindsOf(this.pool, session, target, source);
    const kind = this.kindOf(kinds, chosen);
    const today = await unitToday(this.pool, session.tenant);
    const [people, already, matter, labels, inCourse, active, nodes] = await Promise.all([
      this.peopleOf(this.pool, session, source.id, today), this.peopleOf(this.pool, session, target.id, today), processMatter(this.pool, session.tenant, target.id),
      roleLabelsOf(this.pool, session.tenant, [source.id, target.id]), this.inCourse(session, source.id), unitActiveCompetences(this.pool, session.tenant),
      this.pool.execute<Array<RowDataPacket & { situation: string | null }>>('SELECT manual_situation AS situation FROM law_processes WHERE organization_id = ? AND unit_id = ? AND process_id = ?', [...this.scope(session), source.id]),
    ]);
    const here = new Map(already.map((person) => [person.personId, person]));
    const takesCharges = kind === 'succession' && matter === 'criminal' && lawProcessOffers('features', 'processos.prescricao', knownCompetence(target.competence), active);
    const own = takesCharges ? (await loadCharges(this.pool, session.tenant, target.id)).charges : [];
    const [{ charges, suspensions }, { find }] = takesCharges ? await Promise.all([loadCharges(this.pool, session.tenant, source.id), unitCatalog(this.pool, session.tenant)]) : [{ charges: [], suspensions: [] }, { find: undefined }];
    const there = alreadyThere(charges, own);
    return {
      cnj: source.cnj, className: source.className ?? null, situation: nodes[0][0]?.situation ?? null, kind, kinds: [...kinds],
      people: people.map((person): LawProcessImportPerson => {
        const linked = here.get(person.personId);
        const roleHere = linked?.role ?? person.role;
        const moves = kind === 'succession' && roleHere === 'defendant';
        return {
          personId: person.personId, fullName: person.fullName, from: lawRoleLabel(labels.get(source.id)!, person.role, Boolean(Number(person.indicted))),
          to: lawRoleLabel(labels.get(target.id)!, roleHere, Boolean(Number(linked?.indicted ?? 0))), linked: Boolean(linked), refusal: linked ? null : this.refusalOf(person, matter),
          custody: moves && matter === 'criminal' ? inCourse.custodies.get(person.personId) ?? null : null, lists: kind === 'succession' ? inCourse.lists.get(person.personId) ?? [] : [],
          charges: moves ? charges.filter((record) => record.personId === person.personId && record.charge.closeReason === null).map((record) => {
            const { view } = chargeView(record, suspensions, { today, limits: DEFAULT_ALERT_LIMITS, ...(find ? { find } : {}) });
            return { id: record.id, title: view.title, reference: view.reference, factOn: record.charge.factOn, exists: there.has(record.id) };
          }) : [],
        };
      }),
      subjects: (target.subjects ?? []).length > 0 ? [] : [...(source.subjects ?? [])], priorities: this.newPriorities(source, target, active),
      secrecy: secrecyToRaise(source, target),
    };
  }

  private async kindsOf(db: Queryable, session: LawSession, target: LawProcess, source: LawProcess): Promise<readonly ImportKind[]> {
    if (source.id === target.id) throw new ProcessLinkSameError();
    const links = await this.linksAround(db, session, target.id);
    if (links.some((link) => link.kind === 'severance' && link.source === source.id && link.target === target.id)) throw new ProcessLinkSeveredError();
    if (descendantsOf(target.id, links).has(source.id)) throw new ProcessLinkCycleError();
    return linkKindsFor(await classChain(this.pool, source.classCode), await classChain(this.pool, target.classCode));
  }

  private kindOf(kinds: readonly ImportKind[], chosen: ImportKind | undefined): ImportKind {
    const kind = chosen ?? kinds[0];
    if (!kind || !kinds.includes(kind)) throw new ProcessLinkOrderError();
    return kind;
  }

  /** Trava os dois processos, sempre na mesma ordem e depois das pessoas, como a prisão e a unificação fazem. */
  private async lockProcesses(connection: PoolConnection, session: LawSession, processes: readonly LawProcess[]): Promise<void> {
    for (const { id, confidentialityLevel } of [...processes].sort((one, other) => (one.id < other.id ? -1 : 1))) {
      const [rows] = await connection.execute<Array<RowDataPacket & { level: number }>>('SELECT confidentiality_level AS level FROM law_processes WHERE organization_id = ? AND unit_id = ? AND process_id = ? FOR UPDATE', [...this.scope(session), id]);
      // O sigilo mudou depois da leitura: quem confirma precisa ver o novo.
      if (Number(rows[0]?.level) !== confidentialityLevel) throw new ProcessLinkChangedError();
    }
  }

  private async transaction<T>(work: (connection: PoolConnection) => Promise<T>): Promise<T> {
    return retryingDeadlock(async () => {
      const connection = await this.pool.getConnection();
      try {
        // READ COMMITTED: depois da trava, a leitura vê o que outra gravação confirmou.
        await connection.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
        await connection.beginTransaction();
        const result = await work(connection);
        await connection.commit();
        return result;
      } catch (error) {
        await connection.rollback();
        throw error;
      } finally { connection.release(); }
    });
  }

  /** Copia o vínculo, com as mesmas regras de quem vincula à mão. Quem já está no processo continua com o papel que tem. */
  private async copyPerson(connection: PoolConnection, session: LawSession, person: PersonRow, processId: string, matter: LawProcessMatter, keepsIndictment = false): Promise<void> {
    const refusal = this.refusalOf(person, matter);
    if (refusal === 'role') throw new ProcessRoleNotOfferedError();
    if (refusal === 'underage') throw new ProcessDefendantUnderageError();
    await connection.execute(`INSERT INTO law_process_people (organization_id, unit_id, process_id, person_id, role_code, provisional_id, indicted_on, created_by_issuer, created_by_subject) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [...this.scope(session), processId, person.personId, person.role, person.provisionalId, keepsIndictment ? person.indictedOn : null, session.issuer, session.subject]);
    if (person.role === 'victim' && person.nature === 'natural' && person.age !== null && Number(person.age) < ADULT_AGE) await this.addPriorities(connection, session, processId, ['child_or_adolescent']);
  }

  private async addPriorities(connection: PoolConnection, session: LawSession, processId: string, codes: readonly LawLegalPriorityCode[]): Promise<void> {
    for (const code of codes) await connection.execute('INSERT IGNORE INTO law_process_legal_priorities (organization_id, unit_id, process_id, priority_code) VALUES (?, ?, ?, ?)', [...this.scope(session), processId, code]);
  }

  /** A prisão muda de processo com as decisões, a contagem e a tarefa de revisão que tiver: continua sendo a mesma. */
  private async moveCustodies(connection: PoolConnection, session: LawSession, personId: string, from: string, to: string, ended: boolean): Promise<number> {
    try {
      const [result] = await connection.execute<ResultSetHeader>(`UPDATE law_person_custodies SET process_id = ? WHERE organization_id = ? AND unit_id = ? AND person_id = ? AND process_id = ?${ended ? '' : ' AND ended_on IS NULL'}`,
        [to, ...this.scope(session), personId, from]);
      return result.affectedRows;
    } catch (error) {
      if (duplicated(error)) throw new CustodyAlreadyActiveError();
      throw error;
    }
  }

  private async setSituation(connection: PoolConnection, session: LawSession, processId: string, next: string | null, only?: string): Promise<void> {
    const key = [...this.scope(session), processId];
    const [rows] = await connection.execute<Array<RowDataPacket & { situation: string | null }>>('SELECT manual_situation AS situation FROM law_processes WHERE organization_id = ? AND unit_id = ? AND process_id = ? FOR UPDATE', key);
    const previous = rows[0]?.situation ?? null;
    if (previous === next || (only !== undefined && previous !== only)) return;
    await connection.execute('UPDATE law_processes SET manual_situation = ? WHERE organization_id = ? AND unit_id = ? AND process_id = ?', [next, ...key]);
    await recordAudit(connection, session, { action: 'process.situation.changed', resourceType: 'process', resourceId: processId, before: { situation: previous, origin: previous ? 'manual' : null },
      after: { situation: next, origin: next ? 'manual' : null }, data: { origin: 'manual' } });
  }

  private async insertLink(connection: PoolConnection, session: LawSession, source: string, target: string, kind: ProcessLink['kind'], reason: LawSeveranceReason | null): Promise<boolean> {
    const [result] = await connection.execute<ResultSetHeader>(`INSERT IGNORE INTO law_process_links (organization_id, unit_id, link_id, source_process_id, target_process_id, kind, reason, created_by_issuer, created_by_subject)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, [...this.scope(session), randomUUID(), source, target, kind, reason, session.issuer, session.subject]);
    return result.affectedRows === 1;
  }

  /** Traz os dados escolhidos. Pode ser repetido: a ligação continua a mesma, e só entra o que ainda não veio. */
  async import(session: LawSession, role: LawRole, target: LawProcess, source: LawProcess, input: LawProcessImportInput): Promise<void> {
    if (input.shownSecrecy !== secrecyToRaise(source, target)) throw new ProcessLinkChangedError();
    const today = await unitToday(this.pool, session.tenant);
    const active = await unitActiveCompetences(this.pool, session.tenant);
    await this.transaction(async (connection) => {
      const chosen = [...new Set(input.people)].sort();
      for (const personId of chosen) await lockPerson(connection, session.tenant, personId);
      await this.lockProcesses(connection, session, [source, target]);
      // Com os dois travados: outra ligação feita ao mesmo tempo já aparece aqui.
      const kind = this.kindOf(await this.kindsOf(connection, session, target, source), input.kind);
      const created = await this.insertLink(connection, session, source.id, target.id, kind, null);
      // Ligado antes como apoio e agora trazido como fase anterior: a ligação acompanha.
      if (!created && kind === 'succession') await connection.execute("UPDATE law_process_links SET kind = 'succession' WHERE organization_id = ? AND unit_id = ? AND source_process_id = ? AND target_process_id = ? AND kind = 'support'", [...this.scope(session), source.id, target.id]);
      // O sigilo sobe antes de os dados chegarem.
      if (input.secrecy && source.confidentialityLevel > target.confidentialityLevel) await this.processes.updateIn(connection, session, role, target.cnj, { confidentialityLevel: source.confidentialityLevel });
      const matter = await processMatter(connection, session.tenant, target.id);
      const people = new Map((await this.peopleOf(connection, session, source.id, today)).map((person) => [person.personId, person]));
      const here = new Map((await this.peopleOf(connection, session, target.id, today)).map((person) => [person.personId, person.role]));
      if (chosen.some((personId) => !people.has(personId))) throw new ProcessLinkChangedError();
      const totals = { people: 0, custodies: 0, controlRecords: 0, charges: 0 };
      const affected = new Set([source.id, target.id]);
      for (const personId of chosen) {
        const person = people.get(personId)!;
        if (!here.has(personId)) { await this.copyPerson(connection, session, person, target.id, matter); here.set(personId, person.role); totals.people += 1; }
        if (kind !== 'succession') continue;
        totals.controlRecords += await this.lists.follow(connection, session, personId, source, target);
        if (here.get(personId) !== 'defendant' || matter !== 'criminal') continue;
        totals.custodies += await this.moveCustodies(connection, session, personId, source.id, target.id, false);
        for (const id of await defendantProcesses(connection, session.tenant, personId)) affected.add(id);
      }
      if (kind === 'succession' && input.charges.length > 0) totals.charges = await this.copyCharges(connection, session, source.id, target.id, input.charges, (personId) => chosen.includes(personId) && here.get(personId) === 'defendant');
      if (input.subjects && (target.subjects ?? []).length === 0) {
        await connection.execute(`INSERT IGNORE INTO law_process_subjects (organization_id, unit_id, process_id, position, subject_name, subject_code)
          SELECT organization_id, unit_id, ?, position, subject_name, subject_code FROM law_process_subjects WHERE organization_id = ? AND unit_id = ? AND process_id = ?`, [target.id, ...this.scope(session), source.id]);
      }
      if (input.priorities) await this.addPriorities(connection, session, target.id, this.newPriorities(source, target, active));
      const archived = kind === 'succession' && input.archive;
      if (archived) await this.setSituation(connection, session, source.id, ARCHIVED);
      await reconcileCustodyPriorities(connection, session, [...affected]);
      await recordAudit(connection, session, { action: 'process.link.imported', resourceType: 'process', resourceId: target.id, data: { sourceProcessId: source.id, kind, created, archived, ...totals } });
    });
    await recountProcessDeadlines(this.pool, session.tenant, [source.id, target.id]);
  }

  /** Copia o crime como a denúncia o recebe e encerra o acompanhamento na origem: a prescrição de um fato é acompanhada num processo só. */
  private async copyCharges(connection: PoolConnection, session: LawSession, source: string, target: string, ids: readonly string[], allowed: (personId: string) => boolean): Promise<number> {
    if (!await acceptsNewCharge(connection, session.tenant, target)) throw new ProcessLinkChangedError();
    const chosen = [...new Set(ids)];
    const [rows] = await connection.execute<Array<RowDataPacket & { id: string; personId: string }>>(`SELECT charge_id AS id, person_id AS personId FROM law_process_charges
      WHERE organization_id = ? AND unit_id = ? AND process_id = ? AND close_reason IS NULL AND charge_id IN (${marks(chosen)}) ORDER BY charge_id FOR UPDATE`, [...this.scope(session), source, ...chosen]);
    if (rows.length !== chosen.length || rows.some((row) => !allowed(row.personId))) throw new ProcessLinkChangedError();
    const there = alreadyThere((await loadCharges(connection, session.tenant, source)).charges, (await loadCharges(connection, session.tenant, target)).charges);
    for (const { id } of rows) {
      // O mesmo crime que a unidade já cadastrou aqui não entra de novo: só deixa de ser acompanhado na origem.
      if (!there.has(id)) await connection.execute(`INSERT INTO law_process_charges (organization_id, unit_id, charge_id, process_id, person_id, created_by_issuer, created_by_subject, ${CRIME_COLUMNS})
        SELECT organization_id, unit_id, ?, ?, person_id, ?, ?, ${CRIME_COLUMNS} FROM law_process_charges WHERE organization_id = ? AND unit_id = ? AND charge_id = ?`,
      [randomUUID(), target, session.issuer, session.subject, ...this.scope(session), id]);
      await connection.execute("UPDATE law_process_charges SET close_reason = 'other_process' WHERE organization_id = ? AND unit_id = ? AND charge_id = ?", [...this.scope(session), id]);
    }
    // O tempo em que a prescrição já ficou suspensa continua a valer.
    for (const personId of new Set(rows.map((row) => row.personId))) {
      await connection.execute(`INSERT INTO law_process_charge_suspensions (organization_id, unit_id, suspension_id, process_id, person_id, started_on, ended_on, reason, created_by_issuer, created_by_subject)
        SELECT s.organization_id, s.unit_id, UUID(), ?, s.person_id, s.started_on, s.ended_on, s.reason, ?, ? FROM law_process_charge_suspensions AS s
        WHERE s.organization_id = ? AND s.unit_id = ? AND s.process_id = ? AND s.person_id = ? AND NOT EXISTS (SELECT 1 FROM law_process_charge_suspensions AS t WHERE t.organization_id = s.organization_id AND t.unit_id = s.unit_id
          AND t.process_id = ? AND t.person_id = s.person_id AND t.started_on = s.started_on AND t.reason = s.reason)`,
      [target, session.issuer, session.subject, ...this.scope(session), source, personId, target]);
    }
    return rows.length;
  }

  async severanceView(session: LawSession, process: LawProcess): Promise<LawProcessSeveranceView> {
    const today = await unitToday(this.pool, session.tenant);
    const [matter, people, labels, { custodies, lists }, [open], [unitLists]] = await Promise.all([
      processMatter(this.pool, session.tenant, process.id),
      this.peopleOf(this.pool, session, process.id, today), roleLabelsOf(this.pool, session.tenant, [process.id]), this.inCourse(session, process.id),
      this.pool.execute<Array<RowDataPacket & { personId: string; total: number }>>('SELECT person_id AS personId, COUNT(*) AS total FROM law_process_charges WHERE organization_id = ? AND unit_id = ? AND process_id = ? AND close_reason IS NULL GROUP BY person_id', [...this.scope(session), process.id]),
      this.pool.execute<Array<RowDataPacket & { id: string; name: string }>>("SELECT list_id AS id, name FROM law_control_lists WHERE organization_id = ? AND unit_id = ? AND source = 'manual' AND archived_at IS NULL ORDER BY name", this.scope(session)),
    ]);
    const charges = new Map(open.map((row) => [row.personId, Number(row.total)]));
    return {
      today,
      defendants: people.filter((person) => person.role === 'defendant').map((person) => ({ personId: person.personId, fullName: person.fullName, custody: custodies.get(person.personId) ?? null, lists: lists.get(person.personId) ?? [], charges: charges.get(person.personId) ?? 0, refusal: this.refusalOf(person, matter) })),
      others: people.filter((person) => person.role !== 'defendant').map((person) => ({ personId: person.personId, fullName: person.fullName, role: labels.get(process.id)![person.role], suggested: !DEFENDERS.includes(person.role) && this.refusalOf(person, matter) === null, refusal: this.refusalOf(person, matter) })),
      lists: unitLists.map((list) => ({ id: list.id, name: list.name, suggested: list.name.trim().toLocaleLowerCase('pt-BR') === ABSENT_LIST.toLocaleLowerCase('pt-BR') })),
    };
  }

  /** Desmembra (CPP, art. 80): os réus escolhidos vão para o número novo com o que é deles, e os dois processos seguem. */
  async sever(session: LawSession, role: LawRole, source: LawProcess, input: LawProcessSeveranceInput): Promise<LawProcess> {
    const today = await unitToday(this.pool, session.tenant);
    const leaving = [...new Set(input.defendants)].sort();
    if (input.suspended.some((item) => item.startedOn > today)) throw new ProcessSuspensionDateError();
    const before = await this.peopleOf(this.pool, session, source.id, today);
    this.assertSplit(before, leaving, input);
    const active = await unitActiveCompetences(this.pool, session.tenant);
    const codes = source.subjectCodes ?? [];
    const target = await this.transaction(async (connection) => {
      const others = [...new Set(input.others)];
      for (const personId of [...new Set([...leaving, ...others, ...input.suspended.map((item) => item.personId)])].sort()) await lockPerson(connection, session.tenant, personId);
      // O processo novo nasce na mesma transação: se o desmembramento não se completa, ele não fica para trás.
      const { process: target } = await this.processes.createOrReuseIn(connection, session, role, {
        cnj: input.cnj, confidentialityLevel: source.confidentialityLevel, className: source.className ?? null, classCode: source.classCode ?? null, subjects: [...(source.subjects ?? [])],
        ...(codes.length > 0 && codes.every((code) => code !== null) ? { subjectCodes: codes as number[] } : {}),
        ...(source.competence && active.includes(source.competence) ? { competence: source.competence } : {}),
      });
      if (target.id === source.id) throw new ProcessLinkSameError();
      await this.lockProcesses(connection, session, [source, target]);
      const links = await this.linksAround(connection, session, target.id);
      if (descendantsOf(target.id, links).has(source.id)) throw new ProcessLinkCycleError();
      // Outro réu pode ir depois para o mesmo desmembrado: a ligação já existe.
      if (!links.some((link) => link.kind === 'severance' && link.source === source.id && link.target === target.id)
        && !await this.insertLink(connection, session, source.id, target.id, 'severance', input.reason)) throw new ProcessAlreadyLinkedError();
      if (target.confidentialityLevel < source.confidentialityLevel) await this.processes.updateIn(connection, session, role, target.cnj, { confidentialityLevel: source.confidentialityLevel });
      const rows = await this.peopleOf(connection, session, source.id, today);
      this.assertSplit(rows, leaving, input);
      const people = new Map(rows.map((person) => [person.personId, person]));
      const here = new Map((await this.peopleOf(connection, session, target.id, today)).map((person) => [person.personId, person.role]));
      if (leaving.some((personId) => (here.get(personId) ?? 'defendant') !== 'defendant')) throw new ProcessLinkOtherRoleError();
      const matter = await processMatter(connection, session.tenant, target.id);
      // O número pode ser de um processo que já existe: a prisão e os crimes não vão para o cível nem para o ato infracional.
      if (matter !== await processMatter(connection, session.tenant, source.id)) throw new ProcessLinkMatterError();
      const affected = new Set([source.id, target.id]);
      for (const personId of leaving) {
        const key = [target.id, ...this.scope(session), source.id, personId];
        if (!here.has(personId)) await this.copyPerson(connection, session, people.get(personId)!, target.id, matter, true);
        await this.moveCustodies(connection, session, personId, source.id, target.id, true);
        await this.lists.follow(connection, session, personId, source, target);
        for (const table of ['law_process_charges', 'law_process_charge_suspensions', 'law_control_list_records']) await connection.execute(`UPDATE ${table} SET process_id = ? WHERE organization_id = ? AND unit_id = ? AND process_id = ? AND person_id = ?`, key);
        await connection.execute('DELETE FROM law_process_people WHERE organization_id = ? AND unit_id = ? AND process_id = ? AND person_id = ?', key.slice(1));
        for (const id of await defendantProcesses(connection, session.tenant, personId)) affected.add(id);
      }
      for (const personId of others) if (!here.has(personId)) await this.copyPerson(connection, session, people.get(personId)!, target.id, matter);
      await this.addPriorities(connection, session, target.id, this.newPriorities(source, { ...target, competence: target.competence ?? null }, active));
      await this.suspend(connection, session, source, target, leaving, input);
      await reconcileCustodyPriorities(connection, session, [...affected]);
      await recordAudit(connection, session, { action: 'process.link.severed', resourceType: 'process', resourceId: source.id, data: { targetProcessId: target.id, severance: input.reason, defendants: leaving.length, suspended: input.suspended.length } });
      await recordAudit(connection, session, { action: 'process.link.imported', resourceType: 'process', resourceId: target.id, data: { sourceProcessId: source.id, kind: 'severance', people: leaving.length + others.length } });
      return target;
    });
    await recountProcessDeadlines(this.pool, session.tenant, [source.id, target.id]);
    return target;
  }

  private assertSplit(people: readonly PersonRow[], leaving: readonly string[], input: LawProcessSeveranceInput): void {
    const defendants = new Set(people.filter((person) => person.role === 'defendant').map((person) => person.personId));
    const rest = new Set(people.filter((person) => person.role !== 'defendant').map((person) => person.personId));
    if (leaving.some((id) => !defendants.has(id)) || input.others.some((id) => !rest.has(id)) || input.suspended.some((item) => !defendants.has(item.personId))) throw new ProcessLinkChangedError();
    if (leaving.length === defendants.size) throw new ProcessSeveranceSplitError();
  }

  /** Réu citado por edital que não apareceu: suspende a prescrição só dele, leva-o à lista e, se o processo ficou só com suspensos, suspende o processo. */
  private async suspend(connection: PoolConnection, session: LawSession, source: LawProcess, target: LawProcess, leaving: readonly string[], input: LawProcessSeveranceInput): Promise<void> {
    const suspended = new Map(input.suspended.map((item) => [item.personId, item]));
    for (const [personId, { startedOn, listId }] of [...suspended].sort(([one], [other]) => one.localeCompare(other))) {
      const processId = leaving.includes(personId) ? target.id : source.id;
      const [open] = await connection.execute<RowDataPacket[]>(`SELECT 1 FROM law_process_charge_suspensions WHERE organization_id = ? AND unit_id = ? AND process_id = ? AND person_id = ? AND reason = 'absent_defendant' AND ended_on IS NULL LIMIT 1`,
        [...this.scope(session), processId, personId]);
      if (!open.length && await acceptsNewCharge(connection, session.tenant, processId)) {
        const id = randomUUID();
        await connection.execute(`INSERT INTO law_process_charge_suspensions (organization_id, unit_id, suspension_id, process_id, person_id, started_on, ended_on, reason, created_by_issuer, created_by_subject)
          VALUES (?, ?, ?, ?, ?, ?, NULL, 'absent_defendant', ?, ?)`, [...this.scope(session), id, processId, personId, startedOn, session.issuer, session.subject]);
        await recordAudit(connection, session, { action: 'process.charge_suspension.created', resourceType: 'process', resourceId: processId, data: { suspensionId: id, personId } });
      }
      if (listId) await this.lists.enter(connection, session, listId, { processId, personIds: [personId], baseOn: startedOn, reason: 'Citado por edital, não compareceu (CPP, art. 366)', values: {} });
    }
    // Conta todos os réus de cada lado, inclusive os que já estavam no número novo ou suspensos antes.
    for (const processId of [target.id, source.id]) {
      const [rows] = await connection.execute<Array<RowDataPacket & { personId: string; stopped: number }>>(`SELECT l.person_id AS personId, EXISTS (SELECT 1 FROM law_process_charge_suspensions AS s
          WHERE s.organization_id = l.organization_id AND s.unit_id = l.unit_id AND s.process_id = l.process_id AND s.person_id = l.person_id AND s.reason = 'absent_defendant' AND s.ended_on IS NULL) AS stopped
        FROM law_process_people AS l WHERE l.organization_id = ? AND l.unit_id = ? AND l.process_id = ? AND l.role_code = 'defendant'`, [...this.scope(session), processId]);
      const stopped = (row: { personId: string; stopped: number }) => suspended.has(row.personId) || Number(row.stopped) === 1;
      if (rows.length > 0 && rows.every(stopped)) await this.setSituation(connection, session, processId, SUSPENDED);
      // Chegou réu que responde ao processo: ele volta a andar, e aos alertas de parado.
      else if (processId === target.id && rows.some((row) => leaving.includes(row.personId) && !stopped(row))) await this.setSituation(connection, session, processId, null, SUSPENDED);
    }
  }

  /** Desfaz só a ligação. O que já foi trazido continua onde está. */
  async unlink(session: LawSession, processId: string, linkId: string): Promise<void> {
    await this.transaction(async (connection) => {
      const key = [...this.scope(session), linkId, processId, processId];
      const [rows] = await connection.execute<LinkRow[]>(`SELECT source_process_id AS source, target_process_id AS target, kind FROM law_process_links
        WHERE organization_id = ? AND unit_id = ? AND link_id = ? AND (source_process_id = ? OR target_process_id = ?) FOR UPDATE`, key);
      if (!rows[0]) throw new ProcessLinkNotFoundError();
      await connection.execute('DELETE FROM law_process_links WHERE organization_id = ? AND unit_id = ? AND link_id = ?', key.slice(0, 3));
      await recordAudit(connection, session, { action: 'process.link.removed', resourceType: 'process', resourceId: processId, data: { sourceProcessId: rows[0].source, targetProcessId: rows[0].target, kind: rows[0].kind } });
    });
  }
}

export const processLinkErrors: readonly DomainErrorMapping[] = [
  [ProcessLinkSameError, 422, 'process_link_same'],
  [ProcessLinkCycleError, 409, 'process_link_cycle'],
  [ProcessLinkOrderError, 422, 'process_link_order'],
  [ProcessLinkMatterError, 409, 'process_link_matter'],
  [ProcessLinkSeveredError, 409, 'process_link_severed'],
  [ProcessLinkOtherRoleError, 409, 'process_link_other_role'],
  [ProcessLinkNotFoundError, 404, 'process_link_not_found'],
  [ProcessLinkChangedError, 409, 'process_link_changed'],
  [ProcessAlreadyLinkedError, 409, 'process_already_linked'],
  [ProcessSeveranceSplitError, 422, 'severance_needs_both_sides'],
  [ProcessSuspensionDateError, 422, 'invalid_suspension_date'],
];

const cnj = { type: 'string', minLength: 1, maxLength: 25 } as const;
const params = { type: 'object', additionalProperties: false, required: ['cnj'], properties: { cnj } } as const;
type Params = { cnj: string };

export function registerProcessLinkRoutes(app: FastifyInstance, pool: Pool, processes: ProcessService, isValidCnj: (cnj: string) => boolean, defendantsEnabled: (session: LawSession) => Promise<boolean>,
  service = new ProcessLinkService(pool, processes)): void {
  registerDomainErrors(app, processLinkErrors);
  const find = (session: LawSession, role: LawRole, value: string) => (isValidCnj(value) ? processes.findByCnj(session, role, value) : Promise.resolve(null));
  const missing = { error: 'process_not_found' } as const;
  const withoutAddon = { error: 'module_not_in_plan', module: 'pessoas.reus' } as const;

  app.get<{ Params: Params }>('/processes/:cnj/links', { schema: { params, response: { 200: lawProcessLinksSchema } }, config: { permission: 'process.read' } }, async (request, reply) => {
    const { session, authorization } = lawContext(request);
    const process = await find(session, authorization.role, request.params.cnj);
    return process ? service.read(session, authorization.role, process.id, hasLawPermission(authorization, 'person.read')) : reply.code(404).send(missing);
  });

  app.get<{ Params: Params; Querystring: { cnj: string; kind?: ImportKind } }>('/processes/:cnj/links/preview', {
    schema: { params, querystring: { type: 'object', additionalProperties: false, required: ['cnj'], properties: { cnj, kind: { type: 'string', enum: ['succession', 'support'] } } }, response: { 200: lawProcessImportPreviewSchema } }, config: { permission: ['process.create', 'person.read'] },
  }, async (request, reply) => {
    const { session, authorization } = lawContext(request);
    const [target, source] = [await find(session, authorization.role, request.params.cnj), await find(session, authorization.role, request.query.cnj)];
    return target && source ? service.preview(session, target, source, request.query.kind) : reply.code(404).send(target ? { error: 'process_link_source_not_found' } : missing);
  });

  app.post<{ Params: Params; Body: LawProcessImportInput }>('/processes/:cnj/links', { schema: { params, body: lawProcessImportInputSchema }, config: { permission: ['process.create', 'person.read'] } }, async (request, reply) => {
    const { session, authorization } = lawContext(request);
    const [target, source] = [await find(session, authorization.role, request.params.cnj), await find(session, authorization.role, request.body.cnj)];
    if (!target || !source) return reply.code(404).send(target ? { error: 'process_link_source_not_found' } : missing);
    if (!await defendantsEnabled(session) && await processMatter(pool, session.tenant, target.id) === 'criminal') return reply.code(403).send(withoutAddon);
    await service.import(session, authorization.role, target, source, request.body);
    return reply.code(204).send();
  });

  app.delete<{ Params: Params & { linkId: string } }>('/processes/:cnj/links/:linkId', {
    schema: { params: { ...params, required: ['cnj', 'linkId'], properties: { cnj, linkId: { type: 'string', minLength: 1, maxLength: 64 } } } }, config: { permission: 'process.create' },
  }, async (request, reply) => {
    const { session, authorization } = lawContext(request);
    const process = await find(session, authorization.role, request.params.cnj);
    if (!process) return reply.code(404).send(missing);
    await service.unlink(session, process.id, request.params.linkId);
    return reply.code(204).send();
  });

  app.get<{ Params: Params }>('/processes/:cnj/severance', { schema: { params, response: { 200: lawProcessSeveranceViewSchema } }, config: { permission: ['process.create', 'person.read'] } }, async (request, reply) => {
    const { session, authorization } = lawContext(request);
    const process = await find(session, authorization.role, request.params.cnj);
    return process ? service.severanceView(session, process) : reply.code(404).send(missing);
  });

  app.post<{ Params: Params; Body: LawProcessSeveranceInput }>('/processes/:cnj/severance', {
    schema: { params, body: lawProcessSeveranceInputSchema, response: { 201: { type: 'object', additionalProperties: false, required: ['cnj'], properties: { cnj } } } }, config: { permission: ['process.create', 'person.read'] },
  }, async (request, reply) => {
    const { session, authorization } = lawContext(request);
    if (!isValidCnj(request.body.cnj)) return reply.code(422).send({ error: 'invalid_cnj' });
    const process = await find(session, authorization.role, request.params.cnj);
    if (!process) return reply.code(404).send(missing);
    if (!await defendantsEnabled(session) && await processMatter(pool, session.tenant, process.id) === 'criminal') return reply.code(403).send(withoutAddon);
    const created = await service.sever(session, authorization.role, process, request.body);
    return reply.code(201).send({ cnj: created.cnj });
  });
}
