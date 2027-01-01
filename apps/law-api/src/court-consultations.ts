import { createHash, randomUUID } from 'node:crypto';
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { isValidCnjNumber, LAW_RECESS_CLASS_CODE, type LawCourtConsultation, type LawCourtConsultationList, type LawCourtEntry,
  type LawCourtSourceCode } from '@fokus/contracts';
import type { LawSession } from '@fokus/auth';
import type { LawRole } from './authorization.js';
import { registerDomainErrors, type DomainErrorMapping } from './http-errors.js';
import { isCustodyEntry } from './custody-signals.js';
import { isJudgeAct, loadMovementTree, pauseOf, type MovementTree } from './idle-processes.js';
import { lawContext } from './permission-gate.js';
import { competenceForClass, knownCompetence, unitActiveCompetences } from './process-competence.js';
import { formatCnjNumber, ProcessService } from './processes.js';
import { recountProcessDeadlines } from './unit-calendar.js';
import { knownActs, matchingAct, SectorMoveService, type Citation } from './sector-moves.js';
import { DEFAULT_UNIT_TIME_ZONE, safeTimeZone, unitTimeZones } from './unit-time-zone.js';
import { recordAudit } from './audit-log.js';
import { emit } from './domain-events.js';

/** Mesmo formato de `IntegrationRefreshPolicy` em integrations.ts (REI-861); tipado aqui para não acoplar rotas. */
export type CourtRefreshPolicy = { enabled: boolean; maxAgeHours: number; workerIntervalMs: number };

export class CourtProcessNotFoundError extends Error {}
export class CourtConsultationUnavailableError extends Error {}
export class CourtConsultationRestrictedError extends Error {}

/** An external base. No implementation is registered until credentials and authorization exist. */
export interface CourtSource {
  readonly code: LawCourtSourceCode;
  /** Prazo próprio da fonte, quando ela costuma demorar mais que o prazo comum. */
  readonly timeoutMs?: number;
  /** `court`: tribunal informado nos dados da unidade, que escolhe a base no DataJud. `zone`: fuso em que a hora da fonte é lida. */
  consult(cnjDigits: string, signal: AbortSignal, court?: string | null, zone?: string): Promise<readonly LawCourtEntry[]>;
  /** Andamentos com a classe e os assuntos numa só resposta, quando a fonte traz tudo junto. A rotina a prefere a `consult`. */
  read?(cnjDigits: string, signal: AbortSignal, court?: string | null, zone?: string): Promise<{ entries: readonly LawCourtEntry[]; description: CourtDescription | null }>;
  /** Classe e assuntos com código, quando a fonte os informa. Null quando a fonte não achou o processo. */
  describe?(cnjDigits: string, signal: AbortSignal, court?: string | null): Promise<CourtDescription | null>;
}

export type CourtDescription = {
  class: { code: number; name: string | null } | null;
  subjects: Array<{ code: number; name: string | null }>;
};

export type CourtOptions = { timeoutMs: number; maxAttempts: number; retryBaseMs: number; staleClaimMs: number };
const defaults: CourtOptions = { timeoutMs: 15_000, maxAttempts: 5, retryBaseMs: 60_000, staleClaimMs: 10 * 60_000 };
const MAX_ENTRIES = 200;
/** No cadastro alguém espera a resposta para preencher classe e assuntos à mão: não passa disto. */
const PREVIEW_TIMEOUT_MS = 30_000;

export type CourtFailureReason = NonNullable<LawCourtConsultation['failure']>['reason'];

/** Classifies why a source did not answer, from the error the source or the timer raised. Never claims the process is missing. */
export function classifyCourtFailure(error: unknown): CourtFailureReason {
  const message = error instanceof Error ? error.message : '';
  if (message === 'timeout') return 'timeout';
  if (/answered 429\b/.test(message)) return 'rate_limited';
  if (/answered [45]\d\d\b/.test(message)) return 'upstream_error';
  if (/sem (hits|items)/.test(message) || error instanceof SyntaxError) return 'invalid_response';
  return 'network';
}

const failureText: Record<CourtFailureReason, string> = {
  rate_limited: 'A fonte limitou o uso (HTTP 429).',
  timeout: 'A fonte demorou demais para responder.',
  upstream_error: 'A fonte está indisponível no momento.',
  invalid_response: 'A fonte respondeu em formato inesperado.',
  network: 'Não foi possível alcançar a fonte.',
};
/** Hora da próxima tentativa no relógio da unidade (REI-836). */
const hourIn = (instant: string, zone: string) =>
  new Intl.DateTimeFormat('pt-BR', { timeZone: safeTimeZone(zone), hour: '2-digit', minute: '2-digit' }).format(new Date(instant));

export const courtNotice = (status: LawCourtConsultation['status'], consulted: boolean, empty: boolean,
  failure: LawCourtConsultation['failure'] = null, zone: string = DEFAULT_UNIT_TIME_ZONE): string => {
  if (failure && status !== 'done') {
    const retry = status === 'failed' || !failure.nextAttemptAt
      ? 'As tentativas automáticas se esgotaram; peça uma nova consulta.'
      : `Nova tentativa automática às ${hourIn(failure.nextAttemptAt, zone)}.`;
    return `${failureText[failure.reason]} ${retry} Falha da fonte não significa que o processo não exista.`
      + (consulted ? ' Os dados exibidos são da última consulta que funcionou.' : '');
  }
  if (status === 'failed') return 'A consulta não respondeu. Os dados exibidos podem estar incompletos ou desatualizados.';
  if (!consulted) return 'Consulta aguardando resposta.';
  return empty
    ? 'A consulta não retornou resultado. Isso não significa que não existam movimentações ou publicações.'
    : 'Resultado da fonte na data indicada. Pode haver movimentações ou publicações ainda não disponíveis.';
};

