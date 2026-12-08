import { describe, expect, it } from 'vitest';
import { historyRange } from '../src/central-history.js';

describe('central history range', () => {
  it('lists the 70 Salvador days ending today, oldest first', () => {
    const range = historyRange(new Date('2026-12-08T14:47:00Z'), 70);
    expect(range.to).toBe('2026-12-08');
    expect(range.from).toBe('2026-09-30');
    expect(range.list).toHaveLength(70);
    expect(range.list[0]).toBe('2026-09-30');
    expect(range.list[69]).toBe('2026-12-08');
  });

  it('uses the Salvador date before midnight UTC', () => {
    // 02:30 UTC de 8/12 ainda é 7/12 em Salvador.
    expect(historyRange(new Date('2026-12-08T02:30:00Z'), 1).list).toEqual(['2026-12-07']);
  });
});
