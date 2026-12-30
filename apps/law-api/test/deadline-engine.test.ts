import { describe, expect, it } from 'vitest';
import type { Pool } from 'mysql2/promise';
import { lawEasterSunday, lawEventSuspendsDeadlines, lawNationalHolidays } from '@fokus/contracts';
import { UnitCalendar } from '../src/agenda.js';
import { countDeadline, DeadlineEngine } from '../src/deadline-engine.js';
import { DeadlineAdjuster, expectedDue } from '../src/unit-calendar.js';

// REI-841: motor de prazos. Calendário de exemplo de uma vara na Bahia (UTC−03:00), com o recesso de 20/12 a 20/01,
// o Carnaval e a Sexta-feira Santa de 2027 (Páscoa em 28/03/2027) e a Quarta-feira de Cinzas em meio expediente.
const full = (startsOn: string, endsOn = startsOn, suspendsDeadlines?: boolean) => ({ startsOn, endsOn, coverage: 'full' as const, suspendsDeadlines });
const half = (startsOn: string, suspendsDeadlines?: boolean) => ({ startsOn, endsOn: startsOn, coverage: 'half' as const, suspendsDeadlines });
const bahia = (iso: string) => new Date(`${iso}-03:00`);
const at10 = (day: string) => bahia(`${day}T10:00:00`);

const events = [
  full('2026-12-20', '2027-01-20'), // recesso forense e suspensão do CPC, art. 220
  full('2027-02-08'), full('2027-02-09'), // Carnaval
  half('2027-02-10'), // Quarta-feira de Cinzas, até as 14h
  full('2027-03-26'), // Sexta-feira Santa
];
const calendar = new UnitCalendar(events, 'America/Bahia');

describe('catálogo de feriados nacionais no servidor (REI-841)', () => {
  it('calcula os móveis pela Páscoa', () => {
    expect(lawEasterSunday(2027)).toBe('2027-03-28');
    const days = Object.fromEntries(lawNationalHolidays(2027).map((holiday) => [holiday.description, holiday.startsOn]));
    expect(days['Sexta-feira Santa']).toBe('2027-03-26');
    expect(days['Carnaval (segunda-feira)']).toBe('2027-02-08');
    expect(days['Corpus Christi']).toBe('2027-05-27');
    expect(lawNationalHolidays(2027).find((holiday) => holiday.kind === 'recess')).toMatchObject({ endsOn: '2028-01-06', optional: true });
  });

  it('a política de suspensão é dado do evento, com padrão pela abrangência', () => {
    expect(lawEventSuspendsDeadlines({ coverage: 'full' })).toBe(true);
    expect(lawEventSuspendsDeadlines({ coverage: 'half' })).toBe(false);
    expect(lawEventSuspendsDeadlines({ coverage: 'half', suspendsDeadlines: true })).toBe(true);
    expect(lawEventSuspendsDeadlines({ coverage: 'full', suspendsDeadlines: false })).toBe(false);
  });
});

