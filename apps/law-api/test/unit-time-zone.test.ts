import { describe, expect, it, vi } from 'vitest';
import type { Pool } from 'mysql2/promise';
import { msUntilZonedTime as zonedWait, zonedDay as dayIn, zonedDayBounds as boundsIn } from '../src/unit-time-zone.js';
import { historyRange } from '../src/central-history.js';
import {
  addCivilDays, civilDaysBetween, DEFAULT_UNIT_TIME_ZONE, isValidTimeZone, msUntilZonedTime, namedZonedDayBounds, safeTimeZone,
  UnitTimeZoneResolver, zonedDay, zonedDayBounds, zonedDayStart,
} from '../src/unit-time-zone.js';
import { describeDue, localDayBounds, namedDayBounds } from '../src/work-listing.js';

const HOUR = 3_600_000;
const iso = (date: Date) => date.toISOString();

/** A conta antiga, com o deslocamento fixo de Salvador, para comparar com a nova no fuso padrão. */
const OFFSET = 3 * HOUR;
const DAY = 24 * HOUR;
const legacyBahiaStart = (now: Date) => {
  const wall = new Date(now.getTime() - OFFSET);
  return new Date(Date.UTC(wall.getUTCFullYear(), wall.getUTCMonth(), wall.getUTCDate()) + OFFSET);
};
const legacyBahiaDay = (now: Date) => new Date(now.getTime() - OFFSET).toISOString().slice(0, 10);

