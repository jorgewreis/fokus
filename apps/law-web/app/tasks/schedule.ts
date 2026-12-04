export const MAX_DUE_DAYS = 3650;
const DAY_MS = 86_400_000;
const dateFormat = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Bahia' });

/** Calendar days as typed: a whole number, zero or more. */
export function parseDays(value: string): number | null {
  if (!/^\d{1,4}$/.test(value.trim())) return null;
  const days = Number(value.trim());
  return days <= MAX_DUE_DAYS ? days : null;
}

/** The expected conclusion date, in the court's time zone. The date itself is never typed. */
export function forecastLabel(start: Date, value: string): string | null {
  const days = parseDays(value);
  return days === null || Number.isNaN(start.getTime()) ? null : dateFormat.format(new Date(start.getTime() + days * DAY_MS));
}

/** Today in the court's time zone, in the format of a date field. */
export const todayInCourt = (now: Date): string => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bahia' }).format(now);
