import { describe, expect, it } from 'vitest';
import {
  effectivePriority, escalatedPriority, TaskModelInvalidError, validateTaskModel, type TaskModelInput,
} from '../src/task-models.js';

const valid: TaskModelInput = {
  name: 'Expedir', points: 3, minimumPriority: 'high', maximumDays: 5,
  rules: [
    { criterion: 'role', role: 'server', conditions: { actClasses: ['Mandado de citação'] } },
    { criterion: 'least_loaded', conditions: { priorities: ['urgent', 'critical'], maxOpenTasks: 8 } },
  ],
};

describe('validateTaskModel', () => {
  it('accepts a model with ordered allocation rules and conditions', () => {
    expect(() => validateTaskModel(valid)).not.toThrow();
  });

  it.each<[string, Partial<TaskModelInput>]>([
    ['empty name', { name: '' }],
    ['padded name', { name: ' Expedir' }],
    ['points below 1', { points: 0 }],
    ['points above 5', { points: 6 }],
    ['fractional points', { points: 2.5 }],
    ['unknown priority', { minimumPriority: 'none' as never }],
    ['zero days', { maximumDays: 0 }],
    ['too many days', { maximumDays: 3651 }],
    ['zero escalation days', { overdueDaysPerLevel: 0 }],
    ['user rule without assignee', { rules: [{ criterion: 'user' }] }],
    ['role rule with an assignee', { rules: [{ criterion: 'role', role: 'lead', assigneeSubject: 'x' }] }],
    ['role rule without a role', { rules: [{ criterion: 'role' }] }],
    ['unknown criterion', { rules: [{ criterion: 'random' as never }] }],
    ['negative open-task limit', { rules: [{ criterion: 'least_loaded', conditions: { maxOpenTasks: -1 } }] }],
    ['unknown priority in a condition', { rules: [{ criterion: 'least_loaded', conditions: { priorities: ['x' as never] } }] }],
    ['stage without a name', { stages: [{ name: '', maximumDays: 2, notify: 'lead' }] }],
    ['stage above 90 days', { maximumDays: 365, stages: [{ name: 'Em minuta', maximumDays: 91, notify: 'lead' }] }],
    ['stages summing more than the maximum execution time', { maximumDays: 9, stages: [
      { name: 'Expedir', maximumDays: 8, notify: 'assignee' }, { name: 'Assinar', maximumDays: 2, notify: 'lead' }] }],
    ['stage with zero days', { stages: [{ name: 'Em minuta', maximumDays: 0, notify: 'lead' }] }],
    ['stage with unknown notify', { stages: [{ name: 'Em minuta', maximumDays: 2, notify: 'all' as never }] }],
    ['duplicated stage names', { stages: [{ name: 'Em minuta', maximumDays: 2, notify: 'lead' }, { name: 'em minuta', maximumDays: 1, notify: 'both' }] }],
    ['too many stages', { stages: Array.from({ length: 21 }, (_, i) => ({ name: `Etapa ${i}`, maximumDays: 1, notify: 'nobody' as const })) }],
    ['too many rules', { rules: Array.from({ length: 21 }, () => ({ criterion: 'least_loaded' as const })) }],
  ])('refuses %s', (_label, change) => {
    expect(() => validateTaskModel({ ...valid, ...change })).toThrow(TaskModelInvalidError);
  });
});

describe('validateTaskModel stages', () => {
  it('accepts ordered stages with a maximum time and who is notified', () => {
    expect(() => validateTaskModel({ ...valid, stages: [
      { name: 'Em minuta', maximumDays: 3, notify: 'assignee' }, { name: 'Em revisão', maximumDays: 2, notify: 'both' },
    ] })).not.toThrow();
    // O prazo máximo de execução (5 dias no modelo de teste) pode ser exatamente a soma das etapas.
    expect(() => validateTaskModel({ ...valid, maximumDays: 5, stages: [
      { name: 'Em minuta', maximumDays: 3, notify: 'assignee' }, { name: 'Em revisão', maximumDays: 2, notify: 'both' },
    ] })).not.toThrow();
  });
});

describe('effectivePriority', () => {
  it('takes the higher of the expedition priority and the model floor', () => {
    expect(effectivePriority('medium', 'high')).toBe('high');
    expect(effectivePriority('urgent', 'high')).toBe('urgent');
    expect(effectivePriority('low', 'low')).toBe('low');
  });
});

describe('escalatedPriority', () => {
  it('raises one level for every 5 overdue days, up to the maximum', () => {
    expect(escalatedPriority('medium', 0, 5)).toBe('medium');
    expect(escalatedPriority('medium', 4, 5)).toBe('medium');
    expect(escalatedPriority('medium', 5, 5)).toBe('high');
    expect(escalatedPriority('medium', 11, 5)).toBe('urgent');
    expect(escalatedPriority('medium', 400, 5)).toBe('critical');
  });

  it('keeps the base when the task is not overdue', () => {
    expect(escalatedPriority('high', -3, 5)).toBe('high');
    expect(escalatedPriority('high', Number.NaN, 5)).toBe('high');
  });
});