const fingerprint = (entries: readonly LawCourtEntry[]): string => createHash('sha256')
  .update(JSON.stringify(entries.map((entry) => [entry.date, entry.title]).sort())).digest('hex');

/** Primeira resposta com registros, ou mudança em relação à anterior, marca novidade (REI-621). */
export function consultationHasNews(previousHash: string | null, nextHash: string, entryCount: number): boolean {
  return entryCount > 0 && (previousHash === null || previousHash !== nextHash);
}

/** Ordem no tempo: o dia do tribunal e, dentro dele, o instante. O que não tem hora vem antes dos que têm. */
export const moment = (entry: Pick<LawCourtEntry, 'at' | 'date'>): string => (entry.at ? `${entry.date ?? entry.at.slice(0, 10)}T${entry.at}` : entry.date ?? '');
/** Compara a hora só quando os dois a têm; sem data, não há como dizer que é anterior. */
const isEarlier = (one: string, other: string): boolean => {
  const size = one.length > 10 && other.length > 10 ? undefined : 10;
  return one !== '' && one.slice(0, size) < other.slice(0, size);
};

/** O código do CNJ vai junto quando a fonte o informa: ele diz o ato sem depender do texto. */
const citation = (entry: LawCourtEntry): Citation => (entry.code ? { title: entry.title, code: entry.code } : entry.title);

/**
 * Títulos dos andamentos novos, do mais recente para o mais antigo: a fonte não garante a ordem, e o ato mais recente decide o setor.
 * Um andamento atrasado, anterior a um ato que já era conhecido, não desfaz a movimentação desse ato (REI-932).
 */
export function movementTitles(entries: readonly LawCourtEntry[], isNew: (entry: LawCourtEntry) => boolean, acts: Parameters<typeof matchingAct>[1]): Citation[] {
  const lastKnown = entries.filter((entry) => !isNew(entry) && matchingAct([citation(entry)], acts)).map(moment).sort().at(-1) ?? '';
  return entries.filter((entry) => isNew(entry) && !isEarlier(moment(entry), lastKnown))
    .sort((one, other) => moment(other).localeCompare(moment(one))).map(citation);
}

/** Os `max` andamentos mais recentes, na ordem em que a fonte os deu: a fonte não garante a ordem, e um corte simples perderia os últimos. */
export function newestEntries(entries: readonly LawCourtEntry[], max: number): LawCourtEntry[] {
  if (entries.length <= max) return [...entries];
  const kept = new Set(entries.map((_, index) => index).sort((a, b) => moment(entries[b]!).localeCompare(moment(entries[a]!)) || a - b).slice(0, max));
  return entries.filter((_, index) => kept.has(index));
}

/**
 * O que fica guardado: os `max` mais recentes e, quando nenhum deles é ato do juiz ou andamento de pausa (suspensão, arquivamento, recurso
 * ou a volta deles), o mais recente de cada um que ficaria de fora. Sem isso, o processo com muitos andamentos de cartório pareceria
 * parado há menos tempo, e o suspenso voltaria a contar (revisão do PR 869, 28/12/2026). São no máximo quatro andamentos além do limite.
 */
export function entriesToKeep(entries: readonly LawCourtEntry[], max: number, tree: MovementTree): LawCourtEntry[] {
  if (entries.length <= max) return [...entries];
  const order = entries.map((_, index) => index).sort((a, b) => moment(entries[b]!).localeCompare(moment(entries[a]!)) || a - b);
  const newest = order.slice(0, max);
  const kept = new Set(newest);
  const kinds: Array<(entry: LawCourtEntry) => boolean> = [(entry) => isJudgeAct(entry, tree), (entry) => pauseOf(entry, tree) !== undefined,
    // A prisão e a soltura mais recentes, para o aviso de prisão sem registro (01/01/2027).
    (entry) => isCustodyEntry(entry, 'arrest'), (entry) => isCustodyEntry(entry, 'release')];
  // Cada âncora é escolhida olhando só os mais recentes: a suspensão guardada como ato do juiz não dispensa o levantamento posterior a ela.
  for (const matches of kinds) {
    if (newest.some((index) => matches(entries[index]!))) continue;
    const anchor = order.slice(max).find((index) => matches(entries[index]!));
    if (anchor !== undefined) kept.add(anchor);
  }
  return entries.filter((_, index) => kept.has(index));
}

/** Folga para o atraso da fonte: um andamento pode aparecer dias depois da própria data. */
const LATE_ENTRY_DAYS = 15;

/**
 * O andamento novo conta como movimentação? Num resultado cortado no limite, o que não estava guardado pode ser só antigo:
 * vale apenas o que tem data próxima da consulta anterior em diante. Abaixo do limite, tudo que é novo vale.
 */
export function isFreshEntry(entry: LawCourtEntry, truncated: boolean, lastConsultedAt: Date | null): boolean {
  if (!truncated || !lastConsultedAt || !entry.date) return true;
  return entry.date >= new Date(lastConsultedAt.getTime() - LATE_ENTRY_DAYS * 86_400_000).toISOString().slice(0, 10);
}

