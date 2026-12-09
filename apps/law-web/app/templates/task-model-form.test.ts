import { describe, expect, it } from 'vitest';
import { describeRule, emptyDraft, emptyRule, inputFromDraft, validateModelDraft } from './task-model-form';

const valid = () => ({ ...emptyDraft(), name: 'Minutar o documento', points: '3', minimumPriority: 'medium' as const, maximumDays: '10' });

describe('validateModelDraft', () => {
  it('accepts a complete model', () => expect(validateModelDraft(valid())).toBeNull());
  it('requires name, points from 1 to 5 and a positive maximum deadline', () => {
    expect(validateModelDraft({ ...valid(), name: ' ' })).toMatch(/nome/);
    expect(validateModelDraft({ ...valid(), points: '6' })).toMatch(/pontuação/);
    expect(validateModelDraft({ ...valid(), maximumDays: '0' })).toMatch(/prazo/);
  });
  it('requires a server when the rule targets a specific person', () => {
    const draft = { ...valid(), rules: [{ ...emptyRule(), criterion: 'user' as const }] };
    expect(validateModelDraft(draft)).toMatch(/regra 1/);
  });
});

describe('stages in the draft', () => {
  const stage = (name: string, maximumDays = '2') => ({ name, maximumDays, notify: 'both' as const });
  it('requires a name and a maximum time from 1 to 3650 days, with no repeated names', () => {
    expect(validateModelDraft({ ...valid(), stages: [stage(' ')] })).toMatch(/etapa 1/);
    expect(validateModelDraft({ ...valid(), stages: [stage('Em minuta', '0')] })).toMatch(/prazo da etapa 1/);
    expect(validateModelDraft({ ...valid(), stages: [stage('Em minuta', '')] })).toMatch(/prazo da etapa 1/);
    expect(validateModelDraft({ ...valid(), stages: [stage('Em minuta', '91')] })).toMatch(/de 1 a 90 dias/);
    expect(validateModelDraft({ ...valid(), stages: [stage('Em minuta'), stage('em minuta')] })).toMatch(/duas etapas/);
    expect(validateModelDraft({ ...valid(), stages: [stage('Em minuta'), stage('Em revisão')] })).toBeNull();
  });
  it('requires the maximum execution time to cover the sum of the stage deadlines', () => {
    expect(validateModelDraft({ ...valid(), maximumDays: '10', stages: [stage('Expedir', '8'), stage('Assinar', '2')] })).toBeNull();
    expect(validateModelDraft({ ...valid(), maximumDays: '9', stages: [stage('Expedir', '8'), stage('Assinar', '2')] }))
      .toMatch(/não pode ser menor que a soma dos prazos das etapas \(10 dias\)/);
    expect(validateModelDraft({ ...valid(), maximumDays: '1', stages: [] })).toBeNull();
  });
  it('sends the stages in order', () => {
    expect(inputFromDraft({ ...valid(), stages: [stage('Em minuta', '3'), stage('Em revisão')] }).stages).toEqual([
      { name: 'Em minuta', maximumDays: 3, notify: 'both' }, { name: 'Em revisão', maximumDays: 2, notify: 'both' },
    ]);
  });
});

describe('inputFromDraft', () => {
  it('turns the draft into the API body, keeping the rule order and only filled conditions', () => {
    const draft = {
      ...valid(),
      rules: [
        { ...emptyRule(), criterion: 'role' as const, role: 'lead' as const, actClasses: 'Citação, Intimação', priorities: ['high' as const], maxOpenTasks: '' },
        { ...emptyRule(), criterion: 'user' as const, assigneeSubject: 'server-synthetic', maxOpenTasks: '10' },
      ],
    };
    expect(inputFromDraft(draft)).toEqual({
      name: 'Minutar o documento', points: 3, minimumPriority: 'medium', maximumDays: 10, overdueDaysPerLevel: 5, stages: [],
      rules: [
        { criterion: 'role', role: 'lead', conditions: { actClasses: ['Citação', 'Intimação'], priorities: ['high'] } },
        { criterion: 'user', assigneeSubject: 'server-synthetic', conditions: { maxOpenTasks: 10 } },
      ],
    });
  });
});

describe('describeRule', () => {
  it('describes conditions and assignee in a short sentence', () => {
    const rule = { ...emptyRule(), criterion: 'least_loaded' as const, role: 'server' as const, maxOpenTasks: '10' };
    expect(describeRule(rule, (s) => s)).toEqual({ when: 'Carga aberta até 10', who: 'Menor carga aberta entre servidores' });
  });
});
