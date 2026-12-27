import type { LawCourtEntry } from '@fokus/contracts';
import type { CourtDescription, CourtSource } from './court-consultations.js';
import { DEFAULT_UNIT_TIME_ZONE, zonedWallInstant } from './unit-time-zone.js';
import { fetchCloud, type CloudServiceConfig } from './unit-invitations.js';

/** Injectable transport, so tests never reach a real base. */
export type CourtFetch = (url: string, init: RequestInit) => Promise<Response>;

/** `authorization` is the full header value, as the CNJ credential defines it (for example `Basic <base64>`). */
export type DatajudOptions = { endpoint: string; authorization: string; fetch?: CourtFetch };
export type DjenOptions = { endpoint: string; fetch?: CourtFetch };

const isoDay = (value: unknown): string | null => {
  if (typeof value !== 'string') return null;
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(value);
  return match ? match[1]! : null;
};

/**
 * Instante de um andamento do DataJud. A fonte manda a hora do relógio do tribunal com a marca de UTC ("Z"), medido em 27/12/2026 em
 * 46 mil andamentos do TJBA e do TRF1: a hora é lida no fuso da unidade. Meia-noite exata é "sem hora informada", como em 83% dos do
 * TJBA, e fica só o dia. Um deslocamento explícito, que hoje não ocorre, é respeitado.
 */
export function courtInstant(value: unknown, zone: string): string | null {
  const match = typeof value === 'string' ? /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?(Z|[+-]\d{2}:?\d{2})?$/.exec(value) : null;
  if (!match || Number.isNaN(new Date(`${match[1]}T${match[2]}:${match[3]}:${match[4] ?? '00'}Z`).getTime())) return null;
  const [, day, hour, minute, second = '00', fraction = '', offset = 'Z'] = match;
  if (!/^(Z|[+-]00:?00)$/.test(offset)) { const parsed = new Date(value as string); return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString(); }
  if (`${hour}${minute}${second}` === '000000') return null;
  try { return new Date(zonedWallInstant(day!, Number(hour), Number(minute), zone) + Number(second) * 1000 + Number(fraction.padEnd(3, '0').slice(0, 3))).toISOString(); } catch { return null; }
}

const movementCode = (value: unknown): number | null => {
  const n = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
  return typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 ? n : null;
};

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

/**
 * A malformed answer is a failure, never an empty result: an empty list would be read as
 * "no movement or publication", which the queue must not claim.
 */
async function readJson(response: Response): Promise<unknown> {
  if (!response.ok) throw new Error(`court source answered ${response.status}`);
  return response.json();
}

/** DataJud (CNJ, API pública): busca por número de processo no índice do tribunal. */
export function datajudSource(options: DatajudOptions): CourtSource {
  const transport: CourtFetch = options.fetch ?? ((url, init) => fetch(url, init));
  return datajudFrom((cnjDigits, signal) => transport(options.endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: options.authorization },
    body: JSON.stringify({ query: { match: { numeroProcesso: cnjDigits } }, size: 1 }),
    signal,
  }));
}

/** O DataJud chega a levar perto de 30 s; o Cloud responde em até 50 s. */
const CLOUD_DATAJUD_TIMEOUT_MS = 55_000;
const CLOUD_DATAJUD_PATH = '/api/internal/law/datajud/search';

/** DataJud pelo Fokus Cloud, que escolhe a base do tribunal, cuida da chave do CNJ e devolve o registro público no mesmo formato. */
export function datajudCloudSource(cloud: CloudServiceConfig, dependencies: { fetch?: typeof fetch } = {}): CourtSource {
  return { ...datajudFrom((cnjDigits, signal, court) => fetchCloud(cloud, CLOUD_DATAJUD_PATH, { process_number: cnjDigits, court: court ?? null }, signal, dependencies)), timeoutMs: CLOUD_DATAJUD_TIMEOUT_MS };
}

type DatajudRecord = { movimentos?: unknown; classe?: unknown; assuntos?: unknown };

function datajudFrom(search: (cnjDigits: string, signal: AbortSignal, court?: string | null) => Promise<Response>): CourtSource & Required<Pick<CourtSource, 'read' | 'describe'>> {
  const records = async (cnjDigits: string, signal: AbortSignal, court?: string | null): Promise<DatajudRecord[]> => {
    const body = await readJson(await search(cnjDigits, signal, court)) as { hits?: { hits?: Array<{ _source?: DatajudRecord }> } };
    const hits = body.hits?.hits;
    if (!Array.isArray(hits)) throw new Error('datajud: resposta sem hits');
    return hits.map((hit) => hit._source ?? {});
  };
  const read: NonNullable<CourtSource['read']> = async (cnjDigits, signal, court, zone) => {
    const found = await records(cnjDigits, signal, court);
    return { entries: found.flatMap((record) => movementsOf(record, zone ?? DEFAULT_UNIT_TIME_ZONE)), description: found[0] ? describeRecord(found[0]) : null };
  };
  return {
    code: 'datajud',
    read,
    consult: async (...query) => (await read(...query)).entries,
    describe: async (...query) => (await read(...query)).description,
  };
}

