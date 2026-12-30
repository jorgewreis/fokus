import type { Pool, RowDataPacket } from 'mysql2/promise';
import type { FastifyInstance } from 'fastify';
import { hasLawPermission } from './authorization.js';
import { isValidCnjNumber, type LawCompetenceCode, type LawProcessPreview } from '@fokus/contracts';
import type { CourtConsultationService } from './court-consultations.js';
import { lawContext } from './permission-gate.js';
import { competenceForClass, unitActiveCompetences } from './process-competence.js';

export type CnjTableKind = 'class' | 'subject' | 'movement';
export type CnjTableItem = { code: number; name: string; parentCode: number | null; active: boolean; version: string | null };

const KINDS: Record<CnjTableKind, string> = { class: 'classes', subject: 'assuntos', movement: 'movimentos' };
const REFRESH_AFTER_MS = 30 * 24 * 60 * 60 * 1000;
const BATCH = 500;
/**
 * Proteção contra resposta truncada (REI-843): se a fonte trouxer menos da metade dos itens ativos, nada é desativado,
 * porque é mais provável a fonte ter falhado do que o CNJ ter retirado metade da tabela.
 */
const MIN_SHARE_TO_DEACTIVATE = 0.5;

export type CnjTableStatus = {
  kind: CnjTableKind;
  active: number;
  removed: number;
  lastRun: { status: 'running' | 'ok' | 'failed'; startedAt: string; finishedAt: string | null; items: number | null;
    deactivated: number | null; version: string | null; error: string | null } | null;
  lastSuccessAt: string | null;
};

/** Maior versão informada pela fonte (data_versao), ou null. */
export const tableVersionOf = (items: readonly CnjTableItem[]): string | null =>
  items.reduce<string | null>((max, item) => (item.version && (!max || item.version > max) ? item.version : max), null);

/** Mensagem curta para a tela, sem endereço nem corpo da resposta. */
export const syncErrorText = (error: unknown): string => {
  const message = error instanceof Error ? error.message : String(error);
  if (error instanceof Error && error.name === 'AbortError') return 'tabela do CNJ: tempo esgotado';
  return (message.startsWith('tabela do CNJ') ? message : 'tabela do CNJ: falha de rede ou de leitura').slice(0, 255);
};

const wholeNumber = (value: unknown): number | null => {
  const n = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
  return typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 && n <= 4_294_967_295 ? n : null;
};

/** Converte a lista plana da tabela unificada do CNJ (cod_item ou id, nome, cod_item_pai, situacao, data_versao). Descarta o que não tem código e nome. */
export function parseCnjTable(body: unknown): CnjTableItem[] {
  if (!Array.isArray(body)) throw new Error('tabela do CNJ: resposta não é uma lista');
  const items: CnjTableItem[] = [];
  for (const raw of body) {
    if (typeof raw !== 'object' || raw === null) continue;
    const row = raw as Record<string, unknown>;
    // Classes e assuntos usam cod_item. A tabela de movimentos pode trazer id ou cod_movimento no lugar.
    const code = wholeNumber(row.cod_item ?? row.cod_movimento ?? row.id);
    const rawName = row.nome ?? row.movimento;
    const name = typeof rawName === 'string' ? rawName.trim().slice(0, 255) : '';
    if (code === null || !name) continue;
    items.push({
      code, name, parentCode: wholeNumber(row.cod_item_pai),
      active: String(row.situacao ?? 'A').toUpperCase() !== 'I',
      version: typeof row.data_versao === 'string' ? row.data_versao.slice(0, 64) : null,
    });
  }
  if (items.length === 0) throw new Error('tabela do CNJ: nenhum item válido');
  return items;
}

