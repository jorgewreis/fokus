import { describe, expect, it } from 'vitest';
import { formatProductionScore, productionScore } from '../tasks/task-production-score';
import {
  SAMPLE_PEOPLE,
  cancelledOutcome,
  confirmedOutcome,
  conflictOutcome,
  emptyOutcome,
  simulateSuggestion,
  unavailableOutcome,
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
      tone: 'suggestion',
    });
    expect(outcome.message).toContain(`${formatProductionScore(taskScore)} pontos pela fórmula (ct + pt + pp + p) / (total possível / 5)`);
  });

  it('reports empty when nobody is selected', () => {
    const outcome = simulateSuggestion([], 8, taskScore);
    expect(outcome).toMatchObject({
      kind: 'empty',
      title: 'Nenhuma pessoa selecionada',
      tone: 'blocked',
    });
    expect(outcome.reason).toMatch(/pelo menos uma pessoa/i);
    expect(outcome.reviewAlternative).toMatch(/Marque participantes elegíveis/i);
    expect(outcome.noAssignment).toMatch(/Nenhuma tarefa foi atribuída/i);
  });

  it('explains unavailability when only ineligible people are selected', () => {
    const blocked = SAMPLE_PEOPLE.filter((person) => !person.eligible);
    const outcome = simulateSuggestion(blocked, 8, taskScore);
    expect(outcome).toMatchObject({
      kind: 'unavailable',
      title: 'Nenhum responsável elegível',
      tone: 'blocked',
    });
    expect(outcome.reason).toContain('Gisele (exemplo)');
    expect(outcome.reason).toContain('Sem acesso ao processo');
    expect(outcome.reason).toContain('Heitor (exemplo)');
    expect(outcome.reviewAlternative).toMatch(/Revise quem está ativo/i);
    expect(outcome.noAssignment).toMatch(/aprovação humana continua obrigatória/i);
  });

  it('ignores ineligible people when eligible candidates remain', () => {
    const mixed = SAMPLE_PEOPLE.filter((person) => person.id === 'bruno' || person.id === 'gisele');
    expect(simulateSuggestion(mixed, 8, taskScore, () => 0)).toMatchObject({
      kind: 'suggestion',
      name: 'Bruno (exemplo)',
    });
  });

  it('rejects an invalid pending limit', () => {
    expect(simulateSuggestion(enabled, 0, taskScore)).toMatchObject({ kind: 'invalid_limit', tone: 'blocked' });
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

describe('confirmation, cancellation and conflict outcomes', () => {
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
    expect(confirmed.noAssignment).toMatch(/Nenhuma tarefa foi atribuída/i);
  });

  it('exposes a cancel outcome that clears the suggestion wording', () => {
    const cancelled = cancelledOutcome();
    expect(cancelled).toMatchObject({
      kind: 'cancelled',
      title: 'Prévia cancelada',
      message: 'Nenhuma tarefa foi atribuída.',
      noAssignment: expect.stringMatching(/Nenhuma tarefa foi atribuída/i),
    });
  });

  it('explains a simulated conflict with a review alternative and no silent assignment', () => {
    const conflict = conflictOutcome();
    expect(conflict).toMatchObject({
      kind: 'conflict',
      title: 'Conflito de alocação simulado',
      tone: 'conflict',
    });
    expect(conflict.reason).toMatch(/sugestão antiga não pode ser confirmada/i);
    expect(conflict.reviewAlternative).toMatch(/simule de novo/i);
    expect(conflict.noAssignment).toMatch(/aprovação humana continua obrigatória/i);
  });

  it('keeps empty and unavailable helpers aligned with simulateSuggestion', () => {
    expect(emptyOutcome().kind).toBe('empty');
    const blocked = SAMPLE_PEOPLE.filter((person) => !person.eligible);
    expect(unavailableOutcome(blocked).reason).toContain('Gisele (exemplo)');
  });
});
