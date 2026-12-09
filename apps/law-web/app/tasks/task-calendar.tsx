'use client';

import type { LawTaskList, LawTaskListRow } from '@fokus/contracts';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { lawGet } from '../../lib/law-api';
import { addDays, addMonths, calendarDays } from './calendar-days';
import { plural } from './format';
import { todayInCourt } from './schedule';
import {
  CALENDAR_DISCLAIMER,
  CALENDAR_LEGEND,
  CALENDAR_NATURE,
  calendarBucketCounts,
  calendarDayLabel,
  calendarListSections,
  calendarMarking,
  calendarTaskLabel,
  isCalendarFocusKey,
  moveCalendarFocus,
  syncSelectionToPeriod,
  type CalendarLayout,
} from './task-calendar-model';
import { ToolMenu } from './tool-menu';
import { useNow } from './use-now';
import { StreamIcon } from '../stream-icon';

const PAGE_SIZE = 100;
const MAX_PAGES = 5;
const NEAR_STORAGE = 'law.calendar-near-days';
const LAYOUT_STORAGE = 'law.calendar-layout';
const NEAR_CHOICES = [1, 2, 3, 5, 7, 15];
const DEFAULT_NEAR = 3;

const weekdays = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const monthName = new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC', month: 'long', year: 'numeric' });
const longDay = new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC', day: 'numeric', month: 'long' });
const utc = (day: string) => new Date(`${day}T00:00:00.000Z`);

function readNear(): number {
  try {
    const stored = Number(window.localStorage.getItem(NEAR_STORAGE));
    return NEAR_CHOICES.includes(stored) ? stored : DEFAULT_NEAR;
  } catch {
    return DEFAULT_NEAR;
  }
}

function readLayout(): CalendarLayout {
  try {
    const stored = window.localStorage.getItem(LAYOUT_STORAGE);
    return stored === 'list' ? 'list' : 'grid';
  } catch {
    return 'grid';
  }
}

type Read = { key: string; rows: LawTaskListRow[]; total: number; failed: boolean };

/** Every task of the period that matches the filters, a few pages at most. */
async function readPeriod(path: string): Promise<{ rows: LawTaskListRow[]; total: number }> {
  const rows: LawTaskListRow[] = [];
  let total = 0;
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const list = await lawGet<LawTaskList>(`${path}&page=${page}&pageSize=${PAGE_SIZE}`);
    rows.push(...list.items);
    total = list.total;
    if (rows.length >= total || list.items.length === 0) break;
  }
  return { rows, total };
}

export type TaskCalendarProps = {
  spaceId: string;
  /** Search and filters of the list, as a query string. */
  filters: string;
  /** Changes whenever the list is read again, so the calendar follows it. */
  stamp: unknown;
  onOpen: (row: LawTaskListRow) => void;
};

/** The tasks of the list by due date, in calendar days, with a list alternative. */
function MarkIcon({ mark }: { mark: string }) {
  if (mark === 'overdue') return <StreamIcon name="Calendar-Disable-1--Streamline-Ultimate.png" />;
  if (mark === 'critical') return <StreamIcon name="Calendar-Skull--Streamline-Ultimate.png" />;
  if (mark === 'closed') return <StreamIcon name="Single-Man-Actions-Check-1--Streamline-Ultimate.png" />;
  return <StreamIcon name="Calendar-Warning--Streamline-Ultimate.png" />;
}

