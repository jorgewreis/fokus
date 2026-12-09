import { describe, expect, it } from 'vitest';
import {
  normalizeRegisteredTaskPoints,
  reviseProductionComplexity,
  reviseProductionTaskPoints,
  snapshotProductionScore,
  type ProductionScoreInput,
} from '../src/production-score.js';

function input(overrides: Partial<ProductionScoreInput> = {}): ProductionScoreInput {
  return {
    completion: 'human', completedBy: 'person-synthetic', taskPoints: 2, complexityCode: 'medium',
    defaultComplexityCode: 'low', complexityWeightsTenths: { low: 2, medium: 6, high: 10 },
    taskPriorityWeightTenths: 6, processPriorityCount: 2, ...overrides,
  };
}

describe('normalizeRegisteredTaskPoints (REI-672)', () => {
  it('defaults omitted or null to 1 and accepts 1–5', () => {
    expect(normalizeRegisteredTaskPoints(undefined)).toBe(1);
    expect(normalizeRegisteredTaskPoints(null)).toBe(1);
    expect(normalizeRegisteredTaskPoints(3)).toBe(3);
  });

  it.each([0, 6, 1.5, NaN])('rejects %s', (value) => {
    expect(() => normalizeRegisteredTaskPoints(value)).toThrow(RangeError);
  });
});

describe('production score snapshots', () => {
  it('adds task points, configured complexity and priority, and one point per process priority exactly in tenths', () => {
    expect(snapshotProductionScore(input())).toMatchObject({ scoreTenths: 52, needsComplexityReview: false });
  });

  it('uses one task point without review when task points are missing', () => {
    expect(snapshotProductionScore(input({ taskPoints: null }))).toMatchObject({ taskPoints: 1, scoreTenths: 42, needsComplexityReview: false });
  });

  it('uses the configured default complexity and flags it for review', () => {
    expect(snapshotProductionScore(input({ complexityCode: null }))).toMatchObject({ scoreTenths: 48, needsComplexityReview: true });
  });

  it('does not compute or produce any notification for an automatic completion with no identified person', () => {
    expect(snapshotProductionScore(input({ completion: 'automatic', completedBy: null }))).toBeNull();
  });

  it('refuses a human completion without an identified person', () => {
    expect(() => snapshotProductionScore(input({ completedBy: null }))).toThrow(RangeError);
    expect(() => snapshotProductionScore(input({ completedBy: '   ' }))).toThrow(RangeError);
  });

  it('revises complexity with captured weights, unaffected by subsequent changes to configuration', () => {
    const mutableWeights = { low: 2, medium: 6, high: 10 };
    const original = snapshotProductionScore(input({ complexityCode: null, complexityWeightsTenths: mutableWeights }));
    if (!original) throw new Error('Expected credited completion');
    mutableWeights.high = 100;
    const revised = reviseProductionComplexity(original, 'high');
    expect(revised).toMatchObject({ scoreTenths: 56, needsComplexityReview: false });
    expect(original).toMatchObject({ scoreTenths: 48, needsComplexityReview: true });
    expect(revised.complexityWeightsTenths.high).toBe(10);
  });

  it('rejects complexity not present in the historical configuration', () => {
    const original = snapshotProductionScore(input());
    if (!original) throw new Error('Expected credited completion');
    expect(() => reviseProductionComplexity(original, 'later-created')).toThrow(RangeError);
  });

  it.each([-1, 0, 6, 1.5, NaN])('rejects task score %s outside 1–5 integer points', (taskPoints) => {
    expect(() => snapshotProductionScore(input({ taskPoints }))).toThrow(RangeError);
  });

  it.each([-1, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])('rejects invalid non-integer or unsafe measures %s', (value) => {
    expect(() => snapshotProductionScore(input({ taskPriorityWeightTenths: value }))).toThrow(RangeError);
    expect(() => snapshotProductionScore(input({ processPriorityCount: value }))).toThrow(RangeError);
    expect(() => snapshotProductionScore(input({ complexityWeightsTenths: { low: value, medium: 6 } }))).toThrow(RangeError);
  });

  it('rejects a missing configured default or selected complexity', () => {
    expect(() => snapshotProductionScore(input({ defaultComplexityCode: 'unknown' }))).toThrow(RangeError);
    expect(() => snapshotProductionScore(input({ complexityCode: 'unknown' }))).toThrow(RangeError);
  });

  it('rejects overflow even when all individual inputs are safe integers', () => {
    expect(() => snapshotProductionScore(input({ processPriorityCount: Number.MAX_SAFE_INTEGER }))).toThrow(RangeError);
  });
});

describe('task score correction', () => {
  it('recalculates corrected individual points with the original completion values and leaves the original immutable', () => {
    const original = snapshotProductionScore(input({ taskPoints: null, complexityCode: null }));
    if (!original) throw new Error('Expected credited completion');
    const revised = reviseProductionTaskPoints(original, 5);
    expect(revised).toMatchObject({ taskPoints: 5, scoreTenths: 78, needsComplexityReview: true });
    expect(revised.complexityWeightsTenths).toEqual(original.complexityWeightsTenths);
    expect(original).toMatchObject({ taskPoints: 1, scoreTenths: 38, needsComplexityReview: true });
    expect(revised.taskPriorityWeightTenths).toBe(original.taskPriorityWeightTenths);
    expect(revised.processPriorityCount).toBe(original.processPriorityCount);
    expect(revised.completedBy).toBe(original.completedBy);
  });

  it.each([-1, 0, 6, 1.5, NaN])('rejects correction outside integer range 1–5: %s', (points) => {
    const original = snapshotProductionScore(input());
    if (!original) throw new Error('Expected credited completion');
    expect(() => reviseProductionTaskPoints(original, points)).toThrow(RangeError);
  });
});
