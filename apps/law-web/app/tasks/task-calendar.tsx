'use client';

import { tipProps } from '../hint-layer';
import type { LawTaskList, LawTaskListRow } from '@fokus/contracts';
import { useQuery } from '@tanstack/react-query';
import { useId, useRef, useState, type KeyboardEvent } from 'react';
import { lawGet } from '../../lib/law-api';
import { lawQuery, useRefetchWhenChanged } from '../../lib/law-query';
import { addDays, courtDay, formatCivilDay, monthStart, todayInCourt } from '../../lib/dates';
import { calendarDays } from './calendar-days';
import { plural, shortPersonName } from './format';
import {
  CALENDAR_DISCLAIMER,
  CALENDAR_NATURE,
  calendarBucketCounts,
  calendarDayLabel,
  calendarListSections,
  calendarMarking,
  calendarOffDays,
  calendarSummary,
  calendarTaskLabel,
  isCalendarFocusKey,
  moveCalendarFocus,
  syncSelectionToPeriod,
  type CalendarLayout,
  type CalendarOffEvent,
} from './task-calendar-model';
import { useNow } from './use-now';
import { Icon, LoadingState } from '@fokus/ui';
import { type DeadlineState } from './deadline-state';
import { DeadlineIcon } from '../law-icons';
import { TaskTitle } from './task-title';
import './task-calendar.css';

const PAGE_SIZE = 100;
const MAX_PAGES = 5;
const LAYOUT_STORAGE = 'law.calendar-layout';
/** Prazo próximo é fixo em 3 dias corridos (decisão do projeto); não há ajuste por usuário. */
const NEAR_DAYS = 3;

const weekdays = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const LONG_DAY: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'long' };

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
function MarkIcon({ mark }: { mark: DeadlineState }) {
  return <DeadlineIcon state={mark} />;
}

