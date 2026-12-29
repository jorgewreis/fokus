import { createHash, randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import type { LawSession } from '@fokus/auth';
import { lawPenalDecisionSchema, lawPenalWatchCheckSchema, lawPenalWatchSchema, type LawPenalChange, type LawPenalChangeKind, type LawPenalDecision, type LawPenaltyKind, type LawPenalWatch } from '@fokus/contracts';
import { recordAudit } from './audit-log.js';
import { hasLawPermission } from './authorization.js';
import { registerDomainErrors, type DomainErrorMapping } from './http-errors.js';
import { findProvision, PENAL_LAWS, type PenalLawCode, type PenalProvision } from './penal-catalog.js';
import { unitCatalog, type ConfirmedVersion, type UnitCatalog } from './penal-overrides.js';
import { articleOf, articlesOf, decodePage, penaltyIn, penaltyOf, provisionsByArticle, type LawText, type TextPenalty } from './penal-text.js';
import { lawContext } from './permission-gate.js';
import { lockOrganizationUnit } from './production-policy-lock.js';

/**
 * Acompanhamento das leis penais (Jorge, 28/12/2026). Uma vez por dia o sistema lê cada lei no Planalto e compara os artigos do catálogo com
 * a leitura anterior. Mudou, propõe a pena nova já preenchida; a chefia ou a magistrada confirma uma vez, com o início de vigência, e a
 * prescrição de todos os processos da unidade passa a usá-la, porque a conta é feita na leitura.
 *
 * Nada muda sem confirmação: a página pode sair do ar, trocar de formato ou trazer texto ainda em vacância.
 */
export type SourceCode = PenalLawCode | 'hediondos';
const BASE = 'https://www.planalto.gov.br/ccivil_03';
/** A versão compilada, quando existe, traz só o texto em vigor. */
export const PENAL_SOURCES: Readonly<Record<SourceCode, { name: string; url: string; rules: readonly string[] }>> = {
  // Regras do cálculo: tentativa, lei no tempo, multa e prescrição. Se mudarem, quem muda é o sistema.
  cp: { name: PENAL_LAWS.cp.name, url: `${BASE}/decreto-lei/del2848compilado.htm`, rules: ['2', '10', '11', '14', '49', '60', '107', '109', '110', '111', '112', '113', '114', '115', '116', '117', '118', '119'] },
  drogas: { name: PENAL_LAWS.drogas.name, url: PENAL_LAWS.drogas.url, rules: ['30'] },
  armas: { name: PENAL_LAWS.armas.name, url: `${BASE}/leis/2003/l10.826compilado.htm`, rules: [] },
  mpenha: { name: PENAL_LAWS.mpenha.name, url: PENAL_LAWS.mpenha.url, rules: [] },
  ctb: { name: PENAL_LAWS.ctb.name, url: `${BASE}/leis/l9503compilado.htm`, rules: [] },
  eca: { name: PENAL_LAWS.eca.name, url: `${BASE}/leis/l8069compilado.htm`, rules: [] },
  lcp: { name: PENAL_LAWS.lcp.name, url: PENAL_LAWS.lcp.url, rules: [] },
  tortura: { name: PENAL_LAWS.tortura.name, url: PENAL_LAWS.tortura.url, rules: [] },
  orcrim: { name: PENAL_LAWS.orcrim.name, url: PENAL_LAWS.orcrim.url, rules: [] },
  hediondos: { name: 'Lei dos Crimes Hediondos', url: `${BASE}/leis/l8072compilada.htm`, rules: ['1', '2'] },
};
const CODES = Object.keys(PENAL_SOURCES) as SourceCode[];
const isLaw = (code: SourceCode): code is PenalLawCode => code in PENAL_LAWS;

type Snapshot = { all: string[]; tracked: Record<string, string> };
export type DetectedChange = { article: string; kind: LawPenalChangeKind; before: string | null; after: string | null };

/** Compara sem ligar para pontuação, espaços e as notas "(Redação dada pela Lei nº ...)", que mudam sem o texto mudar. */
const essence = (text: string) => text.replace(/\((?:Reda[çc][ãa]o|Inclu[íi]d|Vide|Vig[êe]ncia|Acrescid|Renumerad|Produ[çc][ãa]o|Revogad|Promulga|Express[ãa]o|Regulamento)[^)]*\)/gi, ' ')
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9§]+/g, ' ').trim();
const fingerprintOf = (change: DetectedChange) => createHash('sha256').update(JSON.stringify([change.kind, essence(change.before ?? ''), essence(change.after ?? '')])).digest('hex');
const firstPenalty = (text: string): TextPenalty | null => text.split('\n').map(penaltyOf).find((item) => item !== null) ?? null;
const hasPenalty = (text: string) => firstPenalty(text) !== null;