describe('contagem de prazos: tabela das duas regras (REI-841)', () => {
  const table: Array<[string, 'CPP_798' | 'CPC_219', string, number, string]> = [
    // regra, início, dias, vencimento esperado
    ['dia útil comum', 'CPP_798', '2026-12-04', 3, '2026-12-07'],
    ['fim cai no sábado', 'CPP_798', '2026-12-02', 3, '2026-12-07'],
    ['fim dentro do recesso', 'CPP_798', '2026-12-15', 10, '2027-01-21'],
    ['fim no Carnaval vai à Quarta de Cinzas (meio expediente corre)', 'CPP_798', '2027-02-03', 5, '2027-02-10'],
    ['fim na Sexta-feira Santa (feriado móvel)', 'CPP_798', '2027-03-23', 3, '2027-03-29'],
    ['conta só dias úteis', 'CPC_219', '2026-12-04', 3, '2026-12-09'],
    ['atravessa o recesso inteiro', 'CPC_219', '2026-12-15', 5, '2027-01-22'],
    ['Carnaval não conta, meio expediente conta', 'CPC_219', '2027-02-04', 3, '2027-02-11'],
    ['fim em meio expediente vai ao dia seguinte (art. 224, § 1º)', 'CPC_219', '2027-02-05', 1, '2027-02-11'],
    ['pula a Sexta-feira Santa (feriado móvel)', 'CPC_219', '2027-03-23', 3, '2027-03-29'],
    ['início no sábado: o primeiro dia é segunda', 'CPC_219', '2026-12-05', 1, '2026-12-07'],
    ['fim de semana não conta', 'CPC_219', '2026-12-10', 2, '2026-12-14'],
  ];
  it.each(table)('%s (%s)', (_label, rule, start, days, due) => {
    expect(countDeadline(calendar, at10(start), days, rule).toISOString()).toBe(at10(due).toISOString());
  });

  describe('recesso registrado como Recesso (CPP, art. 798-A)', () => {
    const recess = new UnitCalendar([...lawNationalHolidays(2026), full('2026-12-08')], 'America/Bahia');
    const suspended: Array<[string, 'CPP_798' | 'CPC_219', string, number, string, string]> = [
      // regra, início, dias, vencimento, vencimento de quem corre no recesso
      ['conta quatro dias antes e seis depois', 'CPP_798', '2026-12-15', 10, '2027-01-26', '2026-12-28'],
      ['começa dentro do recesso', 'CPP_798', '2026-12-28', 5, '2027-01-25', '2027-01-04'],
      ['atravessa e termina no fim de semana', 'CPP_798', '2026-12-17', 5, '2027-01-25', '2026-12-22'],
      ['termina no sábado, véspera do recesso', 'CPP_798', '2026-12-16', 3, '2027-01-21', '2026-12-21'],
      ['feriado no meio não interrompe', 'CPP_798', '2026-12-04', 10, '2026-12-14', '2026-12-14'],
      ['dias úteis', 'CPC_219', '2026-12-15', 10, '2027-01-29', '2026-12-30'],
    ];
    it.each(suspended)('%s (%s)', (_label, rule, start, days, due, running) => {
      expect(countDeadline(recess, at10(start), days, rule).toISOString()).toBe(at10(due).toISOString());
      expect(countDeadline(recess.withoutRecess(), at10(start), days, rule).toISOString()).toBe(at10(running).toISOString());
    });

    it('com expediente de 7 a 20 de janeiro, o dia é útil e o prazo não corre', () => {
      expect([recess.isBusinessDay('2027-01-11'), recess.isDeadlineDay('2027-01-11'), recess.isReducedDay('2027-01-11')]).toEqual([true, false, false]);
      expect([recess.isBusinessDay('2027-01-05'), recess.isRecessDay('2026-12-08')]).toEqual([false, false]);
    });

    it('recesso em que os prazos correm não suspende nada', () => {
      const running = new UnitCalendar([{ ...full('2026-12-20', '2027-01-06', false), kind: 'recess' }], 'America/Bahia');
      expect(countDeadline(running, at10('2026-12-15'), 10).toISOString()).toBe(at10('2026-12-25').toISOString());
      expect(running.withoutRecess()).toBe(running);
    });
  });

  it('o CPP, art. 798, continua igual ao ajuste de sempre (dias corridos + próximo dia útil)', () => {
    const start = at10('2026-12-15');
    expect(countDeadline(calendar, start, 10, 'CPP_798').toISOString()).toBe(at10('2027-01-21').toISOString());
    expect(countDeadline(new UnitCalendar([]), at10('2026-12-04'), 1, 'CPP_798').toISOString()).toBe(at10('2026-12-07').toISOString());
  });

  it('a política gravada no evento muda a contagem sem mudar o expediente', () => {
    const suspending = new UnitCalendar([half('2027-02-10', true)], 'America/Bahia');
    expect(countDeadline(suspending, at10('2027-02-09'), 2, 'CPC_219').toISOString()).toBe(at10('2027-02-12').toISOString());
    expect(countDeadline(new UnitCalendar([half('2027-02-10')], 'America/Bahia'), at10('2027-02-09'), 2, 'CPC_219').toISOString()).toBe(at10('2027-02-11').toISOString());
    expect(suspending.isBusinessDay('2027-02-10')).toBe(true);
    const running = new UnitCalendar([full('2027-02-08', '2027-02-09', false)], 'America/Bahia');
    expect(countDeadline(running, at10('2027-02-05'), 1, 'CPC_219').toISOString()).toBe(at10('2027-02-08').toISOString());
    // A distribuição continua lendo o expediente: o dia fechado segue sem expediente.
    expect(running.isBusinessDay('2027-02-08')).toBe(false);
  });

  it('recusa quantidade de dias fora do limite', () => {
    expect(() => countDeadline(calendar, at10('2026-12-04'), -1, 'CPC_219')).toThrow(RangeError);
  });
});