function previousEntryKeys(raw: unknown): string[] {
  let value: unknown = raw;
  if (typeof raw === 'string') { try { value = JSON.parse(raw); } catch { return []; } }
  return Array.isArray(value) ? value.filter((entry): entry is { date: string; title: string } => Boolean(entry) && typeof entry.title === 'string')
    .map((entry) => `${entry.date}|${entry.title}`) : [];
}

type Claimed = RowDataPacket & {
  organizationId: string; unitId: string; processId: string; source: LawCourtSourceCode; attempts: number; cnjDigits: string; court: string | null;
  resultHash: string | null; confidentialityLevel: number; resultEntries: unknown;
  requestedByIssuer?: string | null; requestedBySubject?: string | null;
};
type Locked = RowDataPacket & { resultEntries: unknown; resultHash: string | null; lastConsultedAt: Date | null; movementStatus: string; movementTitles: unknown; issuer: string; subject: string };
/** `position` dos assuntos é um byte; a tabela do CNJ não chega perto disso num processo. */
const MAX_SUBJECTS = 50;

/**
 * Classe e assuntos que faltam no processo, com o que a fonte informou. O que a unidade já gravou não muda, e um processo
 * que ficou sigiloso durante a consulta não é tocado. A auditoria diz que a origem foi a fonte.
 */
async function fillMissingDetails(connection: PoolConnection, scope: { organizationId: string; unitId: string }, processId: string,
  description: CourtDescription, requester: { issuer: string; subject: string }, source: LawCourtSourceCode): Promise<void> {
  const ids = [scope.organizationId, scope.unitId, processId];
  const [rows] = await connection.execute<Array<RowDataPacket & { className: string | null; classCode: number | null; competence: string | null; subjects: number }>>(`
    SELECT class_name AS className, class_code AS classCode, competence_code AS competence, (SELECT COUNT(*) FROM law_process_subjects AS s
        WHERE s.organization_id = p.organization_id AND s.unit_id = p.unit_id AND s.process_id = p.process_id) AS subjects
    FROM law_processes AS p WHERE organization_id = ? AND unit_id = ? AND process_id = ? AND confidentiality_level = 0 FOR UPDATE`, ids);
  const stored = rows[0];
  if (!stored) return;
  const nameOf = (item: { code: number; name: string | null }) => (item.name ?? `Código ${item.code}`).slice(0, 255);
  const changed: string[] = [];
  const found = description.class;
  if (found && !stored.className && stored.classCode === null) {
    // A classe que chega depois do cadastro sugere a competência que ainda faltava. A já definida não muda.
    const competence = knownCompetence(stored.competence) ?? await competenceForClass(connection, await unitActiveCompetences(connection, scope), found.code);
    await connection.execute('UPDATE law_processes SET class_name = ?, class_code = ?, competence_code = ? WHERE organization_id = ? AND unit_id = ? AND process_id = ?',
      [nameOf(found), found.code, competence, ...ids]);
    changed.push('className');
    if (competence !== knownCompetence(stored.competence)) changed.push('competence');
  }
  // Assuntos com o mesmo nome valem uma vez só, como no cadastro.
  const subjects = description.subjects.filter((item, index, all) => all.findIndex((other) => nameOf(other) === nameOf(item)) === index).slice(0, MAX_SUBJECTS);
  if (subjects.length && Number(stored.subjects) === 0) {
    for (const [index, item] of subjects.entries()) {
      await connection.execute(`INSERT INTO law_process_subjects (organization_id, unit_id, process_id, position, subject_name, subject_code)
        VALUES (?, ?, ?, ?, ?, ?)`, [...ids, index + 1, nameOf(item), item.code]);
    }
    changed.push('subjects');
  }
  if (!changed.length) return;
  await recordAudit(connection, { ...scope, ...requester }, { action: 'process.updated', resourceType: 'process', resourceId: processId, data: { changed, source },
    ...(changed.includes('className') ? { before: { className: null }, after: { className: nameOf(found!) } } : {}) });
}

type PendingMovement = RowDataPacket & {
  organizationId: string; unitId: string; processId: string; source: LawCourtSourceCode; titles: unknown; movementKey: string; attempts: number;
  issuer: string; subject: string;
};

function readTitles(raw: unknown): Citation[] {
  let value: unknown = raw;
  if (typeof raw === 'string') { try { value = JSON.parse(raw); } catch { return []; } }
  return Array.isArray(value) ? value.filter((item): item is Citation => typeof item === 'string'
    || (typeof item?.title === 'string' && Number.isInteger(item.code))) : [];
}

/** Causa de uma falha da movimentação, curta o bastante para a coluna e sem dado do processo. */
export function classifyMovementFailure(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' && /^[A-Z0-9_]+$/.test(code) ? code.slice(0, 24) : 'unexpected';
}

/**
 * Processo ativo para a nova consulta periódica (REI-843): sem sigilo e sem situação de arquivado ou baixado. Processo com
 * sigilo maior que 0 não é enviado a base externa (decisão registrada em engineering-practices, "Ficha 360 e integrações").
 */
const ACTIVE_FOR_REFRESH = `p.confidentiality_level = 0
  AND (p.manual_situation IS NULL OR (LOWER(p.manual_situation) NOT LIKE '%arquiv%' AND LOWER(p.manual_situation) NOT LIKE '%baixad%'))`;

