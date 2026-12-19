import { describe, expect, it, vi } from 'vitest';
import { drawByProduction, productionDrawIndex, selectByProduction, type ProductionAllocationCandidate } from '../src/production-allocation.js';

const person = (subject: string, productionUnits: number, pendingTasks: number, elapsedSinceLastDraw: number | null): ProductionAllocationCandidate =>
  ({ subject, productionUnits, pendingTasks, elapsedSinceLastDraw });

describe('production allocation selection', () => {
  it('prioritizes lower production only among candidates strictly below the limit', () => {
    const choose = vi.fn(() => 0);
    const candidates = [person('at-limit', 0, 5, 50), person('under-busy', 200, 2, 5), person('under-lower', 100, 4, 2)];
    expect(selectByProduction(candidates, 5, choose)).toBe('under-lower');
    expect(choose).not.toHaveBeenCalled();
  });

  it('considers everyone when nobody is below the limit', () => {
    expect(selectByProduction([person('higher', 300, 5, 7), person('lower', 100, 8, 2)], 5)).toBe('lower');
  });

  it('breaks a production tie by fewer pending tasks, then longer interval', () => {
    const candidates = [person('more-pending', 100, 3, 100), person('recent', 100, 2, 3), person('older', 100, 2, 10)];
    expect(selectByProduction(candidates, 5)).toBe('older');
  });

  it('prioritizes no recorded draw since rollout and randomly resolves ties among those candidates', () => {
    const candidates = [person('previous', 100, 2, 999999), person('never-a', 100, 2, null), person('never-b', 100, 2, null)];
    const choose = vi.fn(() => 1);
    expect(selectByProduction(candidates, 5, choose)).toBe('never-b');
    expect(choose).toHaveBeenCalledWith(2);
    expect(selectByProduction(candidates.slice(0, 2), 5)).toBe('never-a');
  });
  it('draws only among fully tied candidates and does not mutate input', () => {
    const candidates = [person('tied-a', 100, 2, 10), person('different', 100, 3, 10), person('tied-b', 100, 2, 10)];
    const original = structuredClone(candidates);
    const choose = vi.fn(() => 1);
    expect(selectByProduction(candidates, 5, choose)).toBe('tied-b');
    expect(choose).toHaveBeenCalledOnce();
    expect(choose).toHaveBeenCalledWith(2);
    expect(candidates).toEqual(original);
  });

  it('returns no subject for an empty eligible list', () => {
    expect(selectByProduction([], 5)).toBeUndefined();
  });

  it.each([-1, NaN, Infinity, 1.5, Number.MAX_SAFE_INTEGER + 1])('rejects invalid limit %s', (value) => {
    expect(() => selectByProduction([], value)).toThrow(RangeError);
  });

  it.each(['productionUnits', 'pendingTasks', 'elapsedSinceLastDraw'] as const)('rejects invalid %s', (key) => {
    for (const value of [-1, NaN, Infinity, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
      expect(() => selectByProduction([{ ...person('synthetic', 1, 1, 1), [key]: value }], 2)).toThrow(RangeError);
    }
  });

  it('rejects empty and duplicate subjects instead of biasing a draw', () => {
    expect(() => selectByProduction([person('', 1, 1, 1)], 2)).toThrow(RangeError);
    expect(() => selectByProduction([person('same', 1, 1, 1), person('same', 1, 1, 1)], 2)).toThrow(RangeError);
  });

  it.each([-1, 2, 0.5, NaN])('rejects an invalid draw index %s', (index) => {
    expect(() => selectByProduction([person('a', 1, 1, 1), person('b', 1, 1, 1)], 2, () => index)).toThrow(RangeError);
  });

  it('repete o empate a partir da semente (REI-854)', () => {
    const candidates = [person('tied-a', 100, 2, 10), person('tied-b', 100, 2, 10)];
    const first = drawByProduction(candidates, 5, 'seed-one');
    const second = drawByProduction(candidates, 5, 'seed-one');
    expect(first.subject).toBe(second.subject);
    expect(first.tied).toHaveLength(2);
    expect(productionDrawIndex('seed-one', 2)).toBe(productionDrawIndex('seed-one', 2));
  });
});