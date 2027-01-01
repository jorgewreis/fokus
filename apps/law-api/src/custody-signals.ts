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

/** O que a ficha já sabe das prisões do processo, inclusive das que passaram para um processo ligado. */
export type CustodyRecord = { startedOn: string; baseOn: string; endedOn: string | null };
export type CustodyKnowledge = { custodies: readonly CustodyRecord[]; defendants: number; reviewed: ReadonlyMap<LawCustodySignalKind, string> };
type Dated = { on: string; key: string; code: number };

const keyOf = (entry: IdleEntry): string => `${entry.code}:${entry.at ?? entry.date ?? ''}`.slice(0, 64);

function latest(entries: readonly IdleEntry[], kind: LawCustodySignalKind, today: string, zone: string): Dated | null {
  return entries.flatMap((entry): Array<Dated & { at: string }> => {
    if (!isCustodyEntry(entry, kind)) return [];
    const instant = entry.at ? new Date(entry.at) : null;
    const on = instant && !Number.isNaN(instant.getTime()) ? zonedDay(instant, zone) : entry.date?.slice(0, 10);
    if (!on || !/^\d{4}-\d{2}-\d{2}$/.test(on) || on > today) return [];
    if (entry.code === TEMPORARY && on < addCivilDays(today, -TEMPORARY_DAYS)) return [];
    return [{ on, key: keyOf(entry), code: entry.code!, at: entry.at ?? '' }];
  }).sort((a, b) => b.on.localeCompare(a.on) || b.at.localeCompare(a.at))[0] ?? null;
}

/**
 * Um aviso por processo, no máximo. Com mais de um réu, a soltura posterior pode ser de outro, e o aviso de prisão continua até alguém conferir.
 * Com um réu já registrado como preso, não há como saber de quem é o andamento, e nada se aponta.
 */
export function custodySignalOf(entries: readonly IdleEntry[], { custodies, defendants, reviewed }: CustodyKnowledge, today: string, zone: string): LawCustodySignal | null {
  const [arrest, release] = [latest(entries, 'arrest', today, zone), latest(entries, 'release', today, zone)];
  const active = custodies.filter((custody) => custody.endedOn === null);
  if (active.length > 0) {
    // A prisão ou a última decisão registrada depois da soltura já responde a ela; outra soltura registrada e prisão nova no andamento, também.
    const known = active.reduce((max, custody) => [max, custody.startedOn, custody.baseOn].sort().at(-1)!, '');
    if (!release || release.on <= known || custodies.some((custody) => custody.endedOn !== null && custody.endedOn >= release.on) || (arrest && arrest.on >= release.on) || reviewed.get('release') === release.key) return null;
    return { kind: 'release', on: release.on, act: RELEASES.get(release.code)!, key: release.key, detained: active.length };
  }
  if (!arrest || reviewed.get('arrest') === arrest.key) return null;
  if (custodies.some((custody) => custody.endedOn! >= arrest.on)) return null;
  // No mesmo dia vale a prisão: o flagrante relaxado com a preventiva decretada em seguida é comum.
  if (release && release.on > arrest.on && defendants <= 1) return null;
  return { kind: 'arrest', on: arrest.on, act: ARRESTS.get(arrest.code)!, key: arrest.key, detained: 0 };
}

type Tenant = { organizationId: string; unitId: string };
type Queryable = Pick<Pool, 'execute'>;
export type SignalSource = { processId: string; entries: readonly IdleEntry[]; active: boolean };

/** Os avisos dos processos dados. Sem andamento de prisão nem de soltura em nenhum, não consulta nada. */
export async function custodySignals(db: Queryable, tenant: Tenant, sources: readonly SignalSource[], today: string, zone: string): Promise<Map<string, LawCustodySignal>> {
  const found = new Map<string, LawCustodySignal>();
  const candidates = sources.filter((source) => source.active && source.entries.some((entry) => LAW_CUSTODY_SIGNALS.some((kind) => isCustodyEntry(entry, kind))));
  if (candidates.length === 0) return found;
  const scope = [tenant.organizationId, tenant.unitId];
  const [[custodies], [links], [defendants], [reviews]] = await Promise.all([
    db.execute<Array<RowDataPacket & CustodyRecord & { processId: string }>>(`SELECT process_id AS processId, DATE_FORMAT(started_on, '%Y-%m-%d') AS startedOn, DATE_FORMAT(review_base_on, '%Y-%m-%d') AS baseOn,
      DATE_FORMAT(ended_on, '%Y-%m-%d') AS endedOn FROM law_person_custodies WHERE organization_id = ? AND unit_id = ? AND process_id IS NOT NULL`, scope),
    db.execute<Array<RowDataPacket & Pick<ProcessLink, 'source' | 'target'>>>("SELECT source_process_id AS source, target_process_id AS target FROM law_process_links WHERE organization_id = ? AND unit_id = ? AND kind <> 'support'", scope),
    db.execute<Array<RowDataPacket & { processId: string; total: number }>>("SELECT process_id AS processId, COUNT(*) AS total FROM law_process_people WHERE organization_id = ? AND unit_id = ? AND role_code = 'defendant' GROUP BY process_id", scope),
    db.execute<Array<RowDataPacket & { processId: string; kind: LawCustodySignalKind; key: string }>>('SELECT process_id AS processId, signal_kind AS kind, movement_key AS `key` FROM law_custody_signal_reviews WHERE organization_id = ? AND unit_id = ?', scope),
  ]);
  const totals = new Map(defendants.map((row) => [row.processId, Number(row.total)]));
  for (const { processId, entries } of candidates) {
    const family = descendantsOf(processId, links);
    const signal = custodySignalOf(entries, {
      custodies: custodies.filter((custody) => custody.processId === processId || family.has(custody.processId)),
      defendants: totals.get(processId) ?? 0, reviewed: new Map(reviews.filter((review) => review.processId === processId).map((review) => [review.kind, review.key])),
    }, today, zone);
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
