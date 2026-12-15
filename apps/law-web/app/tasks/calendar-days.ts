import { addDays, monthStart, weekdayOf } from '../../lib/dates';

/** Whole weeks, Sunday to Saturday, that cover the month or the week of the given day. */
export function calendarDays(anchor: string, mode: 'month' | 'week'): string[] {
  const first = mode === 'month' ? monthStart(anchor) : anchor;
  const last = mode === 'month' ? addDays(monthStart(anchor, 1), -1) : anchor;
  const start = addDays(first, -weekdayOf(first));
  const end = addDays(last, 6 - weekdayOf(last));
  const days: string[] = [];
  for (let day = start; day <= end; day = addDays(day, 1)) days.push(day);
  return days;
}
