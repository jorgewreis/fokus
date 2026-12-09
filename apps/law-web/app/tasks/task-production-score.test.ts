import { describe, expect, it } from 'vitest';
import {
  formatProductionScore,
  parseTaskPoints,
  productionScore,
  productionScoreDenominator,
  productionScorePossible,
  weightLabel,
} from './task-production-score';

describe('productionScore', () => {
  it('uses denominator = possible total / 5 so the task max is 5', () => {
    expect(productionScorePossible(2)).toBe(45);
    expect(productionScoreDenominator(2)).toBe(9);
    // ct=6, pt=6, duas prioridades (20), p=2 → 34 / 9
    expect(productionScore(6, 6, 2, 2)).toBeCloseTo(34 / 9, 10);
  });

  it('reaches exactly 5 at the maximum of the variable terms for any process-priority count', () => {
    expect(productionScore(10, 10, 0, 5)).toBe(5);
    expect(productionScore(10, 10, 2, 5)).toBe(5);
    expect(productionScore(10, 10, 5, 5)).toBe(5);
  });

  it('lets the creation points enter as the informed integer', () => {
    expect(productionScore(2, 2, 0, 1)).toBeCloseTo(5 / 5, 10);
    expect(productionScore(10, 10, 1, 5)).toBe(5);
  });
});

describe('parseTaskPoints', () => {
  it('accepts integers from 1 to 5', () => {
    expect(parseTaskPoints('1')).toBe(1);
    expect(parseTaskPoints('5')).toBe(5);
  });

  it('rejects values outside the creation range', () => {
    expect(parseTaskPoints('0')).toBeNull();
    expect(parseTaskPoints('6')).toBeNull();
    expect(parseTaskPoints('2.5')).toBeNull();
    expect(parseTaskPoints('')).toBeNull();
  });
});

describe('labels', () => {
  it('renders tenths as the existing 0,2–1,0 labels', () => {
    expect(weightLabel(2)).toBe('0,2');
    expect(weightLabel(10)).toBe('1,0');
  });

  it('formats the normalized score for the preview', () => {
    expect(formatProductionScore(34 / 9)).toMatch(/^3,7/);
  });
});
