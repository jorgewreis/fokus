import { describe, expect, it } from 'vitest';
import { compareVersions, draftFromVersion, summarizeChanges, tasksPayload, validateDraft } from './template-versions';

describe('compareVersions', () => {
  it('reports added, removed and changed deadlines against the previous version', () => {
    const before = [{ title: 'Intimar', dueInDays: 5 }, { title: 'Certificar', dueInDays: 2 }, { title: 'Arquivar', dueInDays: 1 }];
    const after = [{ title: 'Intimar', dueInDays: 7 }, { title: 'Arquivar', dueInDays: 1 }, { title: 'Publicar', dueInDays: 3 }];
    const changes = compareVersions(before, after);
    expect(changes).toEqual([
      { kind: 'changed', title: 'Intimar', from: 5, to: 7 },
      { kind: 'unchanged', title: 'Arquivar', to: 1 },
      { kind: 'added', title: 'Publicar', to: 3 },
      { kind: 'removed', title: 'Certificar', from: 2 },
    ]);
    expect(summarizeChanges(changes)).toEqual({ added: 1, removed: 1, changed: 1 });
  });

  it('pairs repeated titles by occurrence instead of collapsing them', () => {
    const before = [{ title: 'Intimar', dueInDays: 1 }, { title: 'Intimar', dueInDays: 4 }];
    const after = [{ title: 'Intimar', dueInDays: 1 }];
    expect(compareVersions(before, after)).toEqual([
      { kind: 'unchanged', title: 'Intimar', to: 1 },
      { kind: 'removed', title: 'Intimar', from: 4 },
    ]);
  });

  it('treats identical versions as having no difference', () => {
    const tasks = [{ title: 'Ouvir', dueInDays: 3 }];
    expect(summarizeChanges(compareVersions(tasks, tasks))).toEqual({ added: 0, removed: 0, changed: 0 });
  });
});

describe('validateDraft', () => {
  const task = { title: 'Intimar', dueInDays: 5 };

  it('accepts a named draft with valid tasks', () => {
    expect(validateDraft('Expedição padrão', [task])).toBeNull();
  });

  it('rejects an empty name, no tasks and blank titles', () => {
    expect(validateDraft('  ', [task])).toMatch(/nome/);
    expect(validateDraft('Modelo', [])).toMatch(/pelo menos uma tarefa/);
    expect(validateDraft('Modelo', [{ title: ' ', dueInDays: 1 }])).toMatch(/tarefa 1/);
  });

  it('rejects deadlines outside the 1 to 3650 day range or not integers', () => {
    expect(validateDraft('Modelo', [{ title: 'A', dueInDays: 0 }])).toMatch(/1 a 3650/);
    expect(validateDraft('Modelo', [{ title: 'A', dueInDays: 3651 }])).toMatch(/1 a 3650/);
    expect(validateDraft('Modelo', [{ title: 'A', dueInDays: 2.5 }])).toMatch(/1 a 3650/);
  });
});

describe('conditional tasks and questions', () => {
  const tasks = [
    { title: 'Minutar', dueInDays: 2 },
    { title: 'Escolta', dueInDays: 3, entry: 'conditional' as const, conditions: [{ question: 0, answer: 'yes' as const }] },
    { title: 'Certidão', dueInDays: 2, entry: 'optional' as const },
  ];
  it('accepts a model with a question for the conditional task', () => {
    expect(validateDraft('Modelo', tasks, ['O réu está preso?'])).toBeNull();
  });
  it('refuses a conditional task without a question, blank or repeated questions, and a model with no task that always enters', () => {
    expect(validateDraft('Modelo', tasks, [])).toMatch(/tarefa condicional 2/);
    expect(validateDraft('Modelo', tasks, [' '])).toMatch(/pergunta 1/);
    expect(validateDraft('Modelo', tasks, ['Preso?', 'preso?'])).toMatch(/duas perguntas/);
    expect(validateDraft('Modelo', [{ title: 'Certidão', dueInDays: 2, entry: 'optional' }], [])).toMatch(/entrar sempre/);
  });
  it('counts questions from 1 in the API and from 0 in the draft', () => {
    const draft = draftFromVersion([{ title: 'Escolta', dueInDays: 3, entry: 'conditional', question: 1 }]);
    expect(draft[0]).toMatchObject({ entry: 'conditional', conditions: [{ question: 0, answer: 'yes' }] });
    expect(tasksPayload(tasks)).toEqual([
      { title: 'Minutar', dueInDays: 2 },
      { title: 'Escolta', dueInDays: 3, entry: 'conditional', conditions: [{ question: 1, answer: 'yes' }] },
      { title: 'Certidão', dueInDays: 2, entry: 'optional' },
    ]);
  });
  it('keeps answers and the "e"/"ou" joins of several conditions, from 1 in the API and from 0 in the draft', () => {
    const draft = draftFromVersion([{ title: 'Escolta', dueInDays: 3, entry: 'conditional', conditions: [
      { question: 1, answer: 'yes' }, { question: 2, answer: 'no', join: 'and' }, { question: 3, answer: 'yes', join: 'or' }] }]);
    expect(draft[0]!.conditions).toEqual([{ question: 0, answer: 'yes' }, { question: 1, answer: 'no', join: 'and' }, { question: 2, answer: 'yes', join: 'or' }]);
    expect(tasksPayload(draft)[0]).toMatchObject({ conditions: [{ question: 1, answer: 'yes' }, { question: 2, answer: 'no', join: 'and' }, { question: 3, answer: 'yes', join: 'or' }] });
    const questions = ['A?', 'B?', 'C?'];
    expect(validateDraft('Modelo', [{ title: 'Minutar', dueInDays: 2 }, ...draft], questions)).toBeNull();
    expect(validateDraft('Modelo', [{ title: 'Minutar', dueInDays: 2 }, { title: 'Escolta', dueInDays: 3, entry: 'conditional',
      conditions: [{ question: 0, answer: 'yes' }, { question: 7, answer: 'no', join: 'and' }] }], questions)).toMatch(/tarefa condicional 2/);
  });
});