function fakePool(tasks: Array<Record<string, unknown>>, calendarEvents: Array<Record<string, unknown>>) {
  const updates: Array<{ taskId: string; to: Date }> = [];
  const audits: Array<{ action: string; data: Record<string, unknown> }> = [];
  const execute = async (sql: string, params: unknown[] = []) => {
    if (sql.includes('FROM law_work_items')) return [tasks.map((task) => ({ organizationId: 'org', unitId: 'unit', spaceId: 'space', ...task })), []];
    if (sql.includes('FROM law_unit_calendar_events')) return [calendarEvents, []];
    if (sql.includes('FROM law_units')) return [[{ timeZone: 'America/Bahia' }], []];
    if (sql.startsWith('UPDATE law_work_items')) {
      const task = tasks.find((candidate) => candidate.taskId === params[4])!;
      updates.push({ taskId: String(params[4]), to: params[0] as Date });
      task.dueAt = params[0];
      return [{ affectedRows: 1 }, []];
    }
    if (sql.includes('INSERT INTO law_audit_events')) {
      audits.push({ action: String(params[5]), data: JSON.parse(String(params[8])) });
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

describe('recálculo quando a Agenda muda (REI-841)', () => {
  it('reconta pela regra os prazos com origem e audita; os sem origem seguem o CPP, art. 798', async () => {
    const tasks = [
      // CPC: 3 dias úteis a partir de 04/12 vencia em 09/12; um feriado novo em 08/12 leva a 10/12.
      { taskId: 'civel', dueAt: at10('2026-12-09'), deadlineRule: 'CPC_219', deadlineStartedAt: at10('2026-12-04'), deadlineDays: 3 },
      // Sem origem: só vai ao próximo dia em que o prazo corre (comportamento anterior).
      { taskId: 'antiga', dueAt: at10('2026-12-08') },
      // CPP com origem: 4 dias corridos de 04/12 = 08/12, que virou feriado → 09/12.
      { taskId: 'criminal', dueAt: at10('2026-12-08'), deadlineRule: 'CPP_798', deadlineStartedAt: at10('2026-12-04'), deadlineDays: 4 },
    ];
    const db = fakePool(tasks, [{ startsOn: '2026-12-08', endsOn: '2026-12-08', coverage: 'full', suspendsDeadlines: null }]);
    expect(await new DeadlineAdjuster(db.pool).run()).toBe(3);
    expect(db.updates.map((update) => [update.taskId, update.to.toISOString()])).toEqual([
      ['civel', at10('2026-12-10').toISOString()],
      ['antiga', at10('2026-12-09').toISOString()],
      ['criminal', at10('2026-12-09').toISOString()],
    ]);
    expect(db.audits.map((audit) => audit.action)).toEqual(['work.task.updated', 'work.task.updated', 'work.task.updated']);
    expect(db.audits[0]!.data).toMatchObject({ reason: 'unit_calendar', deadlineRule: 'CPC_219' });
    // Repetir não muda nada.
    expect(await new DeadlineAdjuster(db.pool).run()).toBe(0);
  });

  it('feriado removido devolve o prazo contado para o dia certo', () => {
    const task = { dueAt: at10('2026-12-10'), deadlineRule: 'CPC_219', deadlineStartedAt: at10('2026-12-04'), deadlineDays: 3 };
    expect(expectedDue(new UnitCalendar([], 'America/Bahia'), task).toISOString()).toBe(at10('2026-12-09').toISOString());
  });

  it('o motor carrega o calendário da unidade', async () => {
    const db = fakePool([], [{ startsOn: '2026-12-08', endsOn: '2026-12-08', coverage: 'full', suspendsDeadlines: 0 }]);
    // suspends_deadlines = 0 no banco: o feriado não suspende, e o 3º dia útil é 09/12.
    expect((await new DeadlineEngine(db.pool).count({ organizationId: 'org', unitId: 'unit' }, at10('2026-12-04'), 3, 'CPC_219')).toISOString())
      .toBe(at10('2026-12-09').toISOString());
  });
});
