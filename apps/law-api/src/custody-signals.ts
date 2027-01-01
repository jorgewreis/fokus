import type { FastifyInstance } from 'fastify';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { LAW_CUSTODY_SIGNALS, lawCustodySignalReviewSchema, type LawCustodySignal, type LawCustodySignalKind, type LawCustodySignalReview } from '@fokus/contracts';
import type { LawSession } from '@fokus/auth';
import { recordAudit } from './audit-log.js';
import type { LawRole } from './authorization.js';
import { registerDomainErrors, type DomainErrorMapping } from './http-errors.js';
import type { IdleEntry } from './idle-processes.js';
import { ModuleAccessService } from './module-access.js';
import { lawContext } from './permission-gate.js';
import { mattersOf } from './process-class.js';
import { descendantsOf, type ProcessLink } from './process-family.js';
import { addCivilDays, zonedDay } from './unit-time-zone.js';

/**
 * Prisão sem registro (Jorge, 01/01/2027). O andamento do DataJud diz que alguém foi preso ou solto, e a ficha não. O sistema só aponta: o
 * andamento não traz o nome do réu, então quem registra é a unidade. Processo sigiloso não vai ao DataJud e não gera aviso.
 */

/** Tabela de movimentos do CNJ, com o que cada código diz da prisão. A civil (113, 354 e 355) fica fora: não há réu preso a acompanhar. */
const ARRESTS: ReadonlyMap<number, string> = new Map([
  [352, 'prisão temporária decretada'], [353, 'prisão preventiva decretada'], [12140, 'flagrante convertido em prisão preventiva'],
  [12146, 'liberdade provisória negada'], [15032, 'prisão preventiva mantida'],
]);
const RELEASES: ReadonlyMap<number, string> = new Map([
  [128, 'prisão revogada'], [818, 'liberdade provisória concedida'], [12141, 'flagrante relaxado'],
]);
const TEMPORARY = 352;
/** 30 dias, prorrogáveis por mais 30, no crime hediondo (Lei 8.072/1990, art. 2º, § 4º). Depois disso, a temporária antiga nada diz. */
const TEMPORARY_DAYS = 60;

export const isCustodyEntry = (entry: Pick<IdleEntry, 'code'>, kind: LawCustodySignalKind): boolean => Boolean(entry.code && (kind === 'arrest' ? ARRESTS : RELEASES).has(entry.code));

/**
 * O que a unidade já registrou. `own` são as prisões deste processo; `related`, as que passaram para um processo ligado ou ficaram no de origem:
 * elas respondem ao andamento de prisão, mas a soltura só se confere onde a prisão está. Registro feito por engano não conta.
 */
export type CustodyRecord = { startedOn: string; baseOn: string; endedOn: string | null };
export type CustodyKnowledge = { own: readonly CustodyRecord[]; related?: readonly CustodyRecord[]; defendants: number; reviewed: ReadonlyMap<LawCustodySignalKind, string> };
type Dated = { on: string; key: string; code: number };
/** `inherited`: o andamento é de um processo ligado. */
export type SignalEntry = IdleEntry & { inherited?: boolean };

const keyOf = (entry: IdleEntry): string => `${entry.code}:${entry.at ?? entry.date ?? ''}`.slice(0, 64);

function latest(entries: readonly SignalEntry[], kind: LawCustodySignalKind, today: string, zone: string): (Dated & { inherited: boolean }) | null {
  return entries.flatMap((entry) => {
    if (!isCustodyEntry(entry, kind)) return [];
    const instant = entry.at ? new Date(entry.at) : null;
    const on = instant && !Number.isNaN(instant.getTime()) ? zonedDay(instant, zone) : entry.date?.slice(0, 10);
    if (!on || !/^\d{4}-\d{2}-\d{2}$/.test(on) || on > today) return [];
    if (entry.code === TEMPORARY && on < addCivilDays(today, -TEMPORARY_DAYS)) return [];
    return [{ on, key: keyOf(entry), code: entry.code!, at: entry.at ?? '', inherited: entry.inherited ?? false }];
    // No empate de data e hora, o código decide: a chave não pode depender da ordem em que a fonte devolve.
  }).sort((a, b) => b.on.localeCompare(a.on) || b.at.localeCompare(a.at) || b.code - a.code)[0] ?? null;
}

/**
 * Um aviso por processo, no máximo. Com mais de um réu, a soltura posterior pode ser de outro, e o aviso de prisão continua até alguém conferir.
 * Com um réu já registrado como preso, não há como saber de quem é o andamento, e nada se aponta.
 */
