import { describe, expect, it } from 'vitest';
import { parseTaskPoints } from './task-production-score';

describe('parseTaskPoints', () => {
  it('aceita inteiros de 1 a 5', () => {
    expect([1, 2, 3, 4, 5].map((n) => parseTaskPoints(String(n)))).toEqual([1, 2, 3, 4, 5]);
    expect(parseTaskPoints(' 3 ')).toBe(3);
  });
  it('recusa zero, maiores que 5, decimais e texto', () => {
    for (const raw of ['0', '6', '2.5', '2,5', 'a', '']) expect(parseTaskPoints(raw)).toBeNull();
  });
});