export type CourtQueueStatus = {
  available: boolean;
  sources: LawCourtSourceCode[];
  counts: Array<{ source: LawCourtSourceCode; status: LawCourtConsultation['status']; total: number }>;
  failures: Array<{ reason: CourtFailureReason; total: number }>;
  failed: Array<{ cnj: string; source: LawCourtSourceCode; reason: CourtFailureReason | null; attempts: number; requestedAt: string | null }>;
  oldestPendingAt: string | null;
  /** Processos com sigilo maior que 0: nunca vão à fonte externa. */
  restrictedProcesses: number;
};

const NO_REFRESH: CourtRefreshPolicy = { enabled: false, maxAgeHours: 0, workerIntervalMs: 0 };

export class CourtConsultationService {
  private readonly processes: ProcessService;
  private readonly options: CourtOptions;
  private refresh: CourtRefreshPolicy;

  constructor(private readonly pool: Pool, private readonly sources: readonly CourtSource[] = [],
    options: Partial<CourtOptions> = {}, private readonly moves: SectorMoveService = new SectorMoveService(pool),
    refresh: CourtRefreshPolicy = NO_REFRESH) {
    this.processes = new ProcessService(pool);
    this.options = { ...defaults, ...options };
    this.refresh = refresh;
  }

  /** Política de nova consulta (REI-861): a ficha do processo espelha o texto de Integrações. */
  setRefreshPolicy(refresh: CourtRefreshPolicy): void {
    this.refresh = refresh;
  }

