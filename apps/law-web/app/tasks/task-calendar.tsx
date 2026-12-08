'use client';

import type { LawTaskList, LawTaskListRow } from '@fokus/contracts';
import { useEffect, useState } from 'react';
import { lawGet } from '../../lib/law-api';
import { addDays, addMonths, calendarDays } from './calendar-days';
import { plural } from './format';
import { todayInCourt } from './schedule';
import { ToolMenu } from './tool-menu';
import { useNow } from './use-now';

const PAGE_SIZE = 100;
const MAX_PAGES = 5;
const NEAR_STORAGE = 'law.calendar-near-days';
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

function marking(row: LawTaskListRow, near: number): { tone: string; mark: string; text: string } {
  if (row.dueStatus === 'closed') return { tone: 'closed', mark: '✓', text: 'encerrada' };
  if (row.dueStatus === 'overdue') return { tone: 'overdue', mark: '▲', text: 'vencida' };
  if (row.daysUntilDue !== null && row.daysUntilDue <= near) return { tone: 'today', mark: '●', text: 'próxima do vencimento' };
  return { tone: 'upcoming', mark: '', text: 'no prazo' };
}

export type TaskCalendarProps = {
  spaceId: string;
  /** Search and filters of the list, as a query string. */
  filters: string;
  /** Changes whenever the list is read again, so the calendar follows it. */
  stamp: unknown;
  onOpen: (row: LawTaskListRow) => void;
};

/** The tasks of the list by due date, in calendar days. */
export function TaskCalendar({ spaceId, filters, stamp, onOpen }: TaskCalendarProps) {
  const today = todayInCourt(useNow());
  const [mode, setMode] = useState<'month' | 'week'>('month');
  const [anchor, setAnchor] = useState(today);
  const [near, setNear] = useState(readNear);
  const [read, setRead] = useState<Read | null>(null);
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
  const title = mode === 'month' ? monthName.format(utc(anchor)) : `${longDay.format(utc(days[0]!))} a ${longDay.format(utc(days[6]!))}`;
  const step = (direction: -1 | 1) => setAnchor(mode === 'month' ? addMonths(anchor, direction) : addDays(anchor, 7 * direction));
  const choose = (value: number) => {
    setNear(value);
    try { window.localStorage.setItem(NEAR_STORAGE, String(value)); } catch { /* the choice just is not kept */ }
  };

  return (
    <div className="task-calendar-area">
      <div className="task-calendar-bar">
        <button type="button" className="task-calendar-bar__step" aria-label="Anterior" onClick={() => step(-1)}>‹</button>
        <h3 aria-live="polite">{title}</h3>
        <button type="button" className="task-calendar-bar__step" aria-label="Próximo" onClick={() => step(1)}>›</button>
        <span className="task-calendar-bar__spacer" />
        <ToolMenu label="Visualização">
          <span className="tool-menu__label">Modo</span>
          {([['month', 'Mensal'], ['week', 'Semanal']] as const).map(([code, text]) => (
            <button type="button" key={code} aria-pressed={mode === code} data-close-menu onClick={() => setMode(code)}>{text}</button>
          ))}
          <hr className="tool-menu__sep" />
          <button type="button" data-close-menu onClick={() => setAnchor(today)}>Ir para hoje</button>
          <span className="tool-menu__label">Destacar próximas em</span>
          {NEAR_CHOICES.map((value) => (
            <button type="button" key={value} aria-pressed={near === value} data-close-menu onClick={() => choose(value)}>{plural(value, 'dia', 'dias')}</button>
          ))}
        </ToolMenu>
      </div>
      {!current && <p className="task-muted" role="status">Carregando o período…</p>}
      {current?.failed && <p className="panel-error" role="alert">Não foi possível carregar o período.</p>}
      {current && !current.failed && current.total > current.rows.length && (
        <p className="panel-error" role="alert">Há {current.total} tarefas no período e {current.rows.length} aparecem. Use os filtros para reduzir.</p>
      )}
      {current && !current.failed && current.total === 0 && <p className="task-muted" role="status">Nenhuma tarefa vence neste período.</p>}
      <div className="task-calendar-scroll">
        <ol className={`task-calendar task-calendar--${mode}`} aria-label={`Prazos: ${title}`}>
          {weekdays.map((name) => <li key={name} className="task-calendar__weekday" aria-hidden="true">{name}</li>)}
          {days.map((day) => {
            const rows = byDay.get(day) ?? [];
            const outside = mode === 'month' && day.slice(0, 7) !== anchor.slice(0, 7);
            return (
              <li key={day} className={`task-calendar__day${day === today ? ' is-today' : ''}${outside ? ' is-outside' : ''}`}
                aria-label={`${longDay.format(utc(day))}${day === today ? ', hoje' : ''}: ${plural(rows.length, 'tarefa', 'tarefas')}`}>
                <strong aria-hidden="true">{Number(day.slice(8))}</strong>
                {rows.map((row) => {
                  const { tone, mark, text } = marking(row, near);
                  return (
                    <button type="button" key={row.id} className={`task-calendar__task task-due--${tone}`}
                      aria-label={`${row.title}, ${text}`} title={`${row.cnj} · ${row.title}`} onClick={() => onOpen(row)}>
                      {mark && <span aria-hidden="true">{mark} </span>}{row.title}
                    </button>
                  );
                })}
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}
