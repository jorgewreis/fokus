import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import type { TenantContext } from '@fokus/auth';

/**
 * Fuso de cada unidade (REI-830). Os cortes de dia do servidor (vencidas, vencem hoje, filtros de prazo, histórico e
 * retrato da Central, relatórios e avisos) seguem o fuso gravado em `law_units.time_zone`, e não um fuso fixo.
 *
 * A conta usa só o `Intl`: o deslocamento é lido do relógio da zona no instante pedido, então o horário de verão de
 * qualquer zona entra sem tabela própria. Para `America/Bahia` (UTC-03:00 fixo desde 2019) os valores saem iguais aos
 * da conta antiga com deslocamento fixo.
 *
 * Feriados e o calendário de dias sem expediente ficam fora daqui (`unit-calendar.ts` e `agenda.ts`).
 */
export const DEFAULT_UNIT_TIME_ZONE = 'America/Bahia';

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const DAY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

const supported = (() => {
  const intl = Intl as typeof Intl & { supportedValuesOf?: (key: string) => string[] };
  try {
    return new Set(intl.supportedValuesOf?.('timeZone') ?? []);
  } catch {
    return new Set<string>();
  }
})();

/** O texto nomeia uma zona IANA que o `Intl` deste processo conhece. */
export function isValidTimeZone(value: unknown): value is string {
  if (typeof value !== 'string' || value.length === 0 || value.length > 64) return false;
  if (supported.has(value)) return true;
  // `supportedValuesOf` lista só os nomes canônicos; apelidos (UTC, Etc/GMT+3...) também valem se o Intl os aceita.
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

/** Zona válida, ou a padrão quando o valor gravado está vazio ou é desconhecido. */
export const safeTimeZone = (value: unknown): string => (isValidTimeZone(value) ? value : DEFAULT_UNIT_TIME_ZONE);

const wallFormats = new Map<string, Intl.DateTimeFormat>();
function wallFormat(zone: string): Intl.DateTimeFormat {
  let format = wallFormats.get(zone);
  if (!format) {
    format = new Intl.DateTimeFormat('en-US', {
      timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    });
    wallFormats.set(zone, format);
  }
  return format;
}

/** O relógio da zona no instante, lido como se fosse UTC (milissegundos inteiros de segundo). */
function wallAsUtc(time: number, zone: string): number {
  const parts = Object.fromEntries(wallFormat(zone).formatToParts(new Date(time)).map((part) => [part.type, Number(part.value)]));
  return Date.UTC(parts.year!, parts.month! - 1, parts.day!, parts.hour!, parts.minute!, parts.second!);
}

/** Quanto a zona está à frente de UTC no instante, em milissegundos (-3 h na Bahia). */
export const zoneOffsetMs = (time: number, zone: string): number => wallAsUtc(time, zone) - Math.floor(time / 1000) * 1000;

const civil = (time: number): string => new Date(time).toISOString().slice(0, 10);

/** Dia civil (AAAA-MM-DD) em que o instante cai na zona. */
export const zonedDay = (instant: Date, zone: string): string => civil(wallAsUtc(instant.getTime(), zone));

function parseDay(day: string): number {
  const match = DAY_PATTERN.exec(day);
  if (!match) throw new TypeError('Invalid day.');
  const time = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  if (civil(time) !== day) throw new TypeError('Invalid day.');
  return time;
}

/** O dia civil `count` dias depois (ou antes, com `count` negativo). Conta de calendário, sem fuso. */
export const addCivilDays = (day: string, count: number): string => civil(parseDay(day) + count * DAY_MS);

/**
 * Primeiro instante do dia civil na zona: a meia-noite local, ou, se a meia-noite cai no salto do horário de verão
 * (o relógio pula de 23:59 para 01:00), o instante do salto.
 */
export function zonedDayStart(day: string, zone: string): Date {
  const midnight = parseDay(day);
  const before = midnight - zoneOffsetMs(midnight, zone);
  const after = midnight - zoneOffsetMs(before, zone);
  // Os dois palpites diferem só perto de uma troca de deslocamento: vale o mais cedo que já está no dia pedido.
  const candidates = [Math.min(before, after), Math.max(before, after)];
  const start = candidates.find((time) => zonedDay(new Date(time), zone) === day) ?? candidates[1]!;
  return new Date(start);
}

/** Início e fim (exclusivo) de um dia civil da zona. O fim é o início do dia seguinte, não 24 h depois. */
export function namedZonedDayBounds(day: string, zone: string): { start: Date; end: Date } {
  return { start: zonedDayStart(day, zone), end: zonedDayStart(addCivilDays(day, 1), zone) };
}

/** O dia civil corrente na zona e os instantes que o delimitam. */
export function zonedDayBounds(now: Date, zone: string): { day: string; start: Date; end: Date } {
  const day = zonedDay(now, zone);
  return { day, ...namedZonedDayBounds(day, zone) };
}

/** Dias de calendário de `from` até `to` (negativo quando `to` vem antes). */
export const civilDaysBetween = (from: string, to: string): number => Math.round((parseDay(to) - parseDay(from)) / DAY_MS);

/**
 * O instante em que o relógio da zona marca a hora pedida no dia. Na hora repetida (fim do horário de verão) vale a
 * primeira; na hora que não existe (início), o instante logo depois do salto.
 */
export function zonedWallInstant(day: string, hour: number, minute: number, zone: string): number {
  const wall = parseDay(day) + (hour * 60 + minute) * MINUTE_MS;
  const before = wall - zoneOffsetMs(wall, zone);
  const after = wall - zoneOffsetMs(before, zone);
  const exact = [Math.min(before, after), Math.max(before, after)].find((time) => wallAsUtc(time, zone) === wall);
  return exact ?? Math.max(before, after);
}

/** Milissegundos até o próximo horário (hora e minuto) do relógio da zona. Se já passou hoje, vale amanhã. */
export function msUntilZonedTime(now: Date, zone: string, hour: number, minute: number): number {
  const today = zonedDay(now, zone);
  const at = (day: string) => zonedWallInstant(day, hour, minute, zone);
  const target = at(today);
  return (target <= now.getTime() ? at(addCivilDays(today, 1)) : target) - now.getTime();
}

/** Quem informa o fuso de uma unidade. Os serviços recebem esta interface para os testes trocarem a fonte. */
export type UnitTimeZoneSource = { zoneOf(tenant: TenantContext): Promise<string> };

/** Fuso fixo, para testes e para quem já sabe a zona. */
export const fixedTimeZone = (zone: string): UnitTimeZoneSource => ({ zoneOf: async () => safeTimeZone(zone) });

const CACHE_MS = 60_000;

/**
 * Lê `law_units.time_zone` e guarda por um minuto para cada unidade: toda leitura da lista e da Central precisa do fuso,
 * e ele quase nunca muda. Valor desconhecido (ou unidade sem a coluna preenchida) cai no fuso padrão.
 */
export class UnitTimeZoneResolver implements UnitTimeZoneSource {
  private readonly cache = new Map<string, { zone: string; until: number }>();

  constructor(private readonly pool: Pool, private readonly clock: () => number = Date.now) {}

  /** Quem já está em uma transação passa a conexão dela, para não esperar por outra do pool. */
  async zoneOf(tenant: TenantContext, db: Pick<Pool, 'execute'> | Pick<PoolConnection, 'execute'> = this.pool): Promise<string> {
    const key = `${tenant.organizationId}\u0000${tenant.unitId}`;
    const now = this.clock();
    const hit = this.cache.get(key);
    if (hit && hit.until > now) return hit.zone;
    const [rows] = await db.execute<Array<RowDataPacket & { timeZone: string | null }>>(`SELECT time_zone AS timeZone
      FROM law_units WHERE organization_id = ? AND unit_id = ? LIMIT 1`, [tenant.organizationId, tenant.unitId]);
    const zone = safeTimeZone(rows[0]?.timeZone);
    this.cache.set(key, { zone, until: now + CACHE_MS });
    return zone;
  }
}

/** Fusos (válidos, sem repetição) das unidades ativas: os jobs diários rodam uma vez em cada um. */
export async function activeUnitZones(pool: Pick<Pool, 'execute'>): Promise<string[]> {
  const [rows] = await pool.execute<Array<RowDataPacket & { timeZone: string | null }>>(
    "SELECT DISTINCT time_zone AS timeZone FROM law_units WHERE status = 'active'");
  return [...new Set(rows.map((row) => safeTimeZone(row.timeZone)))].sort();
}

/** Unidades ativas cujo fuso (validado) é `zone`. */
export async function activeUnitsIn(pool: Pick<Pool, 'execute'>, zone: string): Promise<Array<{ organizationId: string; unitId: string }>> {
  const [rows] = await pool.execute<Array<RowDataPacket & { organizationId: string; unitId: string; timeZone: string | null }>>(
    "SELECT organization_id AS organizationId, unit_id AS unitId, time_zone AS timeZone FROM law_units WHERE status = 'active'");
  return rows.filter((row) => safeTimeZone(row.timeZone) === zone).map(({ organizationId, unitId }) => ({ organizationId, unitId }));
}

const shared = new WeakMap<Pool, UnitTimeZoneResolver>();

/** Um leitor de fuso por pool, para os serviços dividirem o mesmo cache. */
export function unitTimeZones(pool: Pool): UnitTimeZoneResolver {
  let resolver = shared.get(pool);
  if (!resolver) { resolver = new UnitTimeZoneResolver(pool); shared.set(pool, resolver); }
  return resolver;
}