type Fetch = (url: string, init: { signal: AbortSignal }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

/**
 * Mantém a cópia local das tabelas unificadas de classes e assuntos do CNJ. A carga é inicial e depois só renova
 * quando a cópia é antiga. Falha de rede não apaga nada: a cópia anterior continua valendo.
 */
export class CnjTableService {
  constructor(private readonly pool: Pool, private readonly baseUrl: string | null,
    private readonly fetcher: Fetch = fetch as unknown as Fetch, private readonly timeoutMs = 120_000) {}

  async resolve(kind: CnjTableKind, code: number): Promise<CnjTableItem | null> {
    const [rows] = await this.pool.execute<RowDataPacket[]>(
      'SELECT code, name, parent_code AS parentCode, active, table_version AS version FROM law_cnj_table_items WHERE kind = ? AND code = ?',
      [kind, code]);
    const row = rows[0];
    return row ? { code: row.code, name: row.name, parentCode: row.parentCode, active: Boolean(row.active), version: row.version } : null;
  }

  /** A competência que um processo novo desta classe receberia na unidade; nula, a definir. */
  async competenceOf(tenant: { organizationId: string; unitId: string }, classCode: number): Promise<LawCompetenceCode | null> {
    return competenceForClass(this.pool, await unitActiveCompetences(this.pool, tenant), classCode);
  }

  /** Busca por parte do nome ou pelo código, para quem escolhe códigos no cadastro. Só itens ativos. */
  async search(kind: CnjTableKind, query: string, limit = 20): Promise<CnjTableItem[]> {
    const text = query.trim();
    if (!text) return [];
    const like = `%${text.replace(/[\\%_]/g, (char) => `\\${char}`)}%`;
    const [rows] = await this.pool.execute<RowDataPacket[]>(
      `SELECT code, name, parent_code AS parentCode, active, table_version AS version FROM law_cnj_table_items
       WHERE kind = ? AND active = TRUE AND (name LIKE ? OR code = ?) ORDER BY name LIMIT ${Math.min(Math.max(limit, 1), 50)}`,
      [kind, like, /^\d{1,10}$/.test(text) ? Number(text) : -1]);
    return rows.map((row) => ({ code: row.code, name: row.name, parentCode: row.parentCode, active: Boolean(row.active), version: row.version }));
  }

  private async lastSyncMs(kind: CnjTableKind): Promise<number | null> {
    const [rows] = await this.pool.execute<RowDataPacket[]>(
      'SELECT UNIX_TIMESTAMP(MAX(synced_at)) * 1000 AS at FROM law_cnj_table_items WHERE kind = ?', [kind]);
    const at = rows[0]?.at;
    return at === null || at === undefined ? null : Number(at);
  }

  /** Renova as tabelas vencidas. Devolve o que foi sincronizado. A falha de uma tabela não impede as outras. */
  async syncDue(now = Date.now()): Promise<CnjTableKind[]> {
    if (!this.baseUrl) return [];
    const done: CnjTableKind[] = [];
    let failure: unknown = null;
    for (const kind of Object.keys(KINDS) as CnjTableKind[]) {
      const last = await this.lastSyncMs(kind);
      if (last !== null && now - last < REFRESH_AFTER_MS) continue;
      try {
        await this.sync(kind);
        done.push(kind);
      } catch (error) {
        failure ??= error;
      }
    }
    if (failure) throw failure;
    return done;
  }

  /** Estado de cada tabela para a tela de integrações (REI-843): contagens, última execução e último sucesso. */
  async status(): Promise<CnjTableStatus[]> {
    const [counts] = await this.pool.execute<RowDataPacket[]>(`SELECT kind, SUM(active) AS active, SUM(removed_at IS NOT NULL) AS removed
      FROM law_cnj_table_items GROUP BY kind`);
    const [runs] = await this.pool.execute<RowDataPacket[]>(`SELECT r.kind, r.status, r.started_at AS startedAt, r.finished_at AS finishedAt,
        r.items, r.deactivated, r.table_version AS version, r.error_message AS error,
        (SELECT MAX(ok.finished_at) FROM law_cnj_sync_runs ok WHERE ok.kind = r.kind AND ok.status = 'ok') AS lastSuccessAt
      FROM law_cnj_sync_runs r
      WHERE r.run_id = (SELECT MAX(last.run_id) FROM law_cnj_sync_runs last WHERE last.kind = r.kind)`);
    const iso = (value: unknown) => (value ? new Date(value as string).toISOString() : null);
    return (Object.keys(KINDS) as CnjTableKind[]).map((kind) => {
      const count = counts.find((row) => row.kind === kind);
      const run = runs.find((row) => row.kind === kind);
      return {
        kind, active: Number(count?.active ?? 0), removed: Number(count?.removed ?? 0),
        lastRun: run ? { status: run.status, startedAt: iso(run.startedAt)!, finishedAt: iso(run.finishedAt),
          items: run.items ?? null, deactivated: run.deactivated ?? null, version: run.version ?? null, error: run.error ?? null } : null,
        lastSuccessAt: iso(run?.lastSuccessAt),
      };
    });
  }

  /**
   * Sincroniza uma tabela e registra a execução (REI-843). Os itens que a fonte deixou de trazer ficam inativos, com a
   * data em que saíram; o que volta à fonte volta a valer. A falha fica registrada com a causa e não apaga nada.
   */
  async sync(kind: CnjTableKind): Promise<number> {
    if (!this.baseUrl) throw new Error('tabela do CNJ: endereço não configurado');
    // A execução é datada antes da leitura: o que não for regravado com esta data saiu da fonte.
    const started = new Date();
    const [opened] = await this.pool.execute(`INSERT INTO law_cnj_sync_runs (kind, started_at) VALUES (?, ?)`, [kind, started]);
    const runId = (opened as { insertId?: number }).insertId ?? null;
    const finish = async (status: 'ok' | 'failed', values: { items?: number; deactivated?: number; version?: string | null; error?: string }) => {
      if (runId === null) return;
      await this.pool.execute(`UPDATE law_cnj_sync_runs SET status = ?, finished_at = CURRENT_TIMESTAMP(3), items = ?, deactivated = ?,
        table_version = ?, error_message = ? WHERE run_id = ?`,
      [status, values.items ?? null, values.deactivated ?? null, values.version ?? null, values.error ?? null, runId]);
    };
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);
      let items: CnjTableItem[];
      try {
        const response = await this.fetcher(`${this.baseUrl.replace(/\/$/, '')}/${KINDS[kind]}`, { signal: controller.signal });
        if (!response.ok) throw new Error(`tabela do CNJ: HTTP ${response.status}`);
        items = parseCnjTable(await response.json());
      } finally { clearTimeout(timer); }
      for (let start = 0; start < items.length; start += BATCH) {
        const slice = items.slice(start, start + BATCH);
        await this.pool.execute(
          `INSERT INTO law_cnj_table_items (kind, code, name, parent_code, active, table_version, synced_at, removed_at) VALUES ${slice.map(() => '(?, ?, ?, ?, ?, ?, ?, NULL)').join(', ')}
           ON DUPLICATE KEY UPDATE name = VALUES(name), parent_code = VALUES(parent_code), active = VALUES(active),
             table_version = VALUES(table_version), synced_at = VALUES(synced_at), removed_at = NULL`,
          slice.flatMap((item) => [kind, item.code, item.name, item.parentCode, item.active, item.version, started]));
      }
      const [before] = await this.pool.execute<RowDataPacket[]>(`SELECT COUNT(*) AS total FROM law_cnj_table_items
        WHERE kind = ? AND active = TRUE AND synced_at < ?`, [kind, started]);
      const stale = Number(before[0]?.total ?? 0);
      let deactivated = 0;
      if (stale > 0 && items.length >= (items.length + stale) * MIN_SHARE_TO_DEACTIVATE) {
        const [result] = await this.pool.execute(`UPDATE law_cnj_table_items SET active = FALSE, removed_at = CURRENT_TIMESTAMP(3)
          WHERE kind = ? AND active = TRUE AND synced_at < ?`, [kind, started]);
        deactivated = Number((result as { affectedRows?: number }).affectedRows ?? 0);
      }
      await finish('ok', { items: items.length, deactivated, version: tableVersionOf(items) });
      return items.length;
    } catch (error) {
      await finish('failed', { error: syncErrorText(error) }).catch(() => undefined);
      throw error;
    }
  }
}

