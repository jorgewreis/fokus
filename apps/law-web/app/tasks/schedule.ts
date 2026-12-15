import { addCalendarDays, formatCourtDate } from '../../lib/dates';
export const MAX_DUE_DAYS = 3650;

/** Calendar days as typed: a whole number, zero or more. */
export function parseDays(value: string): number | null {
  if (!/^\d{1,4}$/.test(value.trim())) return null;
  const days = Number(value.trim());
  return days <= MAX_DUE_DAYS ? days : null;
}

/** The expected conclusion date, in the court's time zone. The date itself is never typed. */
export function forecastLabel(start: Date, value: string): string | null {
  const days = parseDays(value);
  return days === null || Number.isNaN(start.getTime()) ? null : formatCourtDate(addCalendarDays(start, days));
}

