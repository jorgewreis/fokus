import { describe, expect, it } from 'vitest';
import { directionTarget, effectiveTransitions, stageFlowProblem } from '../src/task-stage-flow.js';
import { TaskModelInvalidError, validateTaskModel, type TaskModelInput } from '../src/task-models.js';

describe('effectiveTransitions', () => {
  it('defaults to going back one stage and forward one, the last forward to Concluída', () => {
    expect(effectiveTransitions(1, 3, null)).toEqual([2]);
    expect(effectiveTransitions(2, 3, null)).toEqual([1, 3]);
    expect(effectiveTransitions(3, 3, null)).toEqual([0, 2]);
  });
  it('uses the stored destinations, sorted and unique', () => {
    expect(effectiveTransitions(3, 4, [4, 2, 2, 0])).toEqual([0, 2, 4]);
  });
});

describe('directionTarget', () => {
  it('moves to the nearest allowed destination and never to Concluída', () => {
    expect(directionTarget(3, [0, 2, 4], 'next')).toBe(4);
    expect(directionTarget(3, [0, 1, 2], 'previous')).toBe(2);
    expect(directionTarget(4, [0], 'next')).toBeNull();
    expect(directionTarget(1, [2], 'previous')).toBeNull();
  });
  it('can skip a stage when the model allows it', () => {
    expect(directionTarget(1, [3], 'next')).toBe(3);
  });
});

describe('stageFlowProblem', () => {
  const base = [{ nature: 'common' as const }, { nature: 'signature' as const, requiresProof: true }, { nature: 'dispatch' as const }];
  it('accepts a coherent flow', () => {
    expect(stageFlowProblem([{ transitions: [2] }, { ...base[1], transitions: [3, 1] }, { ...base[2], transitions: [0] }])).toBeNull();
  });
  it.each<[string, Parameters<typeof stageFlowProblem>[0]]>([
    ['proof on a common stage', [{ nature: 'common', requiresProof: true }]],
    ['unknown nature', [{ nature: 'x' as never }]],
    ['transition to itself', [{ transitions: [1] }, {}]],
    ['transition beyond the last stage', [{ transitions: [5] }, {}]],
    ['negative transition', [{ transitions: [-1] }, {}]],
    ['repeated transition', [{ transitions: [2, 2] }, {}]],
    ['empty transitions', [{ transitions: [] }, {}]],
  ])('refuses %s', (_name, stages) => {
    expect(stageFlowProblem(stages)).not.toBeNull();
  });
});

describe('validateTaskModel with a flow', () => {
  const model: TaskModelInput = {
    name: 'Minutar', points: 2, minimumPriority: 'low', maximumDays: 10, rules: [],
    stages: [
      { name: 'Em minuta', maximumDays: 3, notify: 'assignee', transitions: [2] },
      { name: 'Aguardando assinatura', maximumDays: 2, notify: 'lead', nature: 'signature', requiresProof: true, transitions: [3, 1] },
      { name: 'Aguardando envio', maximumDays: 2, notify: 'assignee', nature: 'dispatch', transitions: [0] },
    ],
  };
  it('accepts a flow with signature and dispatch', () => { expect(() => validateTaskModel(model)).not.toThrow(); });
  it('refuses a flow that points at a missing stage', () => {
    const broken = { ...model, stages: [{ ...model.stages![0], transitions: [9] }, ...model.stages!.slice(1)] };
    expect(() => validateTaskModel(broken)).toThrow(TaskModelInvalidError);
  });
});
