import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  addCalendarDays,
  addDays,
  courtDay,
  courtMidnight,
  daysBetween,
  daysInMonth,
  elapsedDays,
  formatCivilDay,
  formatInCourt,
  fromCourtLocal,
  monthStart,
  relativeDay,
  toCourtLocal,
  todayInCourt,
  weekdayOf,
} from './dates';

describe('dias civis', () => {
  it('soma dias atravessando mês, ano e fevereiro bissexto', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(addDays('2026-12-14', 0)).toBe('2026-12-14');
  });

  it('acha o primeiro dia de outro mês sem estourar no dia 31', () => {
    expect(monthStart('2026-01-31', 1)).toBe('2026-02-01');
    expect(monthStart('2026-12-15', 1)).toBe('2027-01-01');
    expect(monthStart('2026-03-31', -1)).toBe('2026-02-01');
    expect(monthStart('2026-07-09')).toBe('2026-07-01');
  });

  it('conta dias de calendário, dia da semana e tamanho do mês', () => {
    expect(daysBetween('2026-12-14', '2027-01-04')).toBe(21);
    expect(daysBetween('2026-12-14', '2026-12-10')).toBe(-4);
    expect(weekdayOf('2026-12-13')).toBe(0);
    expect(weekdayOf('2026-12-19')).toBe(6);
    expect(daysInMonth(2028, 1)).toBe(29);
    expect(daysInMonth(2026, 11)).toBe(31);
  });
});

describe('instantes no fuso da unidade', () => {
  it('põe no dia da Bahia o instante que em UTC já é o dia seguinte', () => {
    // 22h na Bahia é 01h do dia seguinte em UTC: o "hoje" da unidade continua sendo o dia 14.
    expect(courtDay('2026-12-15T01:00:00Z')).toBe('2026-12-14');
    expect(todayInCourt(new Date('2026-12-15T02:59:59Z'))).toBe('2026-12-14');
    expect(todayInCourt(new Date('2026-12-15T03:00:00Z'))).toBe('2026-12-15');
  });

  it('diz Hoje e Ontem pelo calendário da unidade', () => {
    const now = new Date('2026-12-15T01:30:00Z'); // 14/12, 22h30 na Bahia
    expect(relativeDay('2026-12-14', now)).toBe('Hoje');
    expect(relativeDay('2026-12-13', now)).toBe('Ontem');
    expect(relativeDay('2026-12-15', now)).toBeNull();
  });

  it('soma dias corridos mantendo a hora e conta dias inteiros passados', () => {
    expect(addCalendarDays('2026-12-14T13:00:00Z', 3).toISOString()).toBe('2026-12-17T13:00:00.000Z');
    expect(elapsedDays('2026-12-10T12:00:00Z', '2026-12-14T11:59:59Z')).toBe(3);
    expect(elapsedDays('2026-12-10T12:00:00Z', '2026-12-14T12:00:00Z')).toBe(4);
  });

  it('escreve a meia-noite e os campos datetime-local na hora da unidade', () => {
    expect(courtMidnight('2026-12-14')).toBe('2026-12-14T00:00:00-03:00');
    expect(fromCourtLocal('2026-12-14T09:30').toISOString()).toBe('2026-12-14T12:30:00.000Z');
    expect(toCourtLocal('2026-12-14T12:30:00Z')).toBe('2026-12-14T09:30');
  });

  it('formata em pt-BR no fuso da unidade, igual ao toLocaleString', () => {
    const at = '2026-12-15T00:03:05Z';
    expect(formatInCourt(at)).toBe(new Date(at).toLocaleString('pt-BR', { timeZone: 'America/Bahia' }));
    expect(formatInCourt(at, { dateStyle: 'short' })).toBe('14/12/2026');
    expect(formatInCourt(at, { hour: '2-digit', minute: '2-digit' })).toBe('21:03');
    expect(formatInCourt('não é data')).toBe('');
  });

  it('formata um dia civil sem deslocá-lo', () => {
    expect(formatCivilDay('2026-12-14')).toBe('14/12/2026');
    expect(formatCivilDay('2026-01-01', { day: 'numeric', month: 'long' })).toBe('1 de janeiro');
  });
});

describe('com o relógio falso dos testes', () => {
  afterEach(() => { vi.useRealTimers(); });

  it('continua no fuso da unidade quando o Date global é trocado', () => {
    vi.useFakeTimers({ now: new Date('2026-12-15T01:30:00Z') });
    expect(todayInCourt()).toBe('2026-12-14');
    expect(courtMidnight('2026-12-22')).toBe('2026-12-22T00:00:00-03:00');
    expect(addDays('2026-12-30', 1)).toBe('2026-12-31');
    expect(toCourtLocal(new Date())).toBe('2026-12-14T22:30');
  });
});
