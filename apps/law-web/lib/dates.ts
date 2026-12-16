import {
  addDays as addDaysFn,
  addMonths as addMonthsFn,
  differenceInCalendarDays,
  getDay,
  getDaysInMonth,
  parseISO,
  startOfMonth,
} from 'date-fns';

/**
 * Datas do Law (REI-777, etapa 3d). Este é o único arquivo que sabe o fuso da unidade e faz conta de dia: as telas
 * pedem "o dia de hoje", "três dias depois" ou "dd/mm/aaaa" daqui, e o teste `dates-usage.test.ts` recusa fórmula
 * própria fora dele.
 *
 * - **Dia civil** é o texto `AAAA-MM-DD` que a API e os campos de data usam. Não tem fuso: é o dia no calendário da
 *   unidade. As contas sobre ele (somar dias, mês seguinte, dias entre duas datas) vão pelo date-fns sobre a
 *   meia-noite local desse dia, que só serve de suporte: o resultado volta a ser `AAAA-MM-DD`, e o date-fns conta
 *   pelo calendário (não por 24 horas), então nenhum horário de verão do navegador desloca um dia.
 * - **Instante** é um momento (`Date`, ISO com hora ou milissegundos). Para mostrá-lo, ou para saber em que dia e
 *   hora ele cai, usa-se o `Intl` no fuso da unidade, também na renderização do servidor.
 *
 * Não usamos o `TZDate` do `@date-fns/tz`: ele estende `Date`, e quem troca o `Date` global (o relógio falso do
 * Playwright, por exemplo) devolve um `Date` comum no lugar dele, que lê o fuso do navegador.
 *
 * O Temporal resolveria o mesmo com `PlainDate` e `ZonedDateTime`, mas o Safari ainda não o traz (só em prévia) e o
 * polyfill pesaria em toda tela. Quando o Safari o lançar, a troca fica toda neste arquivo.
 */

/** Fuso padrão das unidades (America/Bahia), enquanto a sessão não diz outro. */
export const COURT_TIME_ZONE = 'America/Bahia';

/**
 * Fuso da unidade da sessão (REI-830). O servidor manda `unitTimeZone` em `/auth/session`, e o shell o aplica aqui
 * antes de mostrar as telas: toda conta de dia e todo formatador deste arquivo passam a usá-lo. Só o navegador troca
 * o fuso: no servidor o módulo é dividido entre requisições de unidades diferentes, então a renderização do servidor
 * fica no fuso padrão. As telas leem os dados no navegador; texto com data desenhado no servidor precisa de
 * `suppressHydrationWarning`, porque a hidratação não corrige texto diferente (o banner de suporte faz isso).
 */
let courtZone = COURT_TIME_ZONE;

/** O fuso em que as datas estão sendo cortadas e mostradas agora. */
export const courtTimeZone = (): string => courtZone;

