import { describe, expect, it } from 'vitest';
import { compareVersions, draftFromVersion, entryText, movedTask, stepsOf, summarizeChanges, tasksPayload, validateDraft, withoutOption, withoutQuestion } from './template-versions';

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
    { title: 'Escolta', dueInDays: 3, entry: 'conditional' as const, conditions: [{ question: 0, option: 1 }] },
    { title: 'Certidão', dueInDays: 2, entry: 'optional' as const },
  ];
  it('accepts a model with a question for the conditional task', () => {
    expect(validateDraft('Modelo', tasks, ['O réu está preso?'])).toBeNull();
  });
  it('refuses a conditional task without a question, blank or repeated questions, and a model with no task that always enters', () => {
    expect(validateDraft('Modelo', tasks, [])).toMatch(/tarefa 2 depende/);
    expect(validateDraft('Modelo', tasks, [' '])).toMatch(/pergunta 1/);
    expect(validateDraft('Modelo', tasks, ['Preso?', 'preso?'])).toMatch(/duas perguntas/);
    expect(validateDraft('Modelo', [{ title: 'Certidão', dueInDays: 2, entry: 'optional' }], [])).toMatch(/entrar sempre/);
  });
  it('counts questions from 1 in the API and from 0 in the draft', () => {
    const draft = draftFromVersion([{ title: 'Escolta', dueInDays: 3, entry: 'conditional', question: 1 }]);
    expect(draft[0]).toMatchObject({ entry: 'conditional', conditions: [{ question: 0, option: 1 }] });
    expect(tasksPayload(tasks)).toEqual([
      { title: 'Minutar', dueInDays: 2 },
      { title: 'Escolta', dueInDays: 3, entry: 'conditional', conditions: [{ question: 1, option: 1 }] },
      { title: 'Certidão', dueInDays: 2, entry: 'optional' },
    ]);
  });
  it('keeps answers and the "e"/"ou" joins of several conditions, from 1 in the API and from 0 in the draft', () => {
    const draft = draftFromVersion([{ title: 'Escolta', dueInDays: 3, entry: 'conditional', conditions: [
      { question: 1, option: 1 }, { question: 2, option: 2, join: 'and' }, { question: 3, option: 1, join: 'or' }] }]);
    expect(draft[0]!.conditions).toEqual([{ question: 0, option: 1 }, { question: 1, option: 2, join: 'and' }, { question: 2, option: 1, join: 'or' }]);
    expect(tasksPayload(draft)[0]).toMatchObject({ conditions: [{ question: 1, option: 1 }, { question: 2, option: 2, join: 'and' }, { question: 3, option: 1, join: 'or' }] });
    const questions = ['A?', 'B?', 'C?'];
    expect(validateDraft('Modelo', [{ title: 'Minutar', dueInDays: 2 }, ...draft], questions)).toBeNull();
    expect(validateDraft('Modelo', [{ title: 'Minutar', dueInDays: 2 }, { title: 'Escolta', dueInDays: 3, entry: 'conditional',
      conditions: [{ question: 0, option: 1 }, { question: 7, option: 2, join: 'and' }] }], questions)).toMatch(/tarefa 2 depende/);
  });
});

describe('sequence and free options', () => {
  const how = { text: 'Como enviar?', options: ['Pelo sistema', 'Por e-mail'] };
  const conditional = (question: number, option: number) => ({ title: 'T', dueInDays: 1, entry: 'conditional' as const, conditions: [{ question, option }, { question: 2, option: 1, join: 'or' as const }] });
  it('groups the tasks that start together, and never lets the first one start with another', () => {
    const tasks = [{ title: 'A', dueInDays: 1 }, { title: 'B', dueInDays: 1 }, { title: 'C', dueInDays: 1, startsWithPrevious: true }];
    expect(stepsOf(tasks).map((group) => group.tasks.map(({ task }) => task.title))).toEqual([['A'], ['B', 'C']]);
    expect(movedTask(tasks, 2, -1).map((task) => [task.title, Boolean(task.startsWithPrevious)])).toEqual([['A', false], ['C', false], ['B', true]]);
    expect(tasksPayload([{ ...tasks[2]! }, tasks[0]!])[0]).not.toHaveProperty('startsWithPrevious');
  });
  it('requires at least two written and different options', () => {
    const task = [{ title: 'A', dueInDays: 1 }];
    expect(validateDraft('M', task, [how])).toBeNull();
    expect(validateDraft('M', task, [{ ...how, options: ['Só uma'] }])).toMatch(/duas opções/);
    expect(validateDraft('M', task, [{ ...how, options: ['Uma', ' '] }])).toMatch(/todas as opções/);
    expect(validateDraft('M', task, [{ ...how, options: ['Uma', 'uma'] }])).toMatch(/iguais/);
  });
  it('drops the conditions of a removed question or option and shifts the others', () => {
    expect(withoutQuestion([conditional(0, 1)], 0)[0]!.conditions).toEqual([{ question: 1, option: 1 }]);
    expect(withoutOption([conditional(0, 2)], 0, 1)[0]!.conditions).toEqual([{ question: 0, option: 1 }, { question: 2, option: 1, join: 'or' }]);
    expect(withoutOption([conditional(0, 1)], 0, 1)[0]!.conditions).toEqual([{ question: 2, option: 1 }]);
  });
  it('says when a task enters with the words of the question', () => {
    expect(entryText({ entry: 'conditional', conditions: [{ question: 1, option: 2 }] }, [how])).toBe('Se “Como enviar?” for “Por e-mail”');
    expect(entryText({ entry: 'conditional', conditions: [{ question: 1, option: 1 }, { question: 1, option: 2, join: 'or' }] }, [how])).toBe('Se “Como enviar?” for “Pelo sistema” ou “Por e-mail”');
  });
});