export function TaskCalendar({ spaceId, filters, stamp, onOpen }: TaskCalendarProps) {
  const today = todayInCourt(useNow());
  const [mode, setMode] = useState<'month' | 'week'>('month');
  const [layout, setLayout] = useState<CalendarLayout>(readLayout);
  const [anchor, setAnchor] = useState(today);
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

  // The server classifies deadlines against the current court day, so a new day reads them again (the day is in the key).
  const period = useQuery({ queryKey: ['law-calendar', path, today], queryFn: () => readPeriod(path), staleTime: 0, refetchOnWindowFocus: false });
  useRefetchWhenChanged(stamp, period.refetch);
  const current: Read | null = period.isSuccess ? { key: path, ...period.data, failed: false }
    : period.isError ? { key: path, rows: [], total: 0, failed: true } : null;
  // Recesso e feriados vêm da Agenda da unidade; sem ela, o calendário segue sem as marcas.
  const offDays = calendarOffDays(useQuery(lawQuery<CalendarOffEvent[]>(`/agenda/events?from=${days[0]}&to=${days[days.length - 1]}`)).data ?? [], days);
  const byDay = new Map<string, LawTaskListRow[]>();
  for (const row of current?.rows ?? []) {
    if (!row.dueAt) continue;
    const day = courtDay(row.dueAt);
    byDay.set(day, [...(byDay.get(day) ?? []), row]);
  }

  const visibleSelection = syncSelectionToPeriod(selectedDay, selectedTaskId, days, byDay);
  const visibleFocus = days.includes(focusDay) ? focusDay : (visibleSelection.day ?? days[0] ?? today);
  const title = mode === 'month' ? formatCivilDay(anchor, { month: 'long', year: 'numeric' }) : `${formatCivilDay(days[0]!, LONG_DAY)} a ${formatCivilDay(days[6]!, LONG_DAY)}`;
  const step = (direction: -1 | 1) => setAnchor(mode === 'month' ? monthStart(anchor, direction) : addDays(anchor, 7 * direction));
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
  const summary = calendarSummary(calendarBucketCounts(current?.rows ?? []));
  const chosenRows = visibleSelection.day ? byDay.get(visibleSelection.day) ?? [] : [];
  const listSections = calendarListSections(days, byDay, today, anchor.slice(0, 7), mode);

  /** A tarefa na lista do dia: o que é, de qual processo e com quem está. O estado só é escrito quando pede atenção. */
  const item = (day: string, dayLabel: string, row: LawTaskListRow) => {
    const marking = calendarMarking(row, NEAR_DAYS);
    const chosen = visibleSelection.taskId === row.id;
    return (
      <button type="button" className={`task-calendar__task task-calendar__task--full task-due--${marking.tone}${chosen ? ' is-selected' : ''}`}
        aria-label={calendarTaskLabel(row.title, marking, dayLabel)} aria-current={chosen ? 'true' : undefined} onClick={() => openTask(day, row)}>
        <span className="task-calendar__name"><TaskTitle title={row.title} /></span>
        {marking.tone !== 'upcoming' && <span className="task-calendar__status">{marking.text}</span>}
        <span className="task-calendar__meta"><span className="task-cnj">{row.cnj}</span> <span>{row.assignee ? shortPersonName(row.assignee) : 'Sem responsável'}</span></span>
      </button>
    );
  };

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
        <button type="button" className="task-calendar-bar__step" aria-label="Anterior" onClick={() => step(-1)}><Icon name="arrow-left" className="chevron" /></button>
        <h3 aria-live="polite">{title}</h3>
        <button type="button" className="task-calendar-bar__step" aria-label="Próximo" onClick={() => step(1)}><Icon name="arrow-right" className="chevron" /></button>
        <span className="task-calendar-bar__spacer" />
        <button type="button" className="task-calendar-bar__today" onClick={() => { setAnchor(today); selectDay(today); }}>Hoje</button>
        <div className="task-calendar-bar__layouts" role="group" aria-label="Apresentação do calendário">
          {([['Mês', 'grid', 'month'], ['Semana', 'grid', 'week'], ['Lista', 'list', 'month']] as const).map(([text, wantedLayout, wantedMode]) => (
            <button type="button" key={text} aria-pressed={layout === wantedLayout && (layout === 'list' || mode === wantedMode)}
              onClick={() => { chooseLayout(wantedLayout); setMode(wantedMode); }}>{text}</button>
          ))}
        </div>
      </div>
      {current && !current.failed && summary && <p className="task-calendar-legend task-muted">{summary}</p>}
      {!current && <LoadingState variant="lines" label="Carregando o período…" count={4} />}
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
                {week.map((day, column) => {
                  const rows = byDay.get(day) ?? [];
                  const outside = mode === 'month' && day.slice(0, 7) !== anchor.slice(0, 7);
                  const label = calendarDayLabel(day, today, rows.length, { outside, off: offDays.get(day) });
                  const urgent = rows.some((row) => row.dueStatus === 'overdue') ? 'overdue' : rows.some((row) => row.dueStatus === 'today') ? 'today' : 'upcoming';
                  const selected = visibleSelection.day === day;
                  return (
                    <div
                      key={day}
                      role="gridcell"
                      className={[
                        'task-calendar__day',
                        day === today ? 'is-today' : '',
                        outside ? 'is-outside' : '',
                        offDays.has(day) ? 'is-off' : '',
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
                        {rows.length > 0 && <span className="task-calendar__count" data-due={urgent} aria-hidden="true">{rows.length}</span>}
                      </button>
                      {/* O nome aparece no primeiro dia e a cada semana, para o recesso não o repetir em toda célula. */}
                      {offDays.has(day) && (column === 0 || offDays.get(day) !== offDays.get(week[column - 1]!)) && <span className="task-calendar__off" aria-hidden="true">{offDays.get(day)}</span>}
                      {rows.map((row) => {
                        const marking = calendarMarking(row, NEAR_DAYS);
                        const taskSelected = visibleSelection.taskId === row.id;
                        return (
                          <button
                            type="button"
                            key={row.id}
                            className={`task-calendar__task task-due--${marking.tone}${taskSelected ? ' is-selected' : ''}`}
                            aria-label={calendarTaskLabel(row.title, marking, label.long)}
                            aria-current={taskSelected ? 'true' : undefined}
                            {...tipProps(`${row.cnj} · ${row.title} · ${marking.text}`)}
                            onClick={() => openTask(day, row)}
                          >
                            {marking.mark && <span aria-hidden="true"><MarkIcon mark={marking.mark} /> </span>}
                            <span className="task-calendar__status" aria-hidden="true">{marking.text}</span>
                            {' '}
                            <TaskTitle title={row.title} />
                          </button>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
          {/* No celular a grade mostra só quantas tarefas vencem; as do dia tocado aparecem aqui. */}
          {visibleSelection.day && (
            <section className="task-calendar-chosen" aria-label="Tarefas do dia escolhido">
              <h4>{formatCivilDay(visibleSelection.day, { weekday: 'long', day: 'numeric', month: 'long' })}{offDays.has(visibleSelection.day) && <small> · {offDays.get(visibleSelection.day)}</small>}</h4>
              {chosenRows.length === 0 ? <p className="task-muted">Nenhuma tarefa vence neste dia.</p>
                : <ul className="task-calendar-list__tasks">{chosenRows.map((row) => <li key={row.id}>{item(visibleSelection.day!, formatCivilDay(visibleSelection.day!), row)}</li>)}</ul>}
            </section>
          )}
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
                <ul className="task-calendar-list__tasks">
                  {section.rows.map((row) => <li key={row.id}>{item(section.day, section.label.long, row)}</li>)}
                </ul>
              </section>
            );
          })}
        </div>
      )}
      <p className="task-calendar-note">{offDays.size > 0 && 'Os dias pintados são recesso, feriado ou ponto facultativo da Agenda. '}{CALENDAR_NATURE} {CALENDAR_DISCLAIMER}</p>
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
