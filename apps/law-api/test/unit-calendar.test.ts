import { describe, expect, it } from 'vitest';
import type { Pool } from 'mysql2/promise';
import { UnitCalendar } from '../src/agenda.js';
import { DeadlineAdjuster, adjustToBusinessDay, calendarDayOf, overdueBusinessDays } from '../src/unit-calendar.js';

const full = (startsOn: string, endsOn = startsOn) => ({ startsOn, endsOn, coverage: 'full' as const });
const half = (startsOn: string) => ({ startsOn, endsOn: startsOn, coverage: 'half' as const });
/** Horário de Salvador (UTC−03:00) como instante. */
const bahia = (iso: string) => new Date(`${iso}-03:00`);

describe('dia de calendário da vara', () => {
  it('usa o fuso de Salvador, não o UTC', () => {
    expect(calendarDayOf(new Date('2026-12-12T02:00:00Z'))).toBe('2026-12-11');
    expect(calendarDayOf(new Date('2026-12-12T03:00:00Z'))).toBe('2026-12-12');
  });
});

describe('vencimento no próximo dia útil', () => {
  const calendar = new UnitCalendar([]);

  it('mantém o dia útil como está', () => {
    const due = bahia('2026-12-11T15:30:00');
    expect(adjustToBusinessDay(calendar, due)).toBe(due);
  });
  it('leva sábado e domingo para a segunda-feira, mantendo a hora', () => {
    expect(adjustToBusinessDay(calendar, bahia('2026-12-12T15:30:00')).toISOString()).toBe(bahia('2026-12-14T15:30:00').toISOString());
    expect(adjustToBusinessDay(calendar, bahia('2026-12-13T09:00:00')).toISOString()).toBe(bahia('2026-12-14T09:00:00').toISOString());
  });
  it('olha o dia da vara: 23h de sexta em Salvador ainda é sexta', () => {
    const due = new Date('2026-12-12T02:00:00Z');
    expect(adjustToBusinessDay(calendar, due)).toBe(due);
  });
  it('pula feriado seguido de fim de semana', () => {
    const withHoliday = new UnitCalendar([full('2026-12-11')]);
    expect(adjustToBusinessDay(withHoliday, bahia('2026-12-11T10:00:00')).toISOString()).toBe(bahia('2026-12-14T10:00:00').toISOString());
  });
  it('atravessa o recesso e a virada do ano', () => {
    const recess = new UnitCalendar([full('2026-12-20', '2027-01-06')]);
    expect(adjustToBusinessDay(recess, bahia('2026-12-31T12:00:00')).toISOString()).toBe(bahia('2027-01-07T12:00:00').toISOString());
  });
  it('trata o Carnaval, que muda de data a cada ano', () => {
    const carnival = new UnitCalendar([full('2027-02-08', '2027-02-09')]);
    expect(adjustToBusinessDay(carnival, bahia('2027-02-08T08:00:00')).toISOString()).toBe(bahia('2027-02-10T08:00:00').toISOString());
  });
  it('meio expediente continua sendo dia útil', () => {
    const due = bahia('2027-02-10T08:00:00');
    expect(adjustToBusinessDay(new UnitCalendar([half('2027-02-10')]), due)).toBe(due);
  });
});

describe('dias úteis de atraso', () => {
  const calendar = new UnitCalendar([]);
  it('não há atraso no dia do vencimento nem antes dele', () => {
    expect(overdueBusinessDays(calendar, bahia('2026-12-11T15:00:00'), bahia('2026-12-11T23:00:00'))).toBe(0);
    expect(overdueBusinessDays(calendar, bahia('2026-12-11T15:00:00'), bahia('2026-12-10T10:00:00'))).toBe(0);
  });
  it('o fim de semana não conta', () => {
    const due = bahia('2026-12-11T15:00:00');
    expect(overdueBusinessDays(calendar, due, bahia('2026-12-13T12:00:00'))).toBe(0);
    expect(overdueBusinessDays(calendar, due, bahia('2026-12-14T12:00:00'))).toBe(1);
    expect(overdueBusinessDays(calendar, due, bahia('2026-12-18T12:00:00'))).toBe(5);
  });
  it('feriado e recesso também não contam', () => {
    const due = bahia('2026-12-11T15:00:00');
    expect(overdueBusinessDays(new UnitCalendar([full('2026-12-15')]), due, bahia('2026-12-18T12:00:00'))).toBe(4);
  });
});

/** Banco falso: tarefas abertas, eventos da Agenda e o que a rotina grava. */
function fakePool(tasks: Array<{ taskId: string; dueAt: Date }>, events: Array<ReturnType<typeof full>>) {
  const updates: Array<{ taskId: string; to: Date }> = [];
  const audits: Array<{ action: string; subject: string; data: Record<string, unknown> }> = [];
  const execute = async (sql: string, params: unknown[] = []) => {
    if (sql.includes('FROM law_work_items')) {
      return [tasks.map((task) => ({ organizationId: 'org', unitId: 'unit', spaceId: 'space', ...task })), []];
    }
    if (sql.includes('FROM law_unit_calendar_events')) return [events, []];
    if (sql.startsWith('UPDATE law_work_items')) {
      const taskId = String(params[4]);
      const task = tasks.find((candidate) => candidate.taskId === taskId)!;
      if (task.dueAt.getTime() !== (params[5] as Date).getTime()) return [{ affectedRows: 0 }, []];
      updates.push({ taskId, to: params[0] as Date });
      task.dueAt = params[0] as Date;
      return [{ affectedRows: 1 }, []];
    }
    if (sql.includes('INSERT INTO law_audit_events')) {
      audits.push({ action: 'work.task.updated', subject: String(params[3]), data: JSON.parse(String(params[4])) });
      return [{ affectedRows: 1 }, []];
    }
    return [[], []];
  };
  const pool = {
    execute,
    getConnection: async () => ({ execute, beginTransaction: async () => undefined, commit: async () => undefined, rollback: async () => undefined, release: () => undefined }),
  } as unknown as Pool;
  return { pool, updates, audits };
}

describe('ajuste das tarefas abertas', () => {
  it('leva ao dia útil só as que vencem em dia sem expediente e registra no histórico', async () => {
    const tasks = [
      { taskId: 'sabado', dueAt: bahia('2026-12-12T15:00:00') },
      { taskId: 'util', dueAt: bahia('2026-12-11T15:00:00') },
      { taskId: 'feriado', dueAt: bahia('2026-12-16T15:00:00') },
    ];
    const db = fakePool(tasks, [full('2026-12-16')]);
    expect(await new DeadlineAdjuster(db.pool).run()).toBe(2);
    expect(db.updates.map((update) => [update.taskId, update.to.toISOString()])).toEqual([
      ['sabado', bahia('2026-12-14T15:00:00').toISOString()],
      ['feriado', bahia('2026-12-17T15:00:00').toISOString()],
    ]);
    expect(db.audits).toHaveLength(2);
    expect(db.audits[0]).toMatchObject({ subject: 'sabado', data: { reason: 'unit_calendar', changes: { dueAt: { from: bahia('2026-12-12T15:00:00').toISOString(), to: bahia('2026-12-14T15:00:00').toISOString() } } } });
  });
  it('repetir a rotina não muda nada', async () => {
    const db = fakePool([{ taskId: 'sabado', dueAt: bahia('2026-12-12T15:00:00') }], []);
    const adjuster = new DeadlineAdjuster(db.pool);
    expect(await adjuster.run()).toBe(1);
    expect(await adjuster.run()).toBe(0);
    expect(db.audits).toHaveLength(1);
  });
});
