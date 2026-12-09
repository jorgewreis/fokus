import { describe, expect, it } from 'vitest';
import { formatProductionScore, productionScore } from '../tasks/task-production-score';
import {
  SAMPLE_PEOPLE,
  cancelledOutcome,
  confirmedOutcome,
  simulateSuggestion,
} from './simulate';

describe('simulateSuggestion', () => {
  const enabled = SAMPLE_PEOPLE.filter((person) => person.enabledByDefault);
  const taskScore = productionScore(6, 6, 2, 2);

  it('suggests Bruno when Ana, Bruno and Carla start enabled', () => {
    const outcome = simulateSuggestion(enabled, 8, taskScore, () => 0);
    expect(outcome).toMatchObject({
      kind: 'suggestion',
      name: 'Bruno (exemplo)',
      title: 'Sugestão: Bruno (exemplo)',
    });
    expect(outcome.message).toContain(`${formatProductionScore(taskScore)} pontos pela fórmula (ct + pt + pp + p) / (total possível / 5)`);
  });

  it('reports empty when nobody is selected', () => {
    expect(simulateSuggestion([], 8, taskScore)).toMatchObject({ kind: 'empty', title: 'Nenhuma pessoa habilitada' });
  });

  it('rejects an invalid pending limit', () => {
    expect(simulateSuggestion(enabled, 0, taskScore)).toMatchObject({ kind: 'invalid_limit' });
    expect(simulateSuggestion(enabled, 51, taskScore)).toMatchObject({ kind: 'invalid_limit' });
  });

  it('breaks a full tie with the injected draw', () => {
    const tied = SAMPLE_PEOPLE.filter((person) => person.id === 'daniela' || person.id === 'elisa');
    expect(simulateSuggestion(tied, 8, taskScore, () => 1)).toMatchObject({
      kind: 'suggestion',
      name: 'Elisa (exemplo)',
    });
  });
});

describe('confirmation and cancellation outcomes', () => {
  it('distinguishes confirmed allocation from a suggestion label', () => {
    const suggestion = simulateSuggestion(
      SAMPLE_PEOPLE.filter((person) => person.enabledByDefault),
      8,
      productionScore(6, 6, 2, 2),
      () => 0,
    );
    const confirmed = confirmedOutcome();
    expect(suggestion.kind).toBe('suggestion');
    expect(suggestion.title.startsWith('Sugestão:')).toBe(true);
    expect(confirmed.kind).toBe('confirmed');
    expect(confirmed.title).toBe('Confirmação simulada');
    expect(confirmed.title).not.toContain('Sugestão');
  });

  it('exposes a cancel outcome that clears the suggestion wording', () => {
    const cancelled = cancelledOutcome();
    expect(cancelled).toEqual({
      kind: 'cancelled',
      title: 'Prévia cancelada',
      message: 'Nenhuma tarefa foi atribuída.',
    });
  });
});