export function registerCnjTableRoutes(app: FastifyInstance, service: CnjTableService): void {
  app.get<{ Params: { kind: CnjTableKind }; Querystring: { q: string } }>('/cnj-tables/:kind/search', {
    schema: {
      params: { type: 'object', additionalProperties: false, required: ['kind'], properties: { kind: { type: 'string', enum: ['class', 'subject', 'movement'] } } },
      querystring: { type: 'object', additionalProperties: false, required: ['q'], properties: { q: { type: 'string', minLength: 1, maxLength: 80 } } },
    },
    // Quem monta o catálogo ou cadastra processos: ou/ou, decidido aqui porque o gate só exige todas as permissões listadas.
    config: { permission: 'authorized' },
  }, async (request, reply) => {
    const { authorization } = lawContext(request);
    if (!(hasLawPermission(authorization, 'work.catalog.manage') || hasLawPermission(authorization, 'process.create'))) {
      return reply.code(403).send({ error: 'permission_denied' });
    }
    const items = await service.search(request.params.kind, request.query.q);
    return { items: items.map((item) => ({ code: item.code, name: item.name })) };
  });

  app.get<{ Params: { kind: CnjTableKind; code: string } }>('/cnj-tables/:kind/:code', {
    schema: { params: { type: 'object', additionalProperties: false, required: ['kind', 'code'], properties: {
      kind: { type: 'string', enum: ['class', 'subject', 'movement'] }, code: { type: 'string', pattern: '^\\d{1,10}$' } } } },
    config: { permission: 'authorized' },
  }, async (request, reply) => {
    const { authorization, session } = lawContext(request);
    if (!(hasLawPermission(authorization, 'process.read') || hasLawPermission(authorization, 'process.create'))) {
      return reply.code(403).send({ error: 'permission_denied' });
    }
    const item = await service.resolve(request.params.kind, Number(request.params.code));
    if (!item) return reply.code(404).send({ error: 'cnj_item_not_found' });
    return { kind: request.params.kind, code: item.code, name: item.name, active: item.active,
      ...(request.params.kind === 'class' ? { competence: await service.competenceOf(session.tenant, item.code) } : {}) };
  });
}