/** Artigos acompanhados: os do catálogo, os das regras e os que surgiram com pena depois da primeira leitura, que também podem mudar. */
export function snapshotOf(code: SourceCode, text: LawText, previous: Snapshot | null = null): Snapshot {
  const known = new Set(previous?.all);
  const added = previous && isLaw(code) ? [...text].filter(([article, body]) => !known.has(article) && hasPenalty(body)).map(([article]) => article) : [];
  const wanted = new Set([...PENAL_SOURCES[code].rules, ...(isLaw(code) ? provisionsByArticle(code).keys() : []), ...Object.keys(previous?.tracked ?? {}), ...added]);
  return { all: [...text.keys()], tracked: Object.fromEntries([...text].filter(([article]) => wanted.has(article))) };
}

/** O que mudou entre duas leituras. Sem leitura anterior, vale o próprio catálogo: pena do texto diferente da dele já é uma mudança. */
export function detectChanges(code: SourceCode, text: LawText, previous: Snapshot | null): DetectedChange[] {
  const provisions = isLaw(code) ? provisionsByArticle(code) : new Map<string, PenalProvision[]>();
  const rules = new Set(PENAL_SOURCES[code].rules);
  const changed = (was: TextPenalty | null, now: TextPenalty | null) => now !== null && (!was || was.min !== now.min || was.max !== now.max);
  const differs = (before: string | null, after: string, list: readonly PenalProvision[]) => list.some((item) => changed(before === null ? item.versions.at(-1)! : penaltyIn(before, item.device), penaltyIn(after, item.device)));
  if (!previous) return [...provisions].flatMap(([article, list]) => { const after = text.get(article); return after && differs(null, after, list) ? [{ article, kind: 'penalty' as const, before: null, after }] : []; });
  const changes: DetectedChange[] = [];
  for (const [article, before] of Object.entries(previous.tracked)) {
    const after = text.get(article) ?? null;
    if (after !== null && essence(after) === essence(before)) continue;
    changes.push({ article, before, after, kind: rules.has(article) ? 'rule' : after !== null && (provisions.has(article) ? differs(before, after, provisions.get(article)!) : changed(firstPenalty(before), firstPenalty(after))) ? 'penalty' : 'text' });
  }
  const known = new Set(previous.all);
  if (isLaw(code)) for (const [article, after] of text) if (!known.has(article) && hasPenalty(after)) changes.push({ article, kind: 'new', before: null, after });
  return changes;
}

export type PageFetch = (url: string, init: { signal: AbortSignal; headers: Record<string, string> }) => Promise<Response>;
const TIMEOUT_MS = 30_000;
const MAX_BYTES = 12 * 1024 * 1024;
const TEXT_MAX = 16_000;
const RETRY_DELAY_MS = 3_000;
/** Entre duas leituras pedidas pela tela: evita insistir na fonte. */
const MANUAL_GAP_MS = 5 * 60_000;
const LOCK = 'fokus-law-penal-watch';
class PageError extends Error {}
/** Resposta que pode ser passageira: vale uma segunda tentativa. */
class TransientPageError extends PageError {}

/** O motivo da falha em palavras de cartório, para a tela. Nunca traz endereço interno nem a mensagem crua do erro. */
export function failureReason(error: unknown): string {
  if (error instanceof PageError) return error.message;
  const failure = error as { name?: string; code?: string; cause?: { code?: string; name?: string } } | null;
  const code = failure?.cause?.code ?? failure?.code ?? '';
  if (failure?.name === 'TimeoutError' || failure?.name === 'AbortError' || /TIMEOUT/.test(code)) return 'o Planalto não respondeu a tempo';
  if (/CERT|SELF_SIGNED|UNABLE_TO_VERIFY|ERR_TLS/.test(code)) return 'o certificado do site do Planalto não pôde ser verificado';
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return 'o endereço do Planalto não foi encontrado';
  if (['ECONNREFUSED', 'ECONNRESET', 'EHOSTUNREACH', 'ENETUNREACH', 'EPIPE', 'UND_ERR_SOCKET', 'UND_ERR_CONNECT_TIMEOUT'].includes(code)) return 'a conexão com o Planalto foi recusada ou interrompida';
  return 'fonte inacessível';
}