export function custodySignalOf(entries: readonly SignalEntry[], { own, related = [], defendants, reviewed }: CustodyKnowledge, today: string, zone: string): LawCustodySignal | null {
  const [arrest, release] = [latest(entries, 'arrest', today, zone), latest(entries, 'release', today, zone)];
  const active = own.filter((custody) => custody.endedOn === null);
  if (active.length > 0) {
    // Basta um preso sem prisão nem decisão registrada depois da soltura: pode ser dele. Outra soltura registrada e prisão nova no andamento já respondem a ela.
    if (!release || active.every((custody) => release.on <= custody.startedOn || release.on <= custody.baseOn) || own.some((custody) => custody.endedOn !== null && custody.endedOn >= release.on) || (arrest && arrest.on >= release.on) || reviewed.get('release') === release.key) return null;
    return { kind: 'release', on: release.on, act: RELEASES.get(release.code)!, key: release.key, detained: active.length, inherited: release.inherited, releasedOn: null };
  }
  if (!arrest || reviewed.get('arrest') === arrest.key) return null;
  if ([...own, ...related].some((custody) => custody.endedOn === null || custody.endedOn >= arrest.on)) return null;
  // No mesmo dia vale a prisão: o flagrante relaxado com a preventiva decretada em seguida é comum.
  const releasedOn = release && release.on > arrest.on ? release.on : null;
  if (releasedOn && defendants <= 1) return null;
  return { kind: 'arrest', on: arrest.on, act: ARRESTS.get(arrest.code)!, key: arrest.key, detained: 0, inherited: arrest.inherited, releasedOn };
}

type Tenant = { organizationId: string; unitId: string };
type Queryable = Pick<Pool, 'execute'>;
export type SignalSource = { processId: string; entries: readonly IdleEntry[]; active: boolean };
type Link = Pick<ProcessLink, 'source' | 'target' | 'kind'>;
type OriginRow = { processId: string; manualSituation: string | null; entries: unknown };

/** O que o fecho das ligações precisa do módulo de processos, que é quem sabe ler andamentos e situação. */
export type SignalReader = { read(rows: readonly OriginRow[]): SignalSource[] };

const grouped = <T>(rows: readonly T[], key: (row: T) => string): Map<string, T[]> => {
  const map = new Map<string, T[]>();
  for (const row of rows) { const id = key(row); const list = map.get(id); if (list) list.push(row); else map.set(id, [row]); }
  return map;
};

/** Todos os alcançados a partir de um processo, pelos passos dados. */
function reached(processId: string, steps: ReadonlyMap<string, readonly string[]>): Set<string> {
  const found = new Set<string>(); const queue = [processId];
  for (let current = queue.shift(); current !== undefined; current = queue.shift()) for (const next of steps.get(current) ?? []) if (next !== processId && !found.has(next)) { found.add(next); queue.push(next); }
  return found;
}
const stepsOf = (links: readonly Link[], from: 'source' | 'target'): Map<string, string[]> =>
  new Map([...grouped(links, (link) => link[from])].map(([id, list]) => [id, list.map((link) => link[from === 'source' ? 'target' : 'source'])]));

/** Os processos da mesma sucessão (flagrante, inquérito, ação penal) dos pedidos, com grau, situação e andamentos. */
async function readSuccessions(db: Queryable, scope: readonly string[], ids: readonly string[], successions: readonly Link[], reader: SignalReader): Promise<Map<string, SignalSource & { level: number }>> {
  const linked = new Map<string, SignalSource & { level: number }>();
  const neighbours = new Map<string, string[]>();
  for (const { source, target } of successions) for (const [one, other] of [[source, target], [target, source]] as const) neighbours.set(one, [...neighbours.get(one) ?? [], other]);
  const wanted = [...new Set(ids.filter((id) => neighbours.has(id)).flatMap((id) => [id, ...reached(id, neighbours)]))];
  for (let start = 0; start < wanted.length; start += 1000) {
    const batch = wanted.slice(start, start + 1000);
    const [rows] = await db.execute<Array<RowDataPacket & OriginRow & { level: number }>>(`SELECT p.process_id AS processId, p.confidentiality_level AS level, p.manual_situation AS manualSituation, c.result_entries AS entries
      FROM law_processes AS p LEFT JOIN law_court_consultations AS c ON c.organization_id = p.organization_id AND c.unit_id = p.unit_id AND c.process_id = p.process_id AND c.source = 'datajud'
      WHERE p.organization_id = ? AND p.unit_id = ? AND p.process_id IN (${batch.map(() => '?').join(', ')})`, [...scope, ...batch]);
    const levels = new Map(rows.map((row) => [row.processId, Number(row.level)]));
    for (const source of reader.read(rows)) linked.set(source.processId, { ...source, level: levels.get(source.processId)! });
  }
  return linked;
}

