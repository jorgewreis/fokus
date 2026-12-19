import { describe, expect, it } from 'vitest';
import {
  describeRule, draftFromVersion, draftStages, emptyDraft, emptyRule, inputFromDraft, removeStage, stageTargets, toggleStageTarget, validateModelDraft, type StageDraft,
} from './task-model-form';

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
  let seq = 0;
  const stage = (name: string, maximumDays = '2'): StageDraft => ({ key: `k${++seq}`, name, maximumDays, notify: 'both' as const, nature: 'common', to: null });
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
      { name: 'Em minuta', maximumDays: 3, notify: 'both', nature: 'common' },
      { name: 'Em revisão', maximumDays: 2, notify: 'both', nature: 'common' },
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

describe('flow of the stages', () => {
  const stage = (key: string, name: string): StageDraft => ({ key, name, maximumDays: '2', notify: 'assignee', nature: 'common', to: null });
  const list = () => [stage('a', 'Em minuta'), stage('b', 'Em revisão'), stage('c', 'Aguardando assinatura')];
  it('defaults to going back one stage and forward one, the last forward to Concluída', () => {
    expect(stageTargets(list(), 0)).toEqual(['b']);
    expect(stageTargets(list(), 1)).toEqual(['a', 'c']);
    expect(stageTargets(list(), 2)).toEqual(['b', 'done']);
  });
  it('turns the flow explicit when a destination is toggled and sends positions, with 0 for Concluída', () => {
    const stages = toggleStageTarget(toggleStageTarget(list(), 2, 'a'), 2, 'b');
    expect(stages[2].to).toEqual(['done', 'a']);
    expect(inputFromDraft({ ...valid(), stages }).stages?.[2].transitions).toEqual([0, 1]);
    expect(inputFromDraft({ ...valid(), stages }).stages?.[0].transitions).toBeUndefined();
  });
  it('refuses a stage left without any destination', () => {
    const stages = toggleStageTarget(list(), 0, 'b');
    expect(validateModelDraft({ ...valid(), stages })).toMatch(/ao menos uma etapa de destino/);
  });
  it('drops destinations that pointed to a removed stage', () => {
    const stages = removeStage(toggleStageTarget(list(), 2, 'a'), 1);
    expect(stages.map((entry) => entry.key)).toEqual(['a', 'c']);
    expect(stages[1].to).toEqual(['done', 'a']);
  });
  it('reads stored transitions back, keeping the linear flow as null', () => {
    const drafts = draftStages([
      { position: 1, name: 'A', maximumDays: 1, notify: 'assignee', nature: 'common', transitions: [2] },
      { position: 2, name: 'B', maximumDays: 1, notify: 'assignee', nature: 'signature', transitions: [1, 0] },
    ]);
    expect(drafts.map((entry) => entry.to)).toEqual([null, null]);
    const custom = draftStages([
      { position: 1, name: 'A', maximumDays: 1, notify: 'assignee', nature: 'common', transitions: [0, 2] },
      { position: 2, name: 'B', maximumDays: 1, notify: 'assignee', nature: 'common', transitions: [1] },
    ]);
    expect(custom[0].to).toEqual(['done', custom[1].key]);
  });
});

describe('regra de contagem do prazo no modelo (REI-841)', () => {
  it('vai ao corpo só quando escolhida e volta do modelo gravado', () => {
    expect(inputFromDraft({ ...emptyDraft(), name: 'Contestar', deadlineRule: 'CPC_219' })).toMatchObject({ deadlineRule: 'CPC_219' });
    expect(inputFromDraft({ ...emptyDraft(), name: 'Contestar' })).not.toHaveProperty('deadlineRule');
    const version = { number: 1, publishedAt: '2026-12-16T00:00:00.000Z', points: 1, minimumPriority: 'low' as const, maximumDays: 15,
      deadlineRule: 'CPC_219' as const, overdueDaysPerLevel: 5, rules: [], stages: [] };
    expect(draftFromVersion('Contestar', version).deadlineRule).toBe('CPC_219');
    expect(draftFromVersion('Contestar', { ...version, deadlineRule: 'CPP_798' }).deadlineRule).toBeUndefined();
  });
});