  /**
   * Consulta prévia (sem processo cadastrado): primeira fonte que sabe descrever e responde (REI-863).
   * Falha ou ausência vira `null` (não é inexistência); o cadastro segue manual.
   */
  async describe(cnjDigits: string, scope?: { organizationId: string; unitId: string }): Promise<{ description: CourtDescription; source: LawCourtSourceCode } | null> {
    if (!this.canDescribe) return null;
    const court = scope ? await this.unitCourt(scope) : null;
    for (const source of this.sources) {
      if (!source.describe) continue;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), Math.min(source.timeoutMs ?? this.options.timeoutMs, PREVIEW_TIMEOUT_MS));
      try {
        const found = await source.describe(cnjDigits, controller.signal, court);
        if (found) return { description: found, source: source.code };
      } catch { /* sem resposta não é inexistência: o cadastro segue manual */ } finally { clearTimeout(timer); }
    }
    return null;
  }

  private async unitCourt(scope: { organizationId: string; unitId: string }): Promise<string | null> {
    const [rows] = await this.pool.execute<Array<RowDataPacket & { court: string | null }>>(
      'SELECT court_name AS court FROM law_unit_profile WHERE organization_id = ? AND unit_id = ?', [scope.organizationId, scope.unitId]);
    return rows[0]?.court ?? null;
  }

  get canDescribe(): boolean { return this.sources.some((source) => source.describe); }

  private async readable(session: LawSession, role: LawRole, cnj: string) {
    const process = await this.processes.findByCnj(session, role, cnj);
    if (!process) throw new CourtProcessNotFoundError();
    return process;
  }

  async list(session: LawSession, role: LawRole, cnj: string): Promise<LawCourtConsultationList> {
    const process = await this.readable(session, role, cnj);
    const [rows] = await this.pool.execute<Array<RowDataPacket & {
      source: LawCourtSourceCode; status: LawCourtConsultation['status']; consultedAt: Date | null; news: number;
      entries: LawCourtEntry[] | null; lastError: CourtFailureReason | null; nextAttemptAt: Date | null;
    }>>(`SELECT source, status, consulted_at AS consultedAt, has_news AS news, result_entries AS entries,
        last_error AS lastError, next_attempt_at AS nextAttemptAt
      FROM law_court_consultations WHERE organization_id = ? AND unit_id = ? AND process_id = ? ORDER BY source`,
    [session.tenant.organizationId, session.tenant.unitId, process.id]);
    const zone = await unitTimeZones(this.pool).zoneOf(session.tenant);
    return {
      available: this.sources.length > 0 && process.confidentialityLevel === 0,
      refresh: this.refresh,
      consultations: rows.map((row) => {
        const failure = row.lastError && row.status !== 'done'
          ? { reason: row.lastError, nextAttemptAt: row.status === 'failed' ? null : row.nextAttemptAt?.toISOString() ?? null } : null;
        return {
          source: row.source, status: row.status, consultedAt: row.consultedAt?.toISOString() ?? null, news: Boolean(row.news),
          entries: row.entries ?? [], failure, notice: courtNotice(row.status, Boolean(row.consultedAt), !row.entries?.length, failure, zone),
        };
      }),
    };
  }

  /** Queues the consultation and returns at once. The answer arrives in the background. */
  async request(session: LawSession, role: LawRole, cnj: string): Promise<void> {
    const process = await this.readable(session, role, cnj);
    // A restricted process number is not sent to an external base without a decision about it.
    if (process.confidentialityLevel > 0) throw new CourtConsultationRestrictedError();
    if (!this.sources.length) throw new CourtConsultationUnavailableError();
    // A fila e a auditoria do pedido entram juntas, ou nenhuma entra.
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      for (const source of this.sources) {
        await connection.execute(`INSERT INTO law_court_consultations
          (organization_id, unit_id, process_id, source, requested_by_issuer, requested_by_subject)
          VALUES (?, ?, ?, ?, ?, ?)
          ON DUPLICATE KEY UPDATE attempts = IF(status IN ('done', 'failed'), 0, attempts),
            next_attempt_at = IF(status IN ('done', 'failed'), CURRENT_TIMESTAMP(3), next_attempt_at),
            requested_at = CURRENT_TIMESTAMP(3), status = IF(status IN ('done', 'failed'), 'pending', status)`,
        [session.tenant.organizationId, session.tenant.unitId, process.id, source.code, session.issuer, session.subject]);
      }
      await recordAudit(connection, session, { action: 'process.consultation.requested', resourceType: 'process', resourceId: process.id, data: { sources: this.sources.map((source) => source.code) } });
      await connection.commit();
    } catch (error) { await connection.rollback(); throw error; } finally { connection.release(); }
  }

  async markSeen(session: LawSession, role: LawRole, cnj: string): Promise<void> {
    const process = await this.readable(session, role, cnj);
    await this.pool.execute(`UPDATE law_court_consultations SET has_news = FALSE
      WHERE organization_id = ? AND unit_id = ? AND process_id = ?`,
    [session.tenant.organizationId, session.tenant.unitId, process.id]);
  }

  /**
   * Nova consulta periódica (REI-843): põe de volta na fila as consultas de processos ativos cuja última resposta tem mais
   * de `maxAgeMs` e as que esgotaram as tentativas há mais desse tempo. Até `limit` por vez, as mais antigas primeiro, para
   * não sobrepor a fila (REI-828): o worker drena 10 por ciclo. Uma consulta já pendente ou em execução não é tocada.
   */
  async scheduleRefresh(now = new Date(), maxAgeMs = 24 * 60 * 60 * 1000, limit = 200): Promise<number> {
    if (!this.sources.length || maxAgeMs <= 0) return 0;
    const codes = this.sources.map((source) => source.code);
    const cutoff = new Date(now.getTime() - maxAgeMs);
    const [due] = await this.pool.execute<Array<RowDataPacket & { organizationId: string; unitId: string; processId: string; source: LawCourtSourceCode }>>(`
      SELECT c.organization_id AS organizationId, c.unit_id AS unitId, c.process_id AS processId, c.source
      FROM law_court_consultations AS c JOIN law_processes AS p ON p.organization_id = c.organization_id
        AND p.unit_id = c.unit_id AND p.process_id = c.process_id
      WHERE c.source IN (${codes.map(() => '?').join(', ')}) AND ${ACTIVE_FOR_REFRESH}
        AND ((c.status = 'done' AND c.consulted_at < ?) OR (c.status = 'failed' AND c.requested_at < ?))
      ORDER BY COALESCE(c.consulted_at, c.requested_at) LIMIT ${Math.max(1, Math.min(1000, Math.trunc(limit)))}`, [...codes, cutoff, cutoff]);
    let queued = 0;
    for (const row of due) {
      const [result] = await this.pool.execute(`UPDATE law_court_consultations SET status = 'pending', attempts = 0, next_attempt_at = ?, requested_at = ?
        WHERE organization_id = ? AND unit_id = ? AND process_id = ? AND source = ? AND status IN ('done', 'failed')`,
      [now, now, row.organizationId, row.unitId, row.processId, row.source]);
      queued += Number((result as { affectedRows?: number }).affectedRows ?? 0);
    }
    return queued;
  }

  /** Estado da fila da unidade para Sistema › Integrações (REI-843). Só lista processos sem sigilo. */
  async queueStatus(session: LawSession): Promise<CourtQueueStatus> {
    const tenant = [session.tenant.organizationId, session.tenant.unitId];
    const [counts] = await this.pool.execute<RowDataPacket[]>(`SELECT source, status, COUNT(*) AS total FROM law_court_consultations
      WHERE organization_id = ? AND unit_id = ? GROUP BY source, status ORDER BY source, status`, tenant);
    const [failures] = await this.pool.execute<RowDataPacket[]>(`SELECT last_error AS reason, COUNT(*) AS total FROM law_court_consultations
      WHERE organization_id = ? AND unit_id = ? AND status IN ('pending', 'failed') AND last_error IS NOT NULL GROUP BY last_error ORDER BY total DESC`, tenant);
    const [failed] = await this.pool.execute<RowDataPacket[]>(`SELECT p.cnj_digits AS cnjDigits, c.source, c.last_error AS reason, c.attempts, c.requested_at AS requestedAt
      FROM law_court_consultations AS c JOIN law_processes AS p ON p.organization_id = c.organization_id AND p.unit_id = c.unit_id AND p.process_id = c.process_id
      WHERE c.organization_id = ? AND c.unit_id = ? AND c.status = 'failed' AND p.confidentiality_level = 0
      ORDER BY c.requested_at DESC LIMIT 20`, tenant);
    const [oldest] = await this.pool.execute<RowDataPacket[]>(`SELECT MIN(next_attempt_at) AS at FROM law_court_consultations
      WHERE organization_id = ? AND unit_id = ? AND status = 'pending'`, tenant);
    const [restricted] = await this.pool.execute<RowDataPacket[]>(`SELECT COUNT(*) AS total FROM law_processes
      WHERE organization_id = ? AND unit_id = ? AND confidentiality_level > 0`, tenant);
    const iso = (value: unknown) => (value ? new Date(value as string).toISOString() : null);
    return {
      available: this.sources.length > 0,
      sources: this.sources.map((source) => source.code),
      counts: counts.map((row) => ({ source: row.source, status: row.status, total: Number(row.total) })),
      failures: failures.map((row) => ({ reason: row.reason, total: Number(row.total) })),
      failed: failed.map((row) => ({ cnj: formatCnjNumber(String(row.cnjDigits)), source: row.source, reason: row.reason ?? null, attempts: Number(row.attempts), requestedAt: iso(row.requestedAt) })),
      oldestPendingAt: iso(oldest[0]?.at),
      restrictedProcesses: Number(restricted[0]?.total ?? 0),
    };
  }

  /** Reprocessa em lote as consultas da unidade que esgotaram as tentativas (REI-843). Auditado com a contagem. */
  async retryFailed(session: LawSession, now = new Date()): Promise<number> {
    if (!this.sources.length) throw new CourtConsultationUnavailableError();
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const [result] = await connection.execute(`UPDATE law_court_consultations AS c JOIN law_processes AS p ON p.organization_id = c.organization_id
          AND p.unit_id = c.unit_id AND p.process_id = c.process_id
        SET c.status = 'pending', c.attempts = 0, c.next_attempt_at = ?, c.requested_at = ?, c.requested_by_issuer = ?, c.requested_by_subject = ?
        WHERE c.organization_id = ? AND c.unit_id = ? AND c.status = 'failed' AND p.confidentiality_level = 0`,
      [now, now, session.issuer, session.subject, session.tenant.organizationId, session.tenant.unitId]);
      const retried = Number((result as { affectedRows?: number }).affectedRows ?? 0);
      await recordAudit(connection, session, { action: 'integration.consultations.retried', resourceType: 'unit', resourceId: session.tenant.unitId, data: { retried } });
      await connection.commit();
      return retried;
    } catch (error) { await connection.rollback(); throw error; } finally { connection.release(); }
  }

  /** Runs what is due, one at a time. Several workers may call it: each row is claimed before it runs. */
  async runDue(limit = 10, now = new Date()): Promise<number> {
    if (!this.sources.length) return 0;
    let done = 0;
    const codes = this.sources.map((source) => source.code);
    // Time goes by while the batch runs: claims, answers and retries are dated when they happen.
    const began = performance.now();
    const clock = () => new Date(now.getTime() + Math.round(performance.now() - began));
    while (done < limit) {
      const claimedAt = clock();
      const stale = new Date(claimedAt.getTime() - this.options.staleClaimMs);
      const token = randomUUID();
      const [claim] = await this.pool.execute(`UPDATE law_court_consultations
        SET status = 'running', claim_token = ?, claimed_at = ?
        WHERE source IN (${codes.map(() => '?').join(', ')})
          AND ((status = 'pending' AND next_attempt_at <= ?) OR (status = 'running' AND claimed_at < ?))
        ORDER BY next_attempt_at LIMIT 1`, [token, claimedAt, ...codes, now, stale]);
      if (!(claim as { affectedRows: number }).affectedRows) break;
      const [rows] = await this.pool.execute<Claimed[]>(`SELECT c.organization_id AS organizationId, c.unit_id AS unitId,
          c.process_id AS processId, c.source, c.attempts, c.result_hash AS resultHash, c.result_entries AS resultEntries, p.cnj_digits AS cnjDigits,
          p.confidentiality_level AS confidentialityLevel, u.court_name AS court, c.requested_by_issuer AS requestedByIssuer, c.requested_by_subject AS requestedBySubject
        FROM law_court_consultations AS c JOIN law_processes AS p ON p.organization_id = c.organization_id
          AND p.unit_id = c.unit_id AND p.process_id = c.process_id
        LEFT JOIN law_unit_profile AS u ON u.organization_id = c.organization_id AND u.unit_id = c.unit_id
        WHERE c.claim_token = ? LIMIT 1`, [token]);
      if (rows[0]) await this.run(rows[0], token, clock);
      done += 1;
    }
    // Movimentações pendentes de consultas anteriores (erro transitório ou worker interrompido) têm sua própria fila.
    for (let moved = 0; moved < limit && await this.applyMovement(clock, codes); moved += 1);
    return done;
  }

  private async run(row: Claimed, token: string, clock: () => Date): Promise<void> {
    const key = [row.organizationId, row.unitId, row.processId, row.source, token];
    const where = 'WHERE organization_id = ? AND unit_id = ? AND process_id = ? AND source = ? AND claim_token = ?';
    try {
      // The process may have become restricted while the request waited.
      if (row.confidentialityLevel > 0) {
        await this.pool.execute(`UPDATE law_court_consultations SET status = 'failed', claim_token = NULL ${where}`, key);
        return;
      }
      const source = this.sources.find((item) => item.code === row.source)!;
      const zone = await unitTimeZones(this.pool).zoneOf({ organizationId: row.organizationId, unitId: row.unitId });
      const signal = AbortSignal.timeout(source.timeoutMs ?? this.options.timeoutMs);
      const answer = await Promise.race([
        source.read ? source.read(row.cnjDigits, signal, row.court, zone)
          : source.consult(row.cnjDigits, signal, row.court, zone).then((list) => ({ entries: list, description: null })),
        new Promise<never>((_, reject) => signal.addEventListener('abort', () => reject(new Error('timeout')), { once: true })),
      ]);
      const entries = newestEntries(answer.entries, MAX_ENTRIES);
      // Novidade e movimentação continuam medidas nos mais recentes; o que se guarda leva também as âncoras dos processos parados.
      const stored = answer.entries.length > MAX_ENTRIES ? entriesToKeep(answer.entries, MAX_ENTRIES, await loadMovementTree(this.pool)) : entries;
      const hash = fingerprint(entries);
      const news = consultationHasNews(row.resultHash, hash, entries.length);
      const scope = { organizationId: row.organizationId, unitId: row.unitId };
      const acts = row.source === 'datajud' ? knownActs(await this.moves.listActs(scope)) : [];
      let movementKey: string | null = null;
      const connection = await this.pool.getConnection();
      try {
        await connection.beginTransaction();
        // Relê a linha travada: o que conta como andamento novo é o resultado gravado agora, não o lido no início.
        const [locked] = await connection.execute<Locked[]>(`SELECT result_entries AS resultEntries, result_hash AS resultHash, consulted_at AS lastConsultedAt,
            movement_status AS movementStatus, movement_titles AS movementTitles, requested_by_issuer AS issuer, requested_by_subject AS subject
          FROM law_court_consultations ${where} FOR UPDATE`, key);
        const current = locked[0];
        if (!current) { await connection.rollback(); return; }
        // Andamentos novos do DataJud que citam um ato da unidade levam o processo ao setor desse ato. A primeira consulta é só linha de base.
        let titles: Citation[] = [];
        if (row.source === 'datajud' && current.resultHash !== null) {
          const before = new Set(previousEntryKeys(current.resultEntries));
          titles = movementTitles(entries, (entry) => !before.has(`${entry.date}|${entry.title}`)
            && isFreshEntry(entry, entries.length >= MAX_ENTRIES, current.lastConsultedAt), acts);
        }
        // Uma movimentação ainda pendente não se perde quando chega outra resposta.
        if (current.movementStatus === 'pending') titles = [...new Map([...titles, ...readTitles(current.movementTitles)].map((item) => [JSON.stringify(item), item])).values()];
        if (titles.length) {
          movementKey = createHash('sha256').update(JSON.stringify([row.organizationId, row.unitId, row.processId, row.source, hash, titles])).digest('hex');
        }
        const movement = movementKey ? `, movement_status = 'pending', movement_titles = ?, movement_key = ?, movement_attempts = 0,
          movement_next_at = ?, movement_claim_token = NULL, movement_error = NULL` : '';
        const [updated] = await connection.execute(`UPDATE law_court_consultations SET status = 'done', claim_token = NULL, attempts = 0,
          consulted_at = ?, result_entries = ?, result_hash = ?, has_news = has_news OR ?, last_error = NULL${movement} ${where}`,
        [clock(), JSON.stringify(stored), hash, news ? 1 : 0, ...(movementKey ? [JSON.stringify(titles), movementKey, clock()] : []), ...key]);
        if ((updated as { affectedRows: number }).affectedRows !== 1) { await connection.rollback(); return; }
        await recordAudit(connection, { organizationId: scope.organizationId, unitId: scope.unitId, issuer: current.issuer, subject: current.subject }, { action: 'process.consultation.completed', resourceType: 'process', resourceId: row.processId, data: { source: row.source, entries: entries.length, news, movement: movementKey ? 'pending' : 'none' } });
        if (answer.description) {
          await fillMissingDetails(connection, scope, row.processId, answer.description, { issuer: current.issuer, subject: current.subject }, row.source);
        }
        await connection.commit();
      } catch (error) { await connection.rollback(); throw error; } finally { connection.release(); }
      // A classe das medidas protetivas faz o prazo correr no recesso (CPP, art. 798-A, II): as tarefas já abertas são recontadas.
      if (answer.description?.class?.code === LAW_RECESS_CLASS_CODE) await recountProcessDeadlines(this.pool, { organizationId: row.organizationId, unitId: row.unitId }, [row.processId]);
      // A movimentação já está gravada como pendente: se esta tentativa falhar no meio, a fila a retoma quando a reserva vencer.
      if (movementKey) await this.applyMovement(clock, [row.source], [row.organizationId, row.unitId, row.processId]).catch(() => undefined);
    } catch (error) {
      // The earlier result stays: a failure says nothing about the process. Only its cause is recorded.
      const attempts = row.attempts + 1;
      const next = new Date(clock().getTime() + this.options.retryBaseMs * 2 ** (attempts - 1));
      await this.pool.execute(`UPDATE law_court_consultations SET status = ?, claim_token = NULL, attempts = ?,
        next_attempt_at = ?, last_error = ? ${where}`,
      [attempts >= this.options.maxAttempts ? 'failed' : 'pending', attempts, next, classifyCourtFailure(error), ...key]);
      // Esgotadas as tentativas, quem pediu a consulta recebe o aviso (REI-840). Um erro aqui não muda o resultado da consulta.
      if (attempts >= this.options.maxAttempts && row.requestedByIssuer && row.requestedBySubject) {
        await emit(this.pool, { type: 'consultation_failed', organizationId: row.organizationId, unitId: row.unitId,
          recipients: [{ issuer: row.requestedByIssuer, subject: row.requestedBySubject }], processId: row.processId, link: '/processos',
          title: 'Uma consulta ao tribunal não respondeu depois de todas as tentativas.', dedupeKey: `consultation:${row.processId}:${row.source}:${token}` })
          .catch(() => undefined);
      }
    }
  }

  /**
   * Aplica uma movimentação pendente, se houver uma vencida. Retorna se pegou alguma. A chave de idempotência garante que o processo
   * mude de setor uma única vez, mesmo depois de erro transitório ou de duas execuções ao mesmo tempo. Falha fica auditada.
   */
  private async applyMovement(clock: () => Date, codes: readonly LawCourtSourceCode[], only?: readonly [string, string, string]): Promise<boolean> {
    const claimedAt = clock();
    // O prazo da reserva fica em movement_next_at: se o worker cair, a movimentação volta à fila sozinha.
    const lease = new Date(claimedAt.getTime() + this.options.staleClaimMs);
    const token = randomUUID();
    const target = only ? ' AND organization_id = ? AND unit_id = ? AND process_id = ?' : '';
    const [claim] = await this.pool.execute(`UPDATE law_court_consultations SET movement_claim_token = ?, movement_next_at = ?
      WHERE source IN (${codes.map(() => '?').join(', ')}) AND movement_status = 'pending' AND movement_next_at <= ?${target}
      ORDER BY movement_next_at LIMIT 1`, [token, lease, ...codes, claimedAt, ...(only ?? [])]);
    if (!(claim as { affectedRows: number }).affectedRows) return false;
    const [rows] = await this.pool.execute<PendingMovement[]>(`SELECT organization_id AS organizationId, unit_id AS unitId, process_id AS processId,
        source, movement_titles AS titles, movement_key AS movementKey, movement_attempts AS attempts,
        requested_by_issuer AS issuer, requested_by_subject AS subject
      FROM law_court_consultations WHERE movement_claim_token = ? LIMIT 1`, [token]);
    const row = rows[0];
    if (!row) return true;
    const scope = { organizationId: row.organizationId, unitId: row.unitId };
    const where = 'WHERE organization_id = ? AND unit_id = ? AND process_id = ? AND source = ? AND movement_claim_token = ?';
    const key = [row.organizationId, row.unitId, row.processId, row.source, token];
    let outcome: 'applied' | 'skipped' | 'failed' | 'pending';
    let failure: string | null = null;
    let attempts = row.attempts;
    try {
      outcome = await this.moves.applyActs(scope, row.processId, readTitles(row.titles), 'datajud', row.movementKey) ? 'applied' : 'skipped';
    } catch (error) {
      attempts += 1;
      failure = classifyMovementFailure(error);
      outcome = attempts >= this.options.maxAttempts ? 'failed' : 'pending';
    }
    const next = new Date(clock().getTime() + this.options.retryBaseMs * 2 ** Math.max(0, attempts - 1));
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const [updated] = await connection.execute(`UPDATE law_court_consultations SET movement_status = ?, movement_attempts = ?, movement_next_at = ?,
        movement_claim_token = NULL, movement_error = ? ${where}`, [outcome, attempts, outcome === 'pending' ? next : null, failure, ...key]);
      // Só o resultado final vai à auditoria; uma nova tentativa fica no status da consulta.
      if ((updated as { affectedRows: number }).affectedRows === 1 && outcome !== 'pending') {
        await recordAudit(connection, { organizationId: scope.organizationId, unitId: scope.unitId, issuer: row.issuer, subject: row.subject }, { action: 'process.consultation.movement', resourceType: 'process', resourceId: row.processId, data: { source: row.source, outcome, attempts, failure } });
      }
      await connection.commit();
    } catch (error) { await connection.rollback(); throw error; } finally { connection.release(); }
    return true;
  }
}

