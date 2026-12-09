import { describe, expect, it } from 'vitest';
import { parseTaskPoints, productionScore, weightLabel } from './task-production-score';

describe('productionScore', () => {
  it('applies (ct + pt + pp + p) / 10 with existing tenths scales and creation points', () => {
    // ct=6 (0,6), pt=6 (0,6), duas prioridades processuais (20), p=2 informado na criação
    expect(productionScore(6, 6, 2, 2)).toBe(3.4);
  });

  it('lets the creation points enter as the informed integer', () => {
    expect(productionScore(2, 2, 0, 1)).toBe(0.5);
    expect(productionScore(10, 10, 1, 5)).toBe(3.5);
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

describe('weightLabel', () => {
  it('renders tenths as the existing 0,2–1,0 labels', () => {
    expect(weightLabel(2)).toBe('0,2');
    expect(weightLabel(10)).toBe('1,0');
  });
});
