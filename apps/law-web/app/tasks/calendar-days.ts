// Calendar days as YYYY-MM-DD text; arithmetic happens in UTC so no time zone shifts a day.
const DAY_MS = 86_400_000;

const asDate = (day: string) => new Date(`${day}T00:00:00.000Z`);
const asDay = (date: Date) => date.toISOString().slice(0, 10);

export const addDays = (day: string, count: number): string => asDay(new Date(asDate(day).getTime() + count * DAY_MS));

export function addMonths(day: string, count: number): string {
  const date = asDate(day);
  return asDay(new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + count, 1)));
}

/** Whole weeks, Sunday to Saturday, that cover the month or the week of the given day. */
export function calendarDays(anchor: string, mode: 'month' | 'week'): string[] {
  const first = mode === 'month' ? `${anchor.slice(0, 7)}-01` : anchor;
  const last = mode === 'month' ? addDays(addMonths(anchor, 1), -1) : anchor;
  const start = addDays(first, -asDate(first).getUTCDay());
  const end = addDays(last, 6 - asDate(last).getUTCDay());
  const days: string[] = [];
  for (let day = start; day <= end; day = addDays(day, 1)) days.push(day);
  return days;
}
