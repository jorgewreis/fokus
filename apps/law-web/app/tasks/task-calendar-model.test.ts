import { describe, expect, it } from 'vitest';
import {
  calendarBucketCounts,
  calendarDayLabel,
  calendarListSections,
  calendarMarking,
  calendarOffDays,
  calendarSummary,
  calendarTaskLabel,
  moveCalendarFocus,
  syncSelectionToPeriod,
} from './task-calendar-model';

describe('calendarMarking', () => {
  it('distinguishes overdue, today and future textually', () => {
    expect(calendarMarking({ dueStatus: 'overdue', daysUntilDue: -2 }, 3)).toEqual({
      tone: 'overdue', mark: 'overdue', text: 'vencida', near: false,
    });
    expect(calendarMarking({ dueStatus: 'today', daysUntilDue: 0 }, 3)).toEqual({
      tone: 'today', mark: 'near', text: 'vence hoje', near: false,
    });
    expect(calendarMarking({ dueStatus: 'upcoming', daysUntilDue: 0 }, 3)).toEqual({
      tone: 'today', mark: 'near', text: 'vence hoje', near: false,
    });
    expect(calendarMarking({ dueStatus: 'upcoming', daysUntilDue: 2 }, 3)).toEqual({
      tone: 'upcoming', mark: 'near', text: 'a vencer', near: true,
    });
    expect(calendarMarking({ dueStatus: 'upcoming', daysUntilDue: 10 }, 3)).toEqual({
      tone: 'upcoming', mark: 'ok', text: 'a vencer', near: false,
    });
    expect(calendarMarking({ dueStatus: 'overdue', daysUntilDue: -3 }, 3).mark).toBe('overdue');
    expect(calendarMarking({ dueStatus: 'overdue', daysUntilDue: -4 }, 3).mark).toBe('severe');
    expect(calendarMarking({ dueStatus: 'closed', daysUntilDue: null, stage: { category: 'cancelled' } }, 3).mark).toBe('cancelled');
    expect(calendarMarking({ dueStatus: 'closed', daysUntilDue: null }, 3)).toEqual({
      tone: 'closed', mark: 'closed', text: 'encerrada', near: false,
    });
  });
});

describe('calendarDayLabel and task label', () => {
  it('exposes weekday, year, today and outside month', () => {
    const label = calendarDayLabel('2026-12-04', '2026-12-04', 1);
    expect(label.long).toMatch(/dezembro de 2026/i);
    expect(label.accessible).toContain('hoje');
    expect(label.accessible).toContain('1 tarefa');

    const outside = calendarDayLabel('2026-11-29', '2026-12-04', 0, { outside: true });
    expect(outside.accessible).toContain('fora do mês');
    expect(outside.accessible).toContain('0 tarefas');
  });

  it('puts the absolute day into the task accessible name', () => {
    const marking = calendarMarking({ dueStatus: 'overdue', daysUntilDue: -1 }, 3);
    expect(calendarTaskLabel('Enviar intimação', marking, 'quarta-feira, 2 de dezembro de 2026'))
      .toBe('Enviar intimação, vencida, prazo gerencial quarta-feira, 2 de dezembro de 2026');
  });
});

describe('calendarListSections', () => {
  it('lists chronological days with tasks and keeps an empty selected day', () => {
    const byDay = new Map([
      ['2026-12-02', [{ id: 'late' } as never]],
      ['2026-12-09', [{ id: 'soon' } as never]],
    ]);
    const days = ['2026-11-29', '2026-12-02', '2026-12-04', '2026-12-09'];
    const sections = calendarListSections(days, byDay, '2026-12-04', '2026-12', 'month');
    expect(sections.map((section) => section.day)).toEqual(['2026-12-02', '2026-12-09']);
  });
});

describe('Agenda e resumo do período', () => {
  it('marca os dias de recesso e feriado, e deixa de fora o meio expediente com prazo correndo', () => {
    const days = ['2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26'];
    expect([...calendarOffDays([{ startsOn: '2026-12-25', endsOn: '2027-01-06', description: 'Recesso', coverage: 'full' }, { startsOn: '2026-12-24', endsOn: '2026-12-24', description: 'Véspera', coverage: 'half' },
      { startsOn: '2026-12-26', endsOn: '2026-12-26', description: 'Prazos suspensos', coverage: 'half', suspendsDeadlines: true }], days)]).toEqual([['2026-12-25', 'Recesso'], ['2026-12-26', 'Recesso']]);
  });
  it('resume sem zeros', () => {
    expect(calendarSummary({ overdue: 0, today: 0, future: 6 })).toBe('6 a vencer');
    expect(calendarSummary({ overdue: 1, today: 2, future: 0 })).toBe('1 vencida · 2 vencem hoje');
    expect(calendarSummary({ overdue: 0, today: 0, future: 0 })).toBe('');
  });
});

describe('moveCalendarFocus', () => {
  it('moves across a month grid with arrows, home/end and pages', () => {
    expect(moveCalendarFocus(35, 10, 'ArrowRight', 'month')).toBe(11);
    expect(moveCalendarFocus(35, 10, 'ArrowLeft', 'month')).toBe(9);
    expect(moveCalendarFocus(35, 10, 'ArrowUp', 'month')).toBe(3);
    expect(moveCalendarFocus(35, 10, 'ArrowDown', 'month')).toBe(17);
    expect(moveCalendarFocus(35, 10, 'Home', 'month')).toBe(7);
    expect(moveCalendarFocus(35, 10, 'End', 'month')).toBe(13);
    expect(moveCalendarFocus(35, 10, 'PageUp', 'month')).toBe(0);
    expect(moveCalendarFocus(35, 10, 'PageDown', 'month')).toBe(34);
  });

  it('stays inside a single week row', () => {
    expect(moveCalendarFocus(7, 2, 'Home', 'week')).toBe(0);
    expect(moveCalendarFocus(7, 2, 'End', 'week')).toBe(6);
    expect(moveCalendarFocus(7, 0, 'ArrowLeft', 'week')).toBe(0);
  });
});

describe('syncSelectionToPeriod and bucket counts', () => {
  it('keeps a task selection when its day remains visible', () => {
    const byDay = new Map([
      ['2026-12-02', [{ id: 'late' } as never]],
      ['2026-12-09', [{ id: 'soon' } as never]],
    ]);
    expect(syncSelectionToPeriod('2026-12-02', 'late', ['2026-12-02', '2026-12-09'], byDay))
      .toEqual({ day: '2026-12-02', taskId: 'late' });
    expect(syncSelectionToPeriod('2026-11-01', 'gone', ['2026-12-02'], byDay))
      .toEqual({ day: null, taskId: null });
    expect(syncSelectionToPeriod('2026-12-09', null, ['2026-12-02', '2026-12-09'], byDay))
      .toEqual({ day: '2026-12-09', taskId: null });
  });

  it('counts overdue, today and future buckets', () => {
    expect(calendarBucketCounts([
      { dueStatus: 'overdue' },
      { dueStatus: 'today' },
      { dueStatus: 'upcoming' },
      { dueStatus: 'upcoming' },
      { dueStatus: 'closed' },
    ])).toEqual({ overdue: 1, today: 1, future: 2, closed: 1 });
  });
});