const cnjParams = {
  type: 'object', additionalProperties: false, required: ['cnj'], properties: { cnj: { type: 'string', minLength: 1, maxLength: 25 } },
} as const;

export const courtConsultationErrors: readonly DomainErrorMapping[] = [
  [CourtProcessNotFoundError, 404, 'process_not_found'],
  [CourtConsultationRestrictedError, 409, 'court_consultation_restricted'],
  [CourtConsultationUnavailableError, 409, 'court_consultation_unavailable'],
];

export function registerCourtConsultationRoutes(app: FastifyInstance, pool: Pool,
  service = new CourtConsultationService(pool)): void {
  registerDomainErrors(app, courtConsultationErrors);
  const handle = async <T>(request: FastifyRequest<{ Params: { cnj: string } }>, reply: FastifyReply,
    action: (session: LawSession, role: LawRole, cnj: string) => Promise<T>) => {
    const { session, authorization } = lawContext(request);
    if (!isValidCnjNumber(request.params.cnj)) return reply.code(422).send({ error: 'invalid_cnj' });
    const result = await action(session, authorization.role, request.params.cnj);
    return result === undefined ? reply.code(202).send() : reply.send(result);
  };
  type Route = { Params: { cnj: string } };
  app.get<Route>('/processes/:cnj/consultations', { schema: { params: cnjParams }, config: { permission: 'process.read' } },
    (request, reply) => handle(request, reply, (session, role, cnj) => service.list(session, role, cnj)));
  app.post<Route>('/processes/:cnj/consultations', { schema: { params: cnjParams }, config: { permission: 'process.read' } },
    (request, reply) => handle(request, reply, (session, role, cnj) => service.request(session, role, cnj)));
  app.post<Route>('/processes/:cnj/consultations/seen', { schema: { params: cnjParams }, config: { permission: 'process.read' } },
    (request, reply) => handle(request, reply, (session, role, cnj) => service.markSeen(session, role, cnj)));
}
