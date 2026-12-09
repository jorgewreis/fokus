import { describe, expect, it } from 'vitest';
import { evaluateTemplateConditions, type LawExpeditionCondition } from '@fokus/contracts';

const preso: LawExpeditionCondition = { question: 1, answer: 'yes' };
const semAdvogado = (join: 'and' | 'or'): LawExpeditionCondition => ({ question: 2, answer: 'no', join });
const menor = (join: 'and' | 'or'): LawExpeditionCondition => ({ question: 3, answer: 'yes', join });

describe('condições de uma tarefa condicional', () => {
  it('uma condição entra quando a resposta é a esperada, sim ou não', () => {
    expect(evaluateTemplateConditions([preso], [true])).toBe(true);
    expect(evaluateTemplateConditions([preso], [false])).toBe(false);
    expect(evaluateTemplateConditions([{ question: 1, answer: 'no' }], [false])).toBe(true);
  });
  it('"e" exige todas; "ou" basta uma', () => {
    expect(evaluateTemplateConditions([preso, semAdvogado('and')], [true, false])).toBe(true);
    expect(evaluateTemplateConditions([preso, semAdvogado('and')], [true, true])).toBe(false);
    expect(evaluateTemplateConditions([preso, semAdvogado('or')], [false, false])).toBe(true);
    expect(evaluateTemplateConditions([preso, semAdvogado('or')], [false, true])).toBe(false);
  });
  it('"e" é avaliado antes de "ou"', () => {
    const conditions = [preso, semAdvogado('and'), menor('or')];
    // (preso E sem advogado) OU menor
    expect(evaluateTemplateConditions(conditions, [true, true, true])).toBe(true);
    expect(evaluateTemplateConditions(conditions, [true, true, false])).toBe(false);
    expect(evaluateTemplateConditions(conditions, [false, false, true])).toBe(true);
    expect(evaluateTemplateConditions(conditions, [true, false, false])).toBe(true);
  });
  it('falta resposta só quando ela ainda pode mudar o resultado', () => {
    expect(evaluateTemplateConditions([preso, semAdvogado('and')], [null, false])).toBeUndefined();
    expect(evaluateTemplateConditions([preso, semAdvogado('and')], [false, null])).toBe(false);
    expect(evaluateTemplateConditions([preso, semAdvogado('or')], [true, null])).toBe(true);
    expect(evaluateTemplateConditions([preso, semAdvogado('or')], [false, null])).toBeUndefined();
  });
});