function movementsOf(record: DatajudRecord, zone: string): LawCourtEntry[] {
  if (!Array.isArray(record.movimentos)) return [];
  return (record.movimentos as Array<{ dataHora?: unknown; nome?: unknown; codigo?: unknown }>).flatMap((movement) => {
    const title = text(movement.nome);
    return title ? [{ date: isoDay(movement.dataHora), at: courtInstant(movement.dataHora, zone), code: movementCode(movement.codigo), title }] : [];
  });
}

function describeRecord(record: DatajudRecord): CourtDescription {
  const pick = (value: unknown) => {
    const item = value as { codigo?: unknown; nome?: unknown } | null;
    const code = movementCode(item?.codigo);
    return code === null ? null : { code, name: text(item?.nome) || null };
  };
  // assuntos pode vir como lista de objetos ou como lista de listas
  const raw = Array.isArray(record.assuntos) ? (record.assuntos as unknown[]).flat() : [];
  const subjects = raw.map(pick).filter((item): item is { code: number; name: string | null } => item !== null);
  return { class: pick(record.classe), subjects: subjects.filter((item, index) => subjects.findIndex((other) => other.code === item.code) === index) };
}

/**
 * DJEN (Comunica PJe, API pública do CNJ): comunicações publicadas no Diário de Justiça Eletrônico Nacional.
 * A consulta `GET /api/v1/comunicacao` não exige autenticação; o uso abusivo é bloqueado (HTTP 429).
 */
const DJEN_PAGE_SIZE = 100;
/** Safety limit: 10 pages of 100 communications per process; beyond it the consultation stops without failing. */
export const DJEN_MAX_PAGES = 10;
type DjenItem = { data_disponibilizacao?: unknown; datadisponibilizacao?: unknown; tipoComunicacao?: unknown; siglaTribunal?: unknown };

export function djenSource(options: DjenOptions): CourtSource {
  const transport: CourtFetch = options.fetch ?? ((url, init) => fetch(url, init));
  return {
    code: 'djen',
    async consult(cnjDigits, signal) {
      const items: DjenItem[] = [];
      for (let page = 1; page <= DJEN_MAX_PAGES; page += 1) {
        const url = new URL(options.endpoint);
        url.searchParams.set('numeroProcesso', cnjDigits);
        url.searchParams.set('itensPorPagina', String(DJEN_PAGE_SIZE));
        if (page > 1) url.searchParams.set('pagina', String(page));
        const response = await transport(url.toString(), { method: 'GET', headers: { Accept: 'application/json' }, signal });
        const body = await readJson(response) as { items?: unknown; count?: unknown };
        if (!Array.isArray(body.items)) throw new Error('djen: resposta sem items');
        items.push(...(body.items as DjenItem[]));
        const total = typeof body.count === 'number' ? body.count : null;
        // Stop on a short page or once the announced total has been read; the page cap is a safety limit.
        if (body.items.length < DJEN_PAGE_SIZE || (total !== null && items.length >= total)) break;
      }
      // The published schema lists both spellings of the availability date; either may come filled.
      return items.map((item) => {
        const kind = text(item.tipoComunicacao) || 'Comunicação';
        const court = text(item.siglaTribunal);
        return {
          date: isoDay(item.data_disponibilizacao) ?? isoDay(item.datadisponibilizacao),
          title: court ? `${kind} (${court})` : kind,
        };
      });
    },
  };
}

/** Endereços públicos do CNJ. O do DataJud só vale na consulta direta, com chave própria: pelo Cloud, o endereço segue o tribunal da unidade. */
const PUBLIC_DATAJUD_URL = 'https://api-publica.datajud.cnj.jus.br/api_publica_tjba/_search';
const PUBLIC_DJEN_URL = 'https://comunicaapi.pje.jus.br/api/v1/comunicacao';

/**
 * Em produção (que inclui o DEV) valem os endereços públicos do CNJ, salvo LAW_DATAJUD_URL ou LAW_DJEN_URL; `off` desliga a fonte.
 * Fora dela, só o que estiver definido: teste e máquina local nunca alcançam uma base real.
 * O DataJud exige ainda a chave: com LAW_DATAJUD_AUTHORIZATION, o Law consulta direto; sem ela, pede ao Fokus Cloud, que tem a dele.
 */
export function courtSourcesFromEnv(env: NodeJS.ProcessEnv = process.env, cloud: CloudServiceConfig | null = null): CourtSource[] {
  const address = (value: string | undefined, fallback: string): string | null => {
    if (value === 'off') return null;
    return value || (env.NODE_ENV === 'production' ? fallback : null);
  };
  const datajud = address(env.LAW_DATAJUD_URL, PUBLIC_DATAJUD_URL);
  const djen = address(env.LAW_DJEN_URL, PUBLIC_DJEN_URL);
  const sources: CourtSource[] = [];
  if (datajud && env.LAW_DATAJUD_AUTHORIZATION) sources.push(datajudSource({ endpoint: datajud, authorization: env.LAW_DATAJUD_AUTHORIZATION }));
  else if (datajud && cloud) sources.push(datajudCloudSource(cloud));
  if (djen) sources.push(djenSource({ endpoint: djen }));
  return sources;
}