/** Nome IANA que o `Intl` deste navegador conhece. */
export function isKnownTimeZone(zone: unknown): zone is string {
  if (typeof zone !== 'string' || zone.length === 0 || zone.length > 64) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/** Passa a usar o fuso da unidade; um valor ausente ou desconhecido volta ao padrão. Devolve o fuso aplicado. */
export function applyCourtTimeZone(zone: string | null | undefined): string {
  if (typeof window === 'undefined') return courtZone;
  courtZone = isKnownTimeZone(zone) ? zone : COURT_TIME_ZONE;
  return courtZone;
}

/** Só para testes: troca o fuso também fora do navegador. */
export function setCourtTimeZoneForTests(zone: string): void {
  courtZone = isKnownTimeZone(zone) ? zone : COURT_TIME_ZONE;
}

/** `AAAA-MM-DD`, dia no calendário da unidade. */
export type CivilDay = string;
export type Instant = Date | string | number;

const DAY_MS = 86_400_000;
const MINUTE_MS = 60_000;
const asDate = (value: Instant): Date => (value instanceof Date ? value : new Date(value));
const pad = (value: number) => String(value).padStart(2, '0');

export function civilDay(year: number, month: number, day: number): CivilDay {
  return `${String(year).padStart(4, '0')}-${pad(month + 1)}-${pad(day)}`;
}

/** Meia-noite local do dia civil, só como suporte das contas do date-fns. */
const support = (day: CivilDay): Date => parseISO(day);
const fromSupport = (date: Date): CivilDay => civilDay(date.getFullYear(), date.getMonth(), date.getDate());

type WallClock = { year: number; month: number; day: number; hour: number; minute: number; second: number };
const wallFormats = new Map<string, Intl.DateTimeFormat>();
function wallFormat(): Intl.DateTimeFormat {
  let found = wallFormats.get(courtZone);
  if (!found) {
    found = new Intl.DateTimeFormat('en-US', {
      timeZone: courtZone, hourCycle: 'h23',
      year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
    });
    wallFormats.set(courtZone, found);
  }
  return found;
}
/** O instante lido no relógio da unidade. */
function wallClock(date: Date): WallClock {
  const parts = wallFormat().formatToParts(date);
  const part = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((item) => item.type === type)?.value);
  return { year: part('year'), month: part('month') - 1, day: part('day'), hour: part('hour'), minute: part('minute'), second: part('second') };
}
const wallAsUtc = (wall: WallClock): number => Date.UTC(wall.year, wall.month, wall.day, wall.hour, wall.minute, wall.second);
/** Quanto a unidade está à frente de UTC nesse instante, em minutos (-180 na Bahia, -240 em Manaus). */
const offsetAt = (time: number): number => Math.round((wallAsUtc(wallClock(new Date(time))) - Math.floor(time / 1000) * 1000) / MINUTE_MS);
/** O instante em que o relógio da unidade marca essa hora. */
function courtInstant(wall: WallClock): number {
  const guess = wallAsUtc(wall);
  const first = guess - offsetAt(guess) * MINUTE_MS;
  return guess - offsetAt(first) * MINUTE_MS;
}
const offsetLabel = (minutes: number) => `${minutes < 0 ? '-' : '+'}${pad(Math.floor(Math.abs(minutes) / 60))}:${pad(Math.abs(minutes) % 60)}`;

/** O dia civil em que o instante cai, no fuso da unidade. */
export function courtDay(instant: Instant): CivilDay {
  const wall = wallClock(asDate(instant));
  return civilDay(wall.year, wall.month, wall.day);
}

/** Hoje no fuso da unidade, no formato de um campo de data. */
export const todayInCourt = (now: Instant = new Date()): CivilDay => courtDay(now);

export const addDays = (day: CivilDay, count: number): CivilDay => fromSupport(addDaysFn(support(day), count));

/** Primeiro dia do mês, `offset` meses depois do mês do dia dado. */
export const monthStart = (day: CivilDay, offset = 0): CivilDay => fromSupport(startOfMonth(addMonthsFn(support(day), offset)));

/** Dias de calendário de `from` até `to` (negativo quando `to` vem antes). */
export const daysBetween = (from: CivilDay, to: CivilDay): number => differenceInCalendarDays(support(to), support(from));

/** Dia da semana, de 0 (domingo) a 6 (sábado). */
export const weekdayOf = (day: CivilDay): number => getDay(support(day));

/** Quantos dias tem o mês (`month` de 0 a 11). */
export const daysInMonth = (year: number, month: number): number => getDaysInMonth(new Date(year, month, 1));

/** O instante `count` dias corridos depois, com a mesma hora de relógio na unidade. */
export function addCalendarDays(instant: Instant, count: number): Date {
  const wall = wallClock(asDate(instant));
  const [year, month, day] = addDays(civilDay(wall.year, wall.month, wall.day), count).split('-').map(Number);
  return new Date(courtInstant({ ...wall, year: year!, month: month! - 1, day: day! }) + (asDate(instant).getTime() % 1000));
}

/** Dias inteiros (24 horas cada) que passaram de `since` até `until`, arredondando para baixo. */
export const elapsedDays = (since: Instant, until: Instant = new Date()): number =>
  Math.floor((asDate(until).getTime() - asDate(since).getTime()) / DAY_MS);