/**
 * Os avisos dos processos dados. Com a fase seguinte em andamento, é nela que a prisão se registra: o andamento da origem passa a ser cobrado lá, e a
 * origem só continua a apontar a soltura das prisões que ficaram nela. O andamento nunca vai para processo de grau menor, que mais gente lê, nem para
 * um de grau 2 em diante, que fica fora do aviso diário: nesses casos, cada processo responde pelo seu.
 */
export async function custodySignals(db: Queryable, tenant: Tenant, sources: readonly SignalSource[], today: string, zone: string, reader: SignalReader): Promise<Map<string, LawCustodySignal>> {
  const found = new Map<string, LawCustodySignal>();
  if (sources.length === 0) return found;
  const scope = [tenant.organizationId, tenant.unitId];
  const [links] = await db.execute<Array<RowDataPacket & Link>>("SELECT source_process_id AS source, target_process_id AS target, kind FROM law_process_links WHERE organization_id = ? AND unit_id = ? AND kind <> 'support'", scope);
  const successions = links.filter((link) => link.kind === 'succession');
  const linked = successions.length > 0 ? await readSuccessions(db, scope, sources.map((source) => source.processId), successions, reader) : new Map<string, SignalSource & { level: number }>();
  const levelOf = (id: string): number => linked.get(id)?.level ?? Number.MAX_SAFE_INTEGER;
  const passing = successions.filter(({ source, target }) => levelOf(source) <= levelOf(target) && levelOf(target) < 2);
  const [heirs, origins] = [stepsOf(passing, 'source'), stepsOf(passing, 'target')];
  const [allHeirs, allOrigins, severed] = [stepsOf(successions, 'source'), stepsOf(successions, 'target'), stepsOf(links.filter((link) => link.kind === 'severance'), 'source')];
  const inheritedFrom = (ids: Iterable<string>): SignalEntry[] => [...ids].flatMap((id) => (linked.get(id)?.entries ?? []).map((entry) => ({ ...entry, inherited: true })));
  const speaks = (entries: readonly IdleEntry[]) => entries.some((entry) => LAW_CUSTODY_SIGNALS.some((kind) => isCustodyEntry(entry, kind)));
  const candidates = sources.flatMap((source) => {
    const ancestors = reached(source.processId, origins);
    const entries: SignalEntry[] = [...source.entries, ...inheritedFrom(ancestors)];
    // O que veio depois só interessa à prisão que ficou aqui, e só se este processo não for de grau menor.
    const later = inheritedFrom([...reached(source.processId, allHeirs)].filter((id) => levelOf(id) <= levelOf(source.processId)));
    return speaks(entries) || speaks(later) ? [{ ...source, entries, later, ancestors }] : [];
  });
  if (candidates.length === 0) return found;
  const [[custodyRows], [defendants], [reviews]] = await Promise.all([
    db.execute<Array<RowDataPacket & CustodyRecord & { processId: string }>>(`SELECT process_id AS processId, DATE_FORMAT(started_on, '%Y-%m-%d') AS startedOn, DATE_FORMAT(review_base_on, '%Y-%m-%d') AS baseOn,
      DATE_FORMAT(ended_on, '%Y-%m-%d') AS endedOn FROM law_person_custodies WHERE organization_id = ? AND unit_id = ? AND process_id IS NOT NULL AND (end_reason IS NULL OR end_reason <> 'mistake')`, scope),
    db.execute<Array<RowDataPacket & { processId: string; personId: string }>>("SELECT process_id AS processId, person_id AS personId FROM law_process_people WHERE organization_id = ? AND unit_id = ? AND role_code = 'defendant'", scope),
    db.execute<Array<RowDataPacket & { processId: string; kind: LawCustodySignalKind; key: string }>>('SELECT process_id AS processId, signal_kind AS kind, movement_key AS `key` FROM law_custody_signal_reviews WHERE organization_id = ? AND unit_id = ?', scope),
  ]);
  const custodies = grouped(custodyRows, (row) => row.processId);
  const people = grouped(defendants, (row) => row.processId);
  const reviewed = grouped(reviews, (row) => row.processId);
  for (const { processId, entries, later, active, ancestors } of candidates) {
    const own = custodies.get(processId) ?? [];
    const holds = own.some((custody) => custody.endedOn === null);
    // Sem prisão própria, quem responde é a fase seguinte em andamento. Se o sigilo impede passar a cobrança, o processo responde ainda que arquivado.
    const followedBy = (steps: ReadonlyMap<string, readonly string[]>) => (steps.get(processId) ?? []).some((id) => linked.get(id)?.active);
    if (!holds && (followedBy(heirs) || !(active || followedBy(allHeirs)))) continue;
    const family = links.length > 0 ? [...descendantsOf(processId, links), ...reached(processId, allOrigins)] : [];
    // Réus dos andamentos lidos aqui: os deste processo, os dos processos de origem e os que saíram de qualquer deles no desmembramento.
    const origin = [processId, ...ancestors];
    const defendantsHere = new Set([...origin, ...origin.flatMap((id) => severed.get(id) ?? [])].flatMap((id) => (people.get(id) ?? []).map((row) => row.personId)));
    const signal = custodySignalOf(holds ? [...entries, ...later] : entries, { own, related: family.flatMap((id) => custodies.get(id) ?? []), defendants: defendantsHere.size,
      reviewed: new Map((reviewed.get(processId) ?? []).map((review) => [review.kind, review.key])) }, today, zone);
    if (signal) found.set(processId, signal);
  }
  return found.size === 0 || !await unitRegistersCustody(db, tenant) ? new Map() : criminalOnly(db, tenant, found);
}

