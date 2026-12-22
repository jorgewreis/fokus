import { describe, expect, it } from 'vitest';
import { isFreshEntry, newestEntries } from '../src/court-consultations.js';

const entry = (date: string | null, title = date ?? 'sem data', at: string | null = null) => ({ date, title, at });

describe('limite de andamentos guardados por consulta (REI-895)', () => {
  it('guarda os mais recentes, em qualquer ordem da fonte, sem reordenar', () => {
    expect(newestEntries([entry('2026-01-01'), entry('2026-03-01'), entry(null), entry('2026-02-01')], 2).map((item) => item.title)).toEqual(['2026-03-01', '2026-02-01']);
    expect(newestEntries([entry('2026-02-01'), entry('2026-01-01')], 5).map((item) => item.title)).toEqual(['2026-02-01', '2026-01-01']);
    // No mesmo dia, a hora decide.
    expect(newestEntries([entry('2026-02-01', 'cedo', '2026-02-01T09:00:00.000Z'), entry('2026-02-01', 'tarde', '2026-02-01T18:00:00.000Z')], 1).map((item) => item.title)).toEqual(['tarde']);
  });

  it('num resultado cortado, só conta como movimentação o que é próximo da consulta anterior em diante', () => {
    const consulted = new Date('2026-12-20T12:00:00Z');
    expect(isFreshEntry(entry('2026-06-01'), true, consulted)).toBe(false);
    expect(isFreshEntry(entry('2026-12-05'), true, consulted)).toBe(true);
    expect(isFreshEntry(entry('2026-06-01'), false, consulted)).toBe(true);
    expect(isFreshEntry(entry('2026-06-01'), true, null)).toBe(true);
  });
});