type SourceRow = RowDataPacket & { code: SourceCode; checkedAt: Date | null; attemptedAt: Date; failure: string | null; articles: Snapshot | string | null };
export class PenalWatchRecentError extends Error {}

export class PenalWatcher {
  constructor(private readonly pool: Pool, private readonly transport: PageFetch = (url, init) => fetch(url, init), private readonly retryDelayMs = RETRY_DELAY_MS) {}

  /**
   * Uma lei por vez, para não pesar na fonte. A falha de uma não impede a leitura das outras. Devolve quantas mudanças novas achou.
   * Só uma leitura roda por vez, em todo o sistema: a rotina diária e o pedido da tela não se atropelam. Com outra em curso, devolve zero.
   */
  async run(): Promise<number> {
    const guard = await this.pool.getConnection();
    try {
      const [locks] = await guard.query<Array<RowDataPacket & { got: number | null }>>('SELECT GET_LOCK(?, 0) AS got', [LOCK]);
      if (Number(locks[0]?.got) !== 1) return 0;
      try { return await this.readAll(); } finally { await guard.query('SELECT RELEASE_LOCK(?)', [LOCK]); }
    } finally { guard.release(); }
  }

  private async readAll(): Promise<number> {
    let found = 0; const failures: string[] = [];
    for (const code of CODES) {
      try { found += await this.check(code); } catch (error) {
        const reason = failureReason(error);
        failures.push(`${code}: ${reason}`);
        await this.pool.execute(`INSERT INTO law_penal_sources (source_code, attempted_at, failure) VALUES (?, CURRENT_TIMESTAMP(3), ?)
          ON DUPLICATE KEY UPDATE attempted_at = VALUES(attempted_at), failure = VALUES(failure)`, [code, reason.slice(0, 160)]);
      }
    }
    if (failures.length) throw new Error(`Leitura das leis penais com falha: ${failures.join('; ')}`);
    return found;
  }

  /** Leitura pedida pela tela: recusa se a última tentativa é recente e devolve a hora do pedido, pelo relógio do banco. A leitura segue em segundo plano. */
  async request(onFailure: (error: unknown) => void): Promise<string> {
    const [rows] = await this.pool.execute<Array<RowDataPacket & { last: Date | null; now: Date }>>('SELECT MAX(attempted_at) AS last, CURRENT_TIMESTAMP(3) AS now FROM law_penal_sources');
    const { last, now } = rows[0]!;
    if (last && new Date(now).getTime() - new Date(last).getTime() < MANUAL_GAP_MS) throw new PenalWatchRecentError();
    void this.run().catch(onFailure);
    return new Date(now).toISOString();
  }

  /** Ao subir o servidor: só lê se a última tentativa tem mais de vinte horas, para publicação seguida não repetir a leitura. */
  async runIfStale(now = Date.now()): Promise<number> {
    const [rows] = await this.pool.execute<Array<RowDataPacket & { last: Date | null }>>('SELECT MAX(attempted_at) AS last FROM law_penal_sources');
    const last = rows[0]?.last;
    return last && now - new Date(last).getTime() < 20 * 3_600_000 ? 0 : this.run();
  }