export function TaskCalendar({ spaceId, filters, stamp, onOpen }: TaskCalendarProps) {
  const today = todayInCourt(useNow());
  const [mode, setMode] = useState<'month' | 'week'>('month');
  const [layout, setLayout] = useState<CalendarLayout>(readLayout);
  const [anchor, setAnchor] = useState(today);
  const [near, setNear] = useState(readNear);
  const [read, setRead] = useState<Read | null>(null);
  const [selectedDay, setSelectedDay] = useState<string | null>(today);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [focusDay, setFocusDay] = useState(today);
  const gridId = useId();
  const dayRefs = useRef(new Map<string, HTMLElement>());
  const days = calendarDays(anchor, mode);
  const query = new URLSearchParams(filters);
  query.delete('page');
  query.delete('pageSize');
  // The visible calendar interval narrows, rather than replaces, the user's date filters.
  const from = query.get('dueFrom');
  const to = query.get('dueTo');
  query.set('dueFrom', from && from > days[0]! ? from : days[0]!);
  query.set('dueTo', to && to < days[days.length - 1]! ? to : days[days.length - 1]!);
  query.set('sort', 'due');
  const path = `/workspaces/${encodeURIComponent(spaceId)}/tasks?${query.toString()}`;

  useEffect(() => {
    let active = true;
    readPeriod(path).then(
      (result) => { if (active) setRead({ key: path, ...result, failed: false }); },
      () => { if (active) setRead({ key: path, rows: [], total: 0, failed: true }); },
    );
    return () => { active = false; };
    // The server classifies deadlines against the current court day, so a new day reads them again.
  }, [path, stamp, today]);

  const current = read?.key === path ? read : null;
  const byDay = new Map<string, LawTaskListRow[]>();
  for (const row of current?.rows ?? []) {
    if (!row.dueAt) continue;
    const day = todayInCourt(new Date(row.dueAt));
    byDay.set(day, [...(byDay.get(day) ?? []), row]);
  }

  const visibleSelection = syncSelectionToPeriod(selectedDay, selectedTaskId, days, byDay);
  const visibleFocus = days.includes(focusDay) ? focusDay : (visibleSelection.day ?? days[0] ?? today);
  const title = mode === 'month' ? monthName.format(utc(anchor)) : `${longDay.format(utc(days[0]!))} a ${longDay.format(utc(days[6]!))}`;
  const step = (direction: -1 | 1) => setAnchor(mode === 'month' ? addMonths(anchor, direction) : addDays(anchor, 7 * direction));
  const choose = (value: number) => {
    setNear(value);
    try { window.localStorage.setItem(NEAR_STORAGE, String(value)); } catch { /* the choice just is not kept */ }
  };
  const chooseLayout = (value: CalendarLayout) => {
    setLayout(value);
    try { window.localStorage.setItem(LAYOUT_STORAGE, value); } catch { /* the choice just is not kept */ }
  };
  const focusDayButton = (day: string) => {
    setFocusDay(day);
    requestAnimationFrame(() => dayRefs.current.get(day)?.focus());
  };
  const selectDay = (day: string, taskId: string | null = null) => {
    setSelectedDay(day);
    setSelectedTaskId(taskId);
    setFocusDay(day);
  };
  const openTask = (day: string, row: LawTaskListRow) => {
    selectDay(day, row.id);
    onOpen(row);
  };
  const buckets = calendarBucketCounts(current?.rows ?? []);
  const listSections = calendarListSections(days, byDay, today, visibleSelection.day, anchor.slice(0, 7), mode);

  const onGridKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!isCalendarFocusKey(event.key)) return;
    const index = days.indexOf(visibleFocus);
    const next = moveCalendarFocus(days.length, index < 0 ? 0 : index, event.key, mode);
    if (next === null) return;
    event.preventDefault();
    const day = days[next]!;
    if (event.key === 'Home' || event.key === 'End' || event.key.startsWith('Page')) {
      selectDay(day, null);
      focusDayButton(day);
      return;
    }
    focusDayButton(day);
  };

  return (
    <div className="task-calendar-area">
      <div className="task-calendar-bar">
        <button type="button" className="task-calendar-bar__step" aria-label="Anterior" onClick={() => step(-1)}><StreamIcon name="Keyboard-Arrow-Right--Streamline-Ultimate.png" rotate={180} className="chevron" /></button>
        <h3 aria-live="polite">{title}</h3>
        <button type="button" className="task-calendar-bar__step" aria-label="Próximo" onClick={() => step(1)}><StreamIcon name="Keyboard-Arrow-Right--Streamline-Ultimate.png" className="chevron" /></button>
        <span className="task-calendar-bar__spacer" />
        <div className="task-calendar-bar__layouts" role="group" aria-label="Apresentação do calendário">
          <button type="button" aria-pressed={layout === 'grid'} onClick={() => chooseLayout('grid')}>Grade</button>
          <button type="button" aria-pressed={layout === 'list'} onClick={() => chooseLayout('list')}>Lista</button>
        </div>
        <ToolMenu label="Visualização">
          <span className="tool-menu__label">Modo</span>
          {([['month', 'Mensal'], ['week', 'Semanal']] as const).map(([code, text]) => (
            <button type="button" key={code} aria-pressed={mode === code} data-close-menu onClick={() => setMode(code)}>{text}</button>
          ))}
          <hr className="tool-menu__sep" />
          <button type="button" data-close-menu onClick={() => { setAnchor(today); selectDay(today); }}>Ir para hoje</button>
          <span className="tool-menu__label">Destacar próximas em</span>
          {NEAR_CHOICES.map((value) => (
            <button type="button" key={value} aria-pressed={near === value} data-close-menu onClick={() => choose(value)}>{plural(value, 'dia', 'dias')}</button>
          ))}
        </ToolMenu>
      </div>
      <p className="task-calendar-note">{CALENDAR_NATURE} {CALENDAR_DISCLAIMER}</p>
      <p className="task-calendar-legend" aria-label="Legenda de vencimentos"><StreamIcon name="Calendar-Disable-1--Streamline-Ultimate.png" /> vencida · <StreamIcon name="Calendar-Skull--Streamline-Ultimate.png" /> crítica · <StreamIcon name="Calendar-Warning--Streamline-Ultimate.png" /> vence hoje · futuro · <StreamIcon name="Single-Man-Actions-Check-1--Streamline-Ultimate.png" /> encerrada
        {current && !current.failed && (
          <span className="task-muted"> · {buckets.overdue} vencida(s), {buckets.today} hoje, {buckets.future} futuro(s)</span>
        )}
      </p>
      {!current && <p className="task-muted" role="status">Carregando o período…</p>}
      {current?.failed && <p className="panel-error" role="alert">Não foi possível carregar o período.</p>}
      {current && !current.failed && current.total > current.rows.length && (
        <p className="panel-error" role="alert">Há {current.total} tarefas no período e {current.rows.length} aparecem. Use os filtros para reduzir.</p>
      )}
      {current && !current.failed && current.total === 0 && <p className="task-muted" role="status">Nenhuma tarefa vence neste período.</p>}

      {layout === 'grid' ? (
        <div className="task-calendar-scroll" onKeyDown={onGridKeyDown}>
          <div
            id={gridId}
            className={`task-calendar task-calendar--${mode}`}
            role="grid"
            aria-label={`Prazos: ${title}`}
          >
            <div className="task-calendar__weekdays" role="row">
              {weekdays.map((name) => (
                <div key={name} className="task-calendar__weekday" role="columnheader">{name}</div>
              ))}
            </div>
            {chunkWeeks(days).map((week) => (
              <div key={week[0]} className="task-calendar__week" role="row">
                {week.map((day) => {
                  const rows = byDay.get(day) ?? [];
                  const outside = mode === 'month' && day.slice(0, 7) !== anchor.slice(0, 7);
                  const label = calendarDayLabel(day, today, rows.length, { outside });
                  const selected = visibleSelection.day === day;
                  return (
                    <div
                      key={day}
                      role="gridcell"
                      className={[
                        'task-calendar__day',
                        day === today ? 'is-today' : '',
                        outside ? 'is-outside' : '',
                        selected ? 'is-selected' : '',
                      ].filter(Boolean).join(' ')}
                      aria-selected={selected}
                      aria-label={label.accessible}
                    >
                      <button
                        type="button"
                        className="task-calendar__day-btn"
                        tabIndex={visibleFocus === day ? 0 : -1}
                        aria-current={day === today ? 'date' : undefined}
                        aria-pressed={selected}
                        ref={(node) => {
                          if (node) dayRefs.current.set(day, node);
                          else dayRefs.current.delete(day);
                        }}
                        onFocus={() => setFocusDay(day)}
                        onClick={() => selectDay(day)}
                      >
                        <time dateTime={day} aria-hidden="true">{label.number}</time>
                        {day === today && <span className="task-calendar__today-tag" aria-hidden="true">hoje</span>}
                        <span className="visually-hidden">{label.long}</span>
                      </button>
                      {rows.map((row) => {
                        const marking = calendarMarking(row, near);
                        const taskSelected = visibleSelection.taskId === row.id;
                        return (
                          <button
                            type="button"
                            key={row.id}
                            className={`task-calendar__task task-due--${marking.tone}${taskSelected ? ' is-selected' : ''}`}
                            aria-label={calendarTaskLabel(row.title, marking, label.long)}
                            aria-current={taskSelected ? 'true' : undefined}
                            title={`${row.cnj} · ${row.title} · ${marking.text}`}
                            onClick={() => openTask(day, row)}
                          >
                            {marking.mark && <span aria-hidden="true"><MarkIcon mark={marking.mark} /> </span>}
                            <span className="task-calendar__status" aria-hidden="true">{marking.text}</span>
                            {' '}
                            {row.title}
                          </button>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="task-calendar-list" role="list" aria-label={`Lista de prazos: ${title}`}>
          {listSections.length === 0 && current && !current.failed && (
            <p className="task-muted" role="status">Nenhum vencimento para listar neste período.</p>
          )}
          {listSections.map((section) => {
            const selected = visibleSelection.day === section.day;
            return (
              <section
                key={section.day}
                className={`task-calendar-list__day${selected ? ' is-selected' : ''}${section.day === today ? ' is-today' : ''}`}
                role="listitem"
                aria-labelledby={`${gridId}-${section.day}`}
              >
                <header className="task-calendar-list__head">
                  <button
                    type="button"
                    id={`${gridId}-${section.day}`}
                    className="task-calendar-list__day-btn"
                    aria-pressed={selected}
                    onClick={() => selectDay(section.day)}
                  >
                    <time dateTime={section.day}>{section.label.long}</time>
                    {section.day === today && <span className="task-calendar__today-tag">hoje</span>}
                  </button>
                  <span className="task-muted">{plural(section.rows.length, 'tarefa', 'tarefas')}</span>
                </header>
                {section.rows.length === 0 ? (
                  <p className="task-muted">Nenhuma tarefa neste dia.</p>
                ) : (
                  <ul className="task-calendar-list__tasks">
                    {section.rows.map((row) => {
                      const marking = calendarMarking(row, near);
                      const taskSelected = visibleSelection.taskId === row.id;
                      return (
                        <li key={row.id}>
                          <button
                            type="button"
                            className={`task-calendar__task task-due--${marking.tone}${taskSelected ? ' is-selected' : ''}`}
                            aria-label={calendarTaskLabel(row.title, marking, section.label.long)}
                            aria-current={taskSelected ? 'true' : undefined}
                            title={`${row.cnj} · ${row.title} · ${marking.text}`}
                            onClick={() => openTask(section.day, row)}
                          >
                            {marking.mark && <span aria-hidden="true"><MarkIcon mark={marking.mark} /> </span>}
                            <span className="task-calendar__status" aria-hidden="true">{marking.text}</span>
                            {' '}
                            {row.title}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}

function chunkWeeks(days: readonly string[]): string[][] {
  const weeks: string[][] = [];
  for (let index = 0; index < days.length; index += 7) {
    weeks.push(days.slice(index, index + 7));
  }
  return weeks;
}