/** Onde o adicional Réus é exigido e a unidade não o tem, não há onde registrar a prisão: nada se aponta. */
const unitRegistersCustody = async (db: Queryable, tenant: Tenant): Promise<boolean> =>
  process.env.LAW_REUS_ADDON_REQUIRED !== '1' || (await new ModuleAccessService(db as Pool).decide(tenant, 'pessoas.reus')).allowed;

/** A prisão é do réu em processo criminal, como na aba Pessoas. */
async function criminalOnly(db: Queryable, tenant: Tenant, found: Map<string, LawCustodySignal>): Promise<Map<string, LawCustodySignal>> {
  const matters = await mattersOf(db, tenant, [...found.keys()]);
  return new Map([...found].filter(([processId]) => matters.get(processId) === 'criminal'));
}

export const countCustodySignals = (signals: Iterable<LawCustodySignal>): Record<LawCustodySignalKind, number> => {
  const counts = { arrest: 0, release: 0 };
  for (const signal of signals) counts[signal.kind] += 1;
  return counts;
};

/** O andamento conferido não é mais o que a ficha aponta. */
export class CustodySignalChangedError extends Error {}
const signalErrors: readonly DomainErrorMapping[] = [[CustodySignalChangedError, 409, 'custody_signal_changed']];
type Lookup = { find(session: LawSession, role: LawRole, cnj: string): Promise<{ id: string } | null>; signal(session: LawSession, processId: string): Promise<LawCustodySignal | null>; isValidCnj(cnj: string): boolean };

/** Registra que alguém conferiu o andamento e não havia prisão ou soltura a lançar. */
export function registerCustodySignalRoute(app: FastifyInstance, pool: Pool, lookup: Lookup): void {
  registerDomainErrors(app, signalErrors);
  app.put<{ Params: { cnj: string }; Body: LawCustodySignalReview }>('/processes/:cnj/custody-signal/review', {
    schema: {
      params: { type: 'object', additionalProperties: false, required: ['cnj'], properties: { cnj: { type: 'string', minLength: 1, maxLength: 25 } } },
      body: lawCustodySignalReviewSchema,
    },
    config: { permission: ['process.create', 'person.read'] },
  }, async (request, reply) => {
    const { session, authorization } = lawContext(request);
    if (!lookup.isValidCnj(request.params.cnj)) return reply.code(422).send({ error: 'invalid_cnj' });
    const process = await lookup.find(session, authorization.role, request.params.cnj);
    if (!process) return reply.code(404).send({ error: 'process_not_found' });
    const signal = await lookup.signal(session, process.id);
    if (!signal || signal.key !== request.body.key || signal.kind !== request.body.kind) throw new CustodySignalChangedError();
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      await connection.execute(`INSERT INTO law_custody_signal_reviews (organization_id, unit_id, process_id, signal_kind, movement_key, reviewed_by_issuer, reviewed_by_subject) VALUES (?, ?, ?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE movement_key = VALUES(movement_key), reviewed_by_issuer = VALUES(reviewed_by_issuer), reviewed_by_subject = VALUES(reviewed_by_subject), reviewed_at = CURRENT_TIMESTAMP(3)`,
      [session.tenant.organizationId, session.tenant.unitId, process.id, signal.kind, signal.key, session.issuer, session.subject]);
      await recordAudit(connection, session, { action: 'process.custody_signal.reviewed', resourceType: 'process', resourceId: process.id, data: { kind: signal.kind, on: signal.on, act: signal.act } });
      await connection.commit();
    } catch (error) { await connection.rollback(); throw error; } finally { connection.release(); }
    return reply.code(204).send();
  });
}