  private async check(code: SourceCode): Promise<number> {
    const text = articlesOf(await this.page(PENAL_SOURCES[code].url));
    const [rows] = await this.pool.execute<SourceRow[]>('SELECT source_code AS code, articles FROM law_penal_sources WHERE source_code = ?', [code]);
    const stored = rows[0]?.articles ?? null;
    const previous = typeof stored === 'string' ? JSON.parse(stored) as Snapshot : stored;
    const next = snapshotOf(code, text, previous);
    // Página incompleta ou de formato novo pareceria uma revogação em massa: não vale como leitura.
    const expected = previous ? Object.keys(previous.tracked) : [...PENAL_SOURCES[code].rules, ...(isLaw(code) ? provisionsByArticle(code).keys() : [])];
    const present = expected.filter((article) => article in next.tracked).length;
    if (present < Math.ceil(expected.length * 0.9) || (previous && next.all.length < previous.all.length * 0.9)) throw new PageError(`página incompleta: ${present} de ${expected.length} artigos`);
    const changes = detectChanges(code, text, previous);
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      let created = 0;
      for (const change of changes) {
        const [result] = await connection.execute(`INSERT IGNORE INTO law_penal_changes (change_id, source_code, article, change_kind, before_text, after_text, fingerprint) VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [randomUUID(), code, change.article, change.kind, change.before?.slice(0, TEXT_MAX) ?? null, change.after?.slice(0, TEXT_MAX) ?? null, fingerprintOf(change)]);
        created += (result as { affectedRows: number }).affectedRows;
      }
      await connection.execute(`INSERT INTO law_penal_sources (source_code, attempted_at, checked_at, failure, articles) VALUES (?, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3), NULL, ?)
        ON DUPLICATE KEY UPDATE attempted_at = VALUES(attempted_at), checked_at = VALUES(checked_at), failure = NULL, articles = VALUES(articles)`, [code, JSON.stringify(next)]);
      await connection.commit();
      return created;
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally { connection.release(); }
  }

  /** Falha de rede, tempo esgotado e resposta 5xx ou 429 ganham uma segunda tentativa, depois de uma pausa. Recusa (403, 404) não. */
  private async page(url: string): Promise<string> {
    try { return await this.fetchOnce(url); } catch (error) {
      if (error instanceof PageError && !(error instanceof TransientPageError)) throw error;
      await new Promise((resolve) => { setTimeout(resolve, this.retryDelayMs); });
      return this.fetchOnce(url);
    }
  }

  private async fetchOnce(url: string): Promise<string> {
    const response = await this.transport(url, { signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { accept: 'text/html,application/xhtml+xml', 'accept-language': 'pt-BR,pt;q=0.9', 'user-agent': 'Mozilla/5.0 (compatible; FokusLaw/1.0; acompanhamento de leis penais)' } });
    if (response.status >= 500 || response.status === 429) throw new TransientPageError(`o Planalto respondeu com erro (${response.status})`);
    if (response.status === 403) throw new PageError('o Planalto recusou o acesso deste servidor (403)');
    if (!response.ok) throw new PageError(`o Planalto respondeu ${response.status}`);
    if (Number(response.headers.get('content-length') ?? 0) > MAX_BYTES) throw new PageError('página grande demais');
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length > MAX_BYTES) throw new PageError('página grande demais');
    return decodePage(bytes, response.headers.get('content-type'));
  }
}

type ChangeRow = RowDataPacket & { id: string; code: SourceCode; article: string; kind: LawPenalChangeKind; before: string | null; after: string | null; detectedAt: Date; decision: 'applied' | 'dismissed' | null };
const CHANGES = `SELECT c.change_id AS id, c.source_code AS code, c.article, c.change_kind AS kind, c.before_text AS \`before\`, c.after_text AS \`after\`, c.detected_at AS detectedAt, d.decision
  FROM law_penal_changes AS c LEFT JOIN law_unit_penal_decisions AS d ON d.change_id = c.change_id AND d.organization_id = ? AND d.unit_id = ?`;

/** Uma linha por dispositivo do artigo, com a pena lida no texto novo ou, se ela não se lê (fração, remissão), a atual para conferir. */
function proposalsOf(row: ChangeRow, catalog: UnitCatalog): LawPenalChange['provisions'] {
  if (row.kind === 'rule' || !isLaw(row.code)) return [];
  // Artigo criado depois do catálogo: um só dispositivo, com a pena que o texto trouxer. A unidade pode já tê-lo confirmado, ou não.
  if (!provisionsByArticle(row.code).has(row.article)) {
    const code = `${row.code}-${row.article.toLowerCase()}`; const known = catalog.find(code); const current = known?.versions.at(-1) ?? null; const read = row.after ? firstPenalty(row.after) : null;
    if (!known && !read) return [];
    return [{ code, name: known?.name ?? '', device: `art. ${row.article}`, currentMinDays: current?.min ?? null, currentMaxDays: current?.max ?? null, minDays: read?.min ?? current?.min ?? null, maxDays: read?.max ?? current?.max ?? null, read: read !== null }];
  }
  return catalog.list.filter((item) => item.law === row.code && articleOf(item) === row.article && !item.fixedTermYears).map((item) => {
    const current = item.versions.at(-1)!; const read = row.after ? penaltyIn(row.after, item.device) : null;
    return { code: item.code, name: item.name, device: item.device, currentMinDays: current.min, currentMaxDays: current.max, minDays: read?.min ?? current.min, maxDays: read?.max ?? current.max, read: read !== null };
  });
}
/** A versão nova do sistema já trouxe a pena: a proposta antiga perde o sentido e some da lista. */
const alreadyKnown = (row: ChangeRow, provisions: LawPenalChange['provisions']) => (row.kind === 'penalty'
  ? provisions.every((item) => !item.read || (item.minDays === item.currentMinDays && item.maxDays === item.currentMaxDays)) : row.kind === 'new' && isLaw(row.code) && provisionsByArticle(row.code).has(row.article));

export class PenalChangeNotFoundError extends Error {}
export class PenalDecisionError extends Error {}
const FAILING_DAYS = 3;
const LISTED = 100;

export class PenalChangeService {
  constructor(private readonly pool: Pool) {}

  async read(tenant: { organizationId: string; unitId: string }, now = Date.now()): Promise<Omit<LawPenalWatch, 'canDecide'>> {
    const [[sources], [changes], catalog] = await Promise.all([
      this.pool.execute<SourceRow[]>('SELECT source_code AS code, checked_at AS checkedAt, attempted_at AS attemptedAt, failure FROM law_penal_sources'),
      this.pool.execute<ChangeRow[]>(`${CHANGES} ORDER BY d.decision IS NOT NULL, c.detected_at DESC, c.change_id`, [tenant.organizationId, tenant.unitId]),
      unitCatalog(this.pool, tenant),
    ]);
    const byCode = new Map(sources.map((row) => [row.code, row]));
    return {
      sources: CODES.map((code) => {
        const checkedAt = byCode.get(code)?.checkedAt ?? null; const attemptedAt = byCode.get(code)?.attemptedAt ?? null;
        return { code, name: PENAL_SOURCES[code].name, url: PENAL_SOURCES[code].url, checkedAt: checkedAt ? new Date(checkedAt).toISOString() : null,
          attemptedAt: attemptedAt ? new Date(attemptedAt).toISOString() : null, failure: byCode.get(code)?.failure ?? null, failing: byCode.has(code) && (!checkedAt || now - new Date(checkedAt).getTime() > FAILING_DAYS * 86_400_000) };
      }),
      changes: changes.filter((row) => row.code in PENAL_SOURCES).map((row) => ({ row, provisions: proposalsOf(row, catalog) })).filter(({ row, provisions }) => row.decision !== null || !alreadyKnown(row, provisions))
        // O corte vem depois do filtro: proposta que perdeu o sentido não pode esconder uma que ainda espera decisão.
        .slice(0, LISTED).map(({ row, provisions }) => ({
          id: row.id, law: PENAL_SOURCES[row.code].name, url: PENAL_SOURCES[row.code].url, article: row.article, kind: row.kind, before: row.before, after: row.after, detectedAt: new Date(row.detectedAt).toISOString(), decision: row.decision, provisions,
        })),
    };
  }

  /** Mudanças ainda sem decisão da unidade e leis sem leitura recente, para o aviso diário. */
  async pending(tenant: { organizationId: string; unitId: string }, now = Date.now()): Promise<{ changes: string[]; failing: string[] }> {
    const { changes, sources } = await this.read(tenant, now);
    return { changes: changes.filter((change) => change.decision === null).map((change) => change.id), failing: sources.filter((source) => source.failing).map((source) => source.code) };
  }

  /** Confirma ou descarta. Decidir de novo substitui a decisão anterior, que fica na auditoria. */
  async decide(session: LawSession, changeId: string, input: LawPenalDecision, today: string): Promise<void> {
    const { organizationId, unitId } = session.tenant;
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      await lockOrganizationUnit(connection, organizationId, unitId);
      const [rows] = await connection.execute<ChangeRow[]>(`${CHANGES} WHERE c.change_id = ?`, [organizationId, unitId, changeId]);
      const row = rows[0];
      if (!row || !(row.code in PENAL_SOURCES)) throw new PenalChangeNotFoundError();
      const versions = input.decision === 'applied' ? this.versions(row, input, await unitCatalog(connection, session.tenant, changeId), today) : [];
      await connection.execute(`INSERT INTO law_unit_penal_decisions (organization_id, unit_id, change_id, decision, versions, decided_by_issuer, decided_by_subject) VALUES (?, ?, ?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE decision = VALUES(decision), versions = VALUES(versions), decided_by_issuer = VALUES(decided_by_issuer), decided_by_subject = VALUES(decided_by_subject)`,
      [organizationId, unitId, changeId, input.decision, JSON.stringify(versions), session.issuer, session.subject]);
      await recordAudit(connection, session, { action: 'unit.policy.penal_change_decided', resourceType: 'unit_policy', resourceId: changeId, before: { decision: row.decision }, after: { decision: input.decision },
        data: { law: PENAL_SOURCES[row.code].name, article: row.article, versions: versions.map(({ code, from, min, max }) => ({ code, from, min, max })) } });
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally { connection.release(); }
  }

  /** Só dispositivos do artigo que mudou, com vigência já iniciada e pena coerente. */
  private versions(row: ChangeRow, input: LawPenalDecision, catalog: UnitCatalog, today: string): ConfirmedVersion[] {
    const offered = new Map(proposalsOf(row, catalog).map((item) => [item.code, item]));
    const { effectiveOn, by } = input;
    if (!isLaw(row.code) || !effectiveOn || effectiveOn > today || !by?.trim() || input.versions.length === 0 || new Set(input.versions.map((item) => item.code)).size !== input.versions.length) throw new PenalDecisionError();
    const law = row.code;
    return input.versions.map(({ code, name, minDays, maxDays }) => {
      const item = offered.get(code); const current = catalog.find(code)?.versions.at(-1) ?? null;
      // Vigência que não passe da última redação do sistema é data errada; a mesma de outra já confirmada não teria efeito. Entre as confirmadas, a ordem é livre.
      if (!item || minDays > maxDays || effectiveOn <= (findProvision(code)?.versions.at(-1)?.from ?? '') || catalog.find(code)?.versions.some((version) => version.from === effectiveOn)) throw new PenalDecisionError();
      const after = (row.after ?? '').toLowerCase();
      const kind: LawPenaltyKind = current?.kind ?? (after.includes('reclusão') ? 'reclusion' : after.includes('detenção') ? 'detention' : after.includes('prisão simples') ? 'simple_prison' : 'other');
      return { code, law, device: item.device, name: (item.name || name).trim(), from: effectiveOn, min: minDays, max: maxDays, kind, by: by.trim() };
    });
  }
}

const watchErrors: readonly DomainErrorMapping[] = [[PenalChangeNotFoundError, 404, 'penal_change_not_found'], [PenalDecisionError, 422, 'invalid_penal_decision'], [PenalWatchRecentError, 429, 'penal_watch_recent']];

export function registerPenalWatchRoutes(app: FastifyInstance, pool: Pool, todayOf: (session: LawSession) => Promise<string>, service = new PenalChangeService(pool), watcher = new PenalWatcher(pool)): void {
  registerDomainErrors(app, watchErrors);
  const response = { 200: lawPenalWatchSchema };
  app.get('/penal-watch', { schema: { response }, config: { permission: 'process.read' } }, async (request) => {
    const { session, authorization } = lawContext(request);
    return { ...await service.read(session.tenant), canDecide: hasLawPermission(authorization, 'process.alerts.manage') };
  });
  app.put<{ Params: { changeId: string }; Body: LawPenalDecision }>('/penal-watch/:changeId/decision', {
    schema: { params: { type: 'object', additionalProperties: false, required: ['changeId'], properties: { changeId: { type: 'string', minLength: 1, maxLength: 64 } } }, body: lawPenalDecisionSchema, response },
    config: { permission: ['process.read', 'process.alerts.manage'] },
  }, async (request) => {
    const { session } = lawContext(request);
    await service.decide(session, request.params.changeId, request.body, await todayOf(session));
    return { ...await service.read(session.tenant), canDecide: true };
  });
  // "Verificar agora": a leitura segue em segundo plano, e a tela acompanha pela hora da tentativa de cada lei.
  app.post('/penal-watch/check', { schema: { response: { 202: lawPenalWatchCheckSchema } }, config: { permission: ['process.read', 'process.alerts.manage'] } }, async (request, reply) => {
    const { session } = lawContext(request);
    const requestedAt = await watcher.request((error) => request.log.warn({ reason: error instanceof Error ? error.message : 'unknown' }, 'Leitura das leis penais pedida pela tela terminou com falha'));
    await recordAudit(pool, session, { action: 'unit.policy.penal_watch_requested', resourceType: 'unit_policy', resourceId: 'penal_watch' });
    return reply.code(202).send({ requestedAt });
  });
}