describe('unit time zone', () => {
  it('validates zone names and falls back to Salvador', () => {
    expect(DEFAULT_UNIT_TIME_ZONE).toBe('America/Bahia');
    expect(isValidTimeZone('America/Manaus')).toBe(true);
    expect(isValidTimeZone('UTC')).toBe(true);
    expect(isValidTimeZone('Mars/Olympus')).toBe(false);
    expect(isValidTimeZone('')).toBe(false);
    expect(isValidTimeZone(null)).toBe(false);
    expect(safeTimeZone('Mars/Olympus')).toBe('America/Bahia');
    expect(safeTimeZone(undefined)).toBe('America/Bahia');
    expect(safeTimeZone('Europe/Lisbon')).toBe('Europe/Lisbon');
  });

  it('keeps the Salvador results of the fixed-offset formula', () => {
    // Um instante a cada 37 min por 40 dias, cobrindo todas as horas e as viradas de dia e de mês.
    for (let time = Date.parse('2026-11-20T00:00:00Z'); time < Date.parse('2026-12-30T00:00:00Z'); time += 37 * 60_000) {
      const now = new Date(time);
      const start = legacyBahiaStart(now);
      expect(iso(localDayBounds(now).start)).toBe(iso(start));
      expect(iso(localDayBounds(now).end)).toBe(iso(new Date(start.getTime() + DAY)));
      expect(dayIn(now, 'America/Bahia')).toBe(legacyBahiaDay(now));
      expect(iso(boundsIn(now, 'America/Bahia').start)).toBe(iso(start));
      const due = new Date(time + 29 * HOUR);
      expect(describeDue(due, false, now).daysUntilDue).toBe(Math.floor((due.getTime() - start.getTime()) / DAY));
    }
  });

  it('cuts the Salvador day at 03:00 UTC', () => {
    expect(zonedDay(new Date('2026-12-08T02:59:59.999Z'), 'America/Bahia')).toBe('2026-12-07');
    expect(zonedDay(new Date('2026-12-08T03:00:00.000Z'), 'America/Bahia')).toBe('2026-12-08');
    expect(namedDayBounds('2026-12-08')).toEqual({ start: new Date('2026-12-08T03:00:00.000Z'), end: new Date('2026-12-09T03:00:00.000Z') });
    // Fora da Bahia, o mesmo instante já é outro dia: em Manaus (UTC-04:00) 03:30 UTC ainda é 7/12.
    expect(zonedDay(new Date('2026-12-08T03:30:00.000Z'), 'America/Manaus')).toBe('2026-12-07');
    expect(zonedDayBounds(new Date('2026-12-08T03:30:00.000Z'), 'America/Manaus')).toEqual({
      day: '2026-12-07', start: new Date('2026-12-07T04:00:00.000Z'), end: new Date('2026-12-08T04:00:00.000Z'),
    });
  });

  it('gives 23 and 25 hour days when daylight saving starts and ends', () => {
    const spring = namedZonedDayBounds('2026-03-08', 'America/New_York');
    expect(iso(spring.start)).toBe('2026-03-08T05:00:00.000Z');
    expect(iso(spring.end)).toBe('2026-03-09T04:00:00.000Z');
    const autumn = namedZonedDayBounds('2026-11-01', 'America/New_York');
    expect(iso(autumn.start)).toBe('2026-11-01T04:00:00.000Z');
    expect(iso(autumn.end)).toBe('2026-11-02T05:00:00.000Z');
    // Lisboa muda às 01:00 UTC: o dia 29/3 começa à meia-noite de inverno (UTC) e o seguinte já no verão.
    expect(namedZonedDayBounds('2026-03-29', 'Europe/Lisbon')).toEqual({
      start: new Date('2026-03-29T00:00:00.000Z'), end: new Date('2026-03-29T23:00:00.000Z'),
    });
  });

  it('starts the day at the jump when midnight does not exist', () => {
    // Em 2018 o horário de verão de São Paulo começou à meia-noite: 4/11 começou à 01:00 local (03:00 UTC).
    expect(iso(zonedDayStart('2018-11-04', 'America/Sao_Paulo'))).toBe('2018-11-04T03:00:00.000Z');
    expect(iso(zonedDayStart('2018-11-03', 'America/Sao_Paulo'))).toBe('2018-11-03T03:00:00.000Z');
    // E terminou à meia-noite de 17/2/2019, que voltou para 23:00 de 16/2: o dia 16 teve 25 horas.
    expect(namedZonedDayBounds('2019-02-16', 'America/Sao_Paulo')).toEqual({
      start: new Date('2019-02-16T02:00:00.000Z'), end: new Date('2019-02-17T03:00:00.000Z'),
    });
  });

  it('counts calendar days to the due date across a daylight-saving change', () => {
    // 7/3 às 23:30 em Nova York; o prazo às 00:30 de 9/3 (já em EDT) está a 2 dias de calendário, não a 1.
    const now = new Date('2026-03-08T04:30:00.000Z');
    expect(describeDue(new Date('2026-03-09T04:30:00.000Z'), false, now, 'America/New_York')).toEqual({ dueStatus: 'upcoming', daysUntilDue: 2 });
    expect(describeDue(new Date('2026-03-08T04:59:00.000Z'), false, now, 'America/New_York')).toEqual({ dueStatus: 'today', daysUntilDue: 0 });
    expect(describeDue(new Date('2026-03-07T04:59:00.000Z'), false, now, 'America/New_York')).toEqual({ dueStatus: 'overdue', daysUntilDue: -1 });
  });

  it('does civil day arithmetic without a zone', () => {
    expect(addCivilDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addCivilDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(civilDaysBetween('2026-12-01', '2026-12-15')).toBe(14);
    expect(civilDaysBetween('2026-12-15', '2026-12-01')).toBe(-14);
    expect(() => addCivilDays('2026-02-30', 1)).toThrow(TypeError);
    expect(() => namedDayBounds('ontem')).toThrow(TypeError);
  });

  it('lists the history days in the zone of the unit', () => {
    expect(historyRange(new Date('2026-12-08T03:30:00Z'), 2)).toMatchObject({ from: '2026-12-07', to: '2026-12-08' });
    expect(historyRange(new Date('2026-12-08T03:30:00Z'), 2, 'America/Manaus')).toMatchObject({ from: '2026-12-06', to: '2026-12-07' });
  });

  it('schedules the next wall-clock time of any zone', () => {
    const now = new Date('2026-12-08T14:47:00Z');
    expect(msUntilZonedTime(now, 'America/Bahia', 0, 5)).toBe(zonedWait(now, 'America/Bahia', 0, 5));
    expect(iso(new Date(now.getTime() + msUntilZonedTime(now, 'America/Bahia', 0, 5)))).toBe('2026-12-09T03:05:00.000Z');
    expect(iso(new Date(now.getTime() + msUntilZonedTime(now, 'America/Manaus', 0, 5)))).toBe('2026-12-09T04:05:00.000Z');
    // Na véspera da troca, as 24 h do relógio da zona não são 24 h corridas.
    const eve = new Date('2026-03-07T12:00:00Z');
    expect(iso(new Date(eve.getTime() + msUntilZonedTime(eve, 'America/New_York', 3, 0)))).toBe('2026-03-08T07:00:00.000Z');
  });

  it('reads the zone of the unit once a minute and validates it', async () => {
    const execute = vi.fn().mockResolvedValueOnce([[{ timeZone: 'America/Manaus' }]]).mockResolvedValueOnce([[{ timeZone: 'nada' }]]);
    let clock = 0;
    const resolver = new UnitTimeZoneResolver({ execute } as unknown as Pool, () => clock);
    const tenant = { organizationId: 'org', unitId: 'unit' };
    expect(await resolver.zoneOf(tenant)).toBe('America/Manaus');
    expect(await resolver.zoneOf(tenant)).toBe('America/Manaus');
    expect(execute).toHaveBeenCalledTimes(1);
    expect(execute.mock.calls[0]![1]).toEqual(['org', 'unit']);
    clock = 60_001;
    expect(await resolver.zoneOf(tenant)).toBe('America/Bahia');
    expect(execute).toHaveBeenCalledTimes(2);
  });
});
