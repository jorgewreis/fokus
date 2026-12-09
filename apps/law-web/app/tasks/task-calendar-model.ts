import type { LawTaskListRow } from '@fokus/contracts';
import { DEADLINE_DISCLAIMER, DEADLINE_NATURE } from './deadline-presentation-model';
import { plural } from './format';
import { DEADLINE_LABEL, DEADLINE_STATES, deadlineState, type DeadlineState } from './deadline-state';

export type CalendarLayout = 'grid' | 'list';
export type CalendarMode = 'month' | 'week';

export type CalendarMarking = {
  /** CSS tone reused by `.task-due--*`. */
  tone: 'overdue' | 'today' | 'upcoming' | 'closed';
  /** Estado visual do prazo (ícone de calendário). */
  mark: DeadlineState;
  /** Visible and spoken status: vencida / vence hoje / futuro / encerrada. */
  text: string;
  /** Future item inside the local "próximo" window. */
  near: boolean;
};

export type CalendarDayLabel = {
  /** Absolute ISO calendar day YYYY-MM-DD. */
  day: string;
  /** Spoken/visible long form with weekday and year. */
  long: string;
  /** Compact visible day-of-month number. */
  number: string;
  /** Assistive label including today / outside / task count. */
  accessible: string;
};

export type CalendarListSection = {
  day: string;
  label: CalendarDayLabel;
  rows: readonly LawTaskListRow[];
};

const longDay = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'UTC',
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});

const utc = (day: string) => new Date(`${day}T00:00:00.000Z`);

export const CALENDAR_NATURE = DEADLINE_NATURE;
export const CALENDAR_DISCLAIMER = DEADLINE_DISCLAIMER;
export const CALENDAR_LEGEND = DEADLINE_STATES.map((state) => DEADLINE_LABEL[state]).join(' · ');

/** Textual bucket for a due status: overdue, today, future, or closed. */
export function calendarMarking(
  row: Pick<LawTaskListRow, 'dueStatus' | 'daysUntilDue'> & { stage?: { category: string } },
  nearDays: number,
): CalendarMarking {
  const mark = deadlineState({ dueStatus: row.dueStatus, daysUntilDue: row.daysUntilDue, stageCategory: row.stage?.category }, nearDays);
  if (row.dueStatus === 'closed') {
    return { tone: 'closed', mark, text: 'encerrada', near: false };
  }
  if (row.dueStatus === 'overdue') {
    return { tone: 'overdue', mark, text: 'vencida', near: false };
  }
  if (row.dueStatus === 'today' || row.daysUntilDue === 0) {
    return { tone: 'today', mark, text: 'vence hoje', near: false };
  }
  const near = row.daysUntilDue !== null && row.daysUntilDue <= nearDays;
  return { tone: 'upcoming', mark, text: 'futuro', near };
}

/** Readable day label with weekday and year for assistive tech and the list. */
export function calendarDayLabel(
  day: string,
  today: string,
  taskCount: number,
  options: { outside?: boolean } = {},
): CalendarDayLabel {
  const long = longDay.format(utc(day));
  const parts = [long];
  if (day === today) parts.push('hoje');
  if (options.outside) parts.push('fora do mês');
  parts.push(plural(taskCount, 'tarefa', 'tarefas'));
  return {
    day,
    long,
    number: String(Number(day.slice(8))),
    accessible: parts.join(', '),
  };
}

/** Groups the period chronologically for the list alternative. Empty days are omitted unless selected. */
export function calendarListSections(
  days: readonly string[],
  byDay: ReadonlyMap<string, readonly LawTaskListRow[]>,
  today: string,
  selectedDay: string | null,
  anchorMonth: string,
  mode: CalendarMode,
): CalendarListSection[] {
  const wanted = new Set<string>();
  for (const day of days) {
    if ((byDay.get(day)?.length ?? 0) > 0) wanted.add(day);
  }
  if (selectedDay && days.includes(selectedDay)) wanted.add(selectedDay);
  return [...wanted].sort().map((day) => {
    const rows = byDay.get(day) ?? [];
    const outside = mode === 'month' && day.slice(0, 7) !== anchorMonth;
    return {
      day,
      label: calendarDayLabel(day, today, rows.length, { outside }),
      rows,
    };
  });
}

/** Spoken task control label: title, status, and absolute due day. */
export function calendarTaskLabel(
  title: string,
  marking: CalendarMarking,
  dayLabel: string,
): string {
  return `${title}, ${marking.text}, prazo gerencial ${dayLabel}`;
}

type FocusKey = 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown' | 'Home' | 'End' | 'PageUp' | 'PageDown';

/** Roving focus inside a Sunday–Saturday grid (7 columns). Returns the next index or null. */
export function moveCalendarFocus(
  length: number,
  index: number,
  key: FocusKey,
  mode: CalendarMode,
): number | null {
  if (length <= 0 || index < 0 || index >= length) return null;
  const columns = 7;
  switch (key) {
    case 'ArrowLeft':
      return index > 0 ? index - 1 : index;
    case 'ArrowRight':
      return index < length - 1 ? index + 1 : index;
    case 'ArrowUp':
      return index >= columns ? index - columns : index;
    case 'ArrowDown':
      return index + columns < length ? index + columns : index;
    case 'Home':
      return mode === 'week' ? 0 : index - (index % columns);
    case 'End':
      return mode === 'week' ? length - 1 : Math.min(length - 1, index - (index % columns) + (columns - 1));
    case 'PageUp':
      return Math.max(0, index - columns * 4);
    case 'PageDown':
      return Math.min(length - 1, index + columns * 4);
  }
}

export function isCalendarFocusKey(key: string): key is FocusKey {
  return (
    key === 'ArrowLeft'
    || key === 'ArrowRight'
    || key === 'ArrowUp'
    || key === 'ArrowDown'
    || key === 'Home'
    || key === 'End'
    || key === 'PageUp'
    || key === 'PageDown'
  );
}

/** Keeps selection inside the visible period when the anchor moves. */
export function syncSelectionToPeriod(
  selectedDay: string | null,
  selectedTaskId: string | null,
  days: readonly string[],
  byDay: ReadonlyMap<string, readonly LawTaskListRow[]>,
): { day: string | null; taskId: string | null } {
  if (selectedTaskId) {
    for (const day of days) {
      if ((byDay.get(day) ?? []).some((row) => row.id === selectedTaskId)) {
        return { day, taskId: selectedTaskId };
      }
    }
  }
  if (selectedDay && days.includes(selectedDay)) {
    return { day: selectedDay, taskId: null };
  }
  return { day: null, taskId: null };
}

/** Counts used by the legend for the loaded period. */
export function calendarBucketCounts(rows: readonly Pick<LawTaskListRow, 'dueStatus'>[]): {
  overdue: number;
  today: number;
  future: number;
  closed: number;
} {
  let overdue = 0;
  let today = 0;
  let future = 0;
  let closed = 0;
  for (const row of rows) {
    if (row.dueStatus === 'overdue') overdue += 1;
    else if (row.dueStatus === 'today') today += 1;
    else if (row.dueStatus === 'closed') closed += 1;
    else future += 1;
  }
  return { overdue, today, future, closed };
}
