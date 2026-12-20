import { describe, expect, it } from 'vitest';
import { DEFAULT_UNIT_TIME_ZONE, msUntilZonedTime, zonedDay } from '../src/unit-time-zone.js';

const bahiaDay = (now: Date) => zonedDay(now, DEFAULT_UNIT_TIME_ZONE);
const msUntilBahiaTime = (now: Date, hour: number, minute: number) => msUntilZonedTime(now, DEFAULT_UNIT_TIME_ZONE, hour, minute);

describe('central snapshots clock', () => {
  it('uses the Salvador civil date, not UTC', () => {
    // 02:30 UTC de 8/12 ainda é 23:30 de 7/12 em Salvador.
    expect(bahiaDay(new Date('2026-12-08T02:30:00Z'))).toBe('2026-12-07');
    expect(bahiaDay(new Date('2026-12-08T14:47:00Z'))).toBe('2026-12-08');
  });

  it('schedules 00:05 Salvador time for the next run', () => {
    // 14:47 UTC = 11:47 em Salvador: próximo 00:05 é 9/12 03:05 UTC.
    const now = new Date('2026-12-08T14:47:00Z');
    const next = new Date(now.getTime() + msUntilBahiaTime(now, 0, 5));
    expect(next.toISOString()).toBe('2026-12-09T03:05:00.000Z');
  });

  it('schedules the same day when 00:05 has not yet passed', () => {
    // 02:00 UTC = 23:00 de 7/12 em Salvador: próximo 00:05 é 8/12 03:05 UTC.
    const now = new Date('2026-12-08T02:00:00Z');
    const next = new Date(now.getTime() + msUntilBahiaTime(now, 0, 5));
    expect(next.toISOString()).toBe('2026-12-08T03:05:00.000Z');
  });
});
