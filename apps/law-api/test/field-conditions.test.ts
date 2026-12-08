import { describe, expect, it } from 'vitest';
import { evaluateFieldCondition, fieldConditionFieldIds, isFieldCondition, type LawFieldCondition } from '@fokus/contracts';

const leaf = (fieldId: string, value: string): LawFieldCondition => ({ fieldId, test: 'equals', value });

describe('field conditions with and/or', () => {
  it('evaluates nested groups', () => {
    const condition: LawFieldCondition = { connector: 'and', items: [
      { connector: 'or', items: [leaf('canal', 'malote'), leaf('canal', 'pje')] },
      { connector: 'or', items: [leaf('prioridade', 'alta'), { fieldId: 'prazo', test: 'filled' }] },
    ] };
    expect(evaluateFieldCondition(condition, { canal: 'pje', prioridade: 'alta' })).toBe(true);
    expect(evaluateFieldCondition(condition, { canal: 'pje', prazo: '2026-01-01' })).toBe(true);
    expect(evaluateFieldCondition(condition, { canal: 'email', prioridade: 'alta' })).toBe(false);
    expect(evaluateFieldCondition(condition, { canal: 'pje' })).toBe(false);
    expect(evaluateFieldCondition(null, {})).toBe(true);
  });

  it('matches inside multi-select values and supports not_equals and empty', () => {
    expect(evaluateFieldCondition(leaf('tags', 'a'), { tags: ['a', 'b'] })).toBe(true);
    expect(evaluateFieldCondition({ fieldId: 'tags', test: 'not_equals', value: 'a' }, { tags: ['b'] })).toBe(true);
    expect(evaluateFieldCondition({ fieldId: 'x', test: 'empty' }, { x: '' })).toBe(true);
  });

  it('validates the shape, depth and size', () => {
    expect(isFieldCondition(leaf('a', 'b'))).toBe(true);
    expect(isFieldCondition({ connector: 'xor', items: [leaf('a', 'b')] })).toBe(false);
    expect(isFieldCondition({ connector: 'and', items: [] })).toBe(false);
    expect(isFieldCondition({ fieldId: 'a', test: 'equals' })).toBe(false);
    expect(isFieldCondition({ fieldId: 'a', test: 'filled', value: 1 })).toBe(false);
    const deep = { connector: 'and', items: [{ connector: 'and', items: [{ connector: 'and', items: [{ connector: 'and', items: [leaf('a', 'b')] }] }] }] };
    expect(isFieldCondition(deep)).toBe(false);
    expect(isFieldCondition({ connector: 'or', items: Array.from({ length: 13 }, (_, i) => leaf(`f${i}`, 'x')) })).toBe(false);
  });

  it('lists the cited fields', () => {
    expect(fieldConditionFieldIds({ connector: 'or', items: [leaf('a', '1'), { connector: 'and', items: [leaf('b', '2')] }] })).toEqual(['a', 'b']);
  });
});
