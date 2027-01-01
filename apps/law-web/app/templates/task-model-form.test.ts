import { describe, expect, it } from 'vitest';
import { describeRule, draftFromVersion, emptyDraft, inputFromDraft, performerOf, termOwnerOf, validateModelDraft } from './task-model-form';

const valid = () => ({ ...emptyDraft(), name: 'Minutar o documento', points: '3', minimumPriority: 'medium' as const, performer: { kind: 'sector' as const, id: 's-cartorio' } });
const version = { number: 1, publishedAt: '2026-12-16T00:00:00.000Z', points: 1, minimumPriority: 'low' as const, maximumDays: 15,
  deadlineRule: 'CPC_219' as const, overdueDaysPerLevel: 5, rules: [], stages: [] };

describe('validateModelDraft', () => {
  it('accepts a complete model', () => expect(validateModelDraft(valid())).toBeNull());
  it('requires name, points from 1 to 5 and a positive maximum deadline', () => {
    expect(validateModelDraft({ ...valid(), name: ' ' })).toMatch(/nome/);
    expect(validateModelDraft({ ...valid(), points: '6' })).toMatch(/pontuação/);
    expect(validateModelDraft({ ...valid(), maximumDays: '0' })).toMatch(/prazo/);
    expect(validateModelDraft({ ...valid(), overdueDaysPerLevel: '91' })).toMatch(/de 1 a 90/);
  });
  it('requires the sector or the person who does the task', () => {
    expect(validateModelDraft({ ...valid(), performer: { kind: 'sector', id: '' } })).toMatch(/setor/);
    expect(validateModelDraft({ ...valid(), performer: { kind: 'person', id: '' } })).toMatch(/pessoa/);
  });
});

describe('quem faz a tarefa', () => {
  it('manda o setor sem regras, e a pessoa como a única regra', () => {
    expect(inputFromDraft(valid())).toEqual({ name: 'Minutar o documento', points: 3, minimumPriority: 'medium', deadlineRule: 'COMPETENCE', maximumDays: 10, overdueDaysPerLevel: 5, isSignature: false, sectorId: 's-cartorio', rules: [] });
    expect(inputFromDraft({ ...valid(), isSignature: true, performer: { kind: 'person', id: 'judge' } })).toMatchObject({ isSignature: true, rules: [{ criterion: 'user', assigneeSubject: 'judge' }] });
  });
  it('lê do modelo gravado, e reconhece o que ainda usa as regras antigas', () => {
    const person = { position: 1, criterion: 'user' as const, assigneeSubject: 'ana' };
    expect(performerOf({ sectorId: 's1', rules: [] })).toEqual({ kind: 'sector', id: 's1' });
    expect(performerOf({ rules: [{ ...person, conditions: {} }] })).toEqual({ kind: 'person', id: 'ana' });
    expect(performerOf({ rules: [{ ...person, conditions: { maxOpenTasks: 3 } }] })).toBeNull();
    expect(performerOf({ rules: [{ position: 1, criterion: 'least_loaded' }] })).toBeNull();
    expect(performerOf({ rules: [] })).toBeNull();
  });
  it('descreve a regra antiga em uma frase', () => {
    expect(describeRule({ criterion: 'least_loaded', role: 'server', conditions: { maxOpenTasks: 10 } }, (subject) => subject)).toBe('menor carga aberta entre servidores (até 10 tarefas abertas)');
    expect(describeRule({ criterion: 'user', assigneeSubject: 'ana' }, () => 'Ana')).toBe('Ana');
  });
});

describe('regra de contagem do prazo no modelo (REI-841)', () => {
  it('vai ao corpo só quando escolhida e volta do modelo gravado', () => {
    expect(inputFromDraft({ ...emptyDraft(), name: 'Contestar', deadlineRule: 'CPC_219' })).toMatchObject({ deadlineRule: 'CPC_219' });
    expect(inputFromDraft({ ...emptyDraft(), name: 'Contestar' })).toHaveProperty('deadlineRule', 'COMPETENCE');
    expect(inputFromDraft(draftFromVersion('Contestar', { ...version, deadlineRule: 'CPP_798' }))).not.toHaveProperty('deadlineRule');
    expect(draftFromVersion('Contestar', version).deadlineRule).toBe('CPC_219');
    expect(inputFromDraft(draftFromVersion('Contestar', { ...version, defenseTerm: true }))).toMatchObject({ defenseTerm: true });
    expect(inputFromDraft(draftFromVersion('Contestar', version))).not.toHaveProperty('defenseTerm');
    const owners = (...names: string[]) => names.map((name) => { const { defenseTerm, publicTerm } = termOwnerOf(name); return publicTerm ? 'public' : defenseTerm ? 'defense' : 'parties'; });
    expect(owners('Aguardar resposta à acusação', 'Aguardar contestação', 'Aguardar prazo de apelação')).toEqual(['defense', 'defense', 'defense']);
    expect(owners('Aguardar contestação do ente público', 'Aguardar prazo de recurso do ente público')).toEqual(['public', 'public']);
    // Os 30 dias do Ministério Público (CPC, art. 178) e os da Fazenda (art. 535) são prazos próprios, sem dobra.
    expect(owners('Expedir mandado de citação', 'Aguardar cumprimento pelo juízo deprecado', 'Intimar a defesa', 'Aguardar manifestação do Ministério Público', 'Aguardar impugnação à execução'))
      .toEqual(['parties', 'parties', 'parties', 'parties', 'parties']);
    expect(inputFromDraft(draftFromVersion('Contestar', { ...version, publicTerm: true }))).toMatchObject({ publicTerm: true });
    expect(draftFromVersion('Contestar', { ...version, deadlineRule: 'CPP_798' }).deadlineRule).toBeUndefined();
  });
});