const digitsOf = (cnj: string): string => cnj.replace(/\D/g, '');

/**
 * Consulta prévia ao digitar o número do processo. Só com sigilo público ou de nível 1, porque processo restrito
 * não é enviado à fonte externa. Os nomes vêm da fonte ou, na falta deles, da cópia local da tabela do CNJ.
 */
export function registerProcessPreviewRoute(app: FastifyInstance, court: CourtConsultationService, tables: CnjTableService): void {
  app.get<{ Querystring: { cnj: string; confidentialityLevel?: number } }>('/processes/preview', {
    schema: { querystring: { type: 'object', additionalProperties: false, required: ['cnj'], properties: {
      cnj: { type: 'string', minLength: 20, maxLength: 25 }, confidentialityLevel: { type: 'integer', minimum: 0, maximum: 5, default: 0 },
    } } },
    config: { permission: 'process.create' },
  }, async (request, reply) => {
    if (!isValidCnjNumber(request.query.cnj)) return reply.code(422).send({ error: 'invalid_cnj' });
    const empty: LawProcessPreview = { available: false, found: false, source: null, class: null, subjects: [] };
    if (!court.canDescribe || (request.query.confidentialityLevel ?? 0) >= 2) return empty;
    const found = await court.describe(digitsOf(request.query.cnj), lawContext(request).session.tenant);
    if (!found) return { ...empty, available: true };
    const name = async (kind: CnjTableKind, item: { code: number; name: string | null }) =>
      ({ code: item.code, name: item.name ?? (await tables.resolve(kind, item.code))?.name ?? `Código ${item.code}` });
    return {
      available: true, found: true, source: found.source,
      class: found.description.class ? await name('class', found.description.class) : null,
      subjects: await Promise.all(found.description.subjects.map((item) => name('subject', item))),
    } satisfies LawProcessPreview;
  });
}