/** Começo do dia civil na unidade, como ISO com o deslocamento do fuso (por exemplo `2026-12-14T00:00:00-03:00`). */
export function courtMidnight(day: CivilDay): string {
  const [year, month, date] = day.split('-').map(Number);
  const time = courtInstant({ year: year!, month: month! - 1, day: date!, hour: 0, minute: 0, second: 0 });
  const wall = wallClock(new Date(time));
  return `${civilDay(wall.year, wall.month, wall.day)}T${pad(wall.hour)}:${pad(wall.minute)}:${pad(wall.second)}${offsetLabel(offsetAt(time))}`;
}

/**
 * Meio-dia do dia civil na unidade, como ISO com o deslocamento do fuso (`2026-12-14T12:00:00-03:00` na Bahia). Um prazo
 * digitado só com o dia vale o dia inteiro, e o meio-dia fica no mesmo dia em qualquer fuso vizinho.
 */
export function courtNoon(day: CivilDay): string {
  const [year, month, date] = day.split('-').map(Number);
  const time = courtInstant({ year: year!, month: month! - 1, day: date!, hour: 12, minute: 0, second: 0 });
  const wall = wallClock(new Date(time));
  return `${civilDay(wall.year, wall.month, wall.day)}T${pad(wall.hour)}:${pad(wall.minute)}:${pad(wall.second)}${offsetLabel(offsetAt(time))}`;
}

/** O texto de um campo `datetime-local` (`AAAA-MM-DDTHH:MM`) lido como hora de relógio na unidade. */
export function fromCourtLocal(value: string): Date {
  const [day = '', time = '00:00'] = value.split('T');
  const [year, month, date] = day.split('-').map(Number);
  const [hour = 0, minute = 0, second = 0] = time.split(':').map(Number);
  return new Date(courtInstant({ year: year!, month: month! - 1, day: date!, hour, minute, second }));
}

/** Um instante no formato de um campo `datetime-local`, com a hora de relógio da unidade. */
export function toCourtLocal(instant: Instant): string {
  const wall = wallClock(asDate(instant));
  return `${civilDay(wall.year, wall.month, wall.day)}T${pad(wall.hour)}:${pad(wall.minute)}`;
}

const formatters = new Map<string, Intl.DateTimeFormat>();
function formatter(options: Intl.DateTimeFormatOptions, timeZone: string): Intl.DateTimeFormat {
  const key = `${timeZone}|${JSON.stringify(options)}`;
  let found = formatters.get(key);
  if (!found) { found = new Intl.DateTimeFormat('pt-BR', { ...options, timeZone }); formatters.set(key, found); }
  return found;
}

/** Um instante em pt-BR, no fuso da unidade. Sem opções, sai como `toLocaleString` (`14/12/2026, 21:03:05`). */
export function formatInCourt(instant: Instant, options: Intl.DateTimeFormatOptions = { dateStyle: 'short', timeStyle: 'medium' }): string {
  const date = asDate(instant);
  return Number.isNaN(date.getTime()) ? '' : formatter(options, courtZone).format(date);
}

/** Só a data do instante, `14/12/2026`, no fuso da unidade. */
export const formatCourtDate = (instant: Instant): string => formatInCourt(instant, { dateStyle: 'short' });
/** Data e hora curtas, `14/12/2026, 21:03`. */
export const formatCourtMoment = (instant: Instant): string => formatInCourt(instant, { dateStyle: 'short', timeStyle: 'short' });
/** Só a hora, `21:03`. */
export const formatCourtClock = (instant: Instant): string => formatInCourt(instant, { hour: '2-digit', minute: '2-digit' });
/** Dia e mês, `14/12`. */
export const formatCourtDayMonth = (instant: Instant): string => formatInCourt(instant, { day: '2-digit', month: '2-digit' });

/** Um dia civil em pt-BR. Formata em UTC de propósito: o dia não tem hora, e nenhum fuso pode trocá-lo. */
export const formatCivilDay = (day: CivilDay, options: Intl.DateTimeFormatOptions = { dateStyle: 'short' }): string =>
  formatter(options, 'UTC').format(new Date(`${day}T12:00:00Z`));

/** "Hoje" ou "Ontem" quando o dia é um desses no calendário da unidade; senão null. */
export function relativeDay(day: CivilDay, now: Instant = new Date()): 'Hoje' | 'Ontem' | null {
  const today = todayInCourt(now);
  if (day === today) return 'Hoje';
  if (day === addDays(today, -1)) return 'Ontem';
  return null;
}
