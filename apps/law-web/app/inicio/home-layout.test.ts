import { defaultLawHomeLayout, isLawHomeLayout } from '@fokus/contracts';
import { describe, expect, it } from 'vitest';
import { addCard, applyGridItems, availableToAdd, filterQuery, isFilterable, summaryFilterQuery, removeCard, renameCard, setCardFilter, shownCards } from './home-layout';

describe('disposição do Painel geral', () => {
  it('só mostra os cartões dos módulos que o perfil lê', () => {
    const layout = defaultLawHomeLayout();
    expect(shownCards(layout, ['person.read']).map((card) => card.id)).toEqual(['pes.total']);
    expect(shownCards(layout, []).length).toBe(0);
    expect(shownCards(layout, ['work.read', 'process.read', 'person.read']).length).toBe(layout.cards.length);
  });

  it('os cartões de Sistema seguem a permissão que protege cada número', () => {
    const layout = { version: 1 as const, cards: ['sis.members', 'sis.accessChanges'].map((id, index) => ({ id: id as 'sis.members', x: index * 3, y: 0, w: 3, h: 2 })) };
    expect(shownCards(layout, ['profiles.read']).map((card) => card.id)).toEqual(['sis.members']);
    expect(shownCards(layout, ['audit.read']).map((card) => card.id)).toEqual(['sis.accessChanges']);
    expect(shownCards(layout, ['work.read']).length).toBe(0);
    expect(availableToAdd({ version: 1, cards: [] }, ['profiles.read', 'audit.read']).filter((id) => id.startsWith('sis.')).length).toBe(5);
    expect(isLawHomeLayout(layout)).toBe(true);
  });

  it('remove e adiciona cartões sem repetir nenhum, sempre numa disposição aceita pela API', () => {
    let layout = removeCard(defaultLawHomeLayout(), 'exp.mine');
    expect(layout.cards.some((card) => card.id === 'exp.mine')).toBe(false);
    layout = addCard(layout, 'pes.legal');
    layout = addCard(layout, 'pes.legal');
    expect(layout.cards.filter((card) => card.id === 'pes.legal')).toHaveLength(1);
    expect(isLawHomeLayout(layout)).toBe(true);
    // O cartão novo entra abaixo de todos os outros.
    const added = layout.cards.find((card) => card.id === 'pes.legal')!;
    expect(added.y).toBe(Math.max(...layout.cards.filter((card) => card.id !== 'pes.legal').map((card) => card.y + card.h)));
  });

  it('oferece só o que falta e o perfil pode ver', () => {
    const layout = defaultLawHomeLayout();
    const offered = availableToAdd(layout, ['person.read']);
    expect(offered).toEqual(['pes.natural', 'pes.legal', 'pes.recent']);
    expect(availableToAdd(removeCard(layout, 'pes.total'), ['person.read'])).toContain('pes.total');
  });

  it('guarda as posições da grade e deixa em paz os cartões que a grade não mostra', () => {
    const layout = defaultLawHomeLayout();
    const next = applyGridItems(layout, [{ i: 'pes.total', x: 0, y: 0, w: 6, h: 3 }]);
    expect(next.cards.find((card) => card.id === 'pes.total')).toMatchObject({ x: 0, y: 0, w: 6, h: 3 });
    expect(next.cards.find((card) => card.id === 'exp.mine')).toEqual(layout.cards.find((card) => card.id === 'exp.mine'));
    expect(isLawHomeLayout(next)).toBe(true);
  });

  it('renomeia um cartão e volta ao título do catálogo quando o campo fica vazio ou igual', () => {
    const named = renameCard(defaultLawHomeLayout(), 'exp.overdue', '  Atrasadas da seção  ');
    expect(named.cards.find((card) => card.id === 'exp.overdue')?.title).toBe('Atrasadas da seção');
    expect(isLawHomeLayout(named)).toBe(true);
    expect(renameCard(named, 'exp.overdue', '').cards.find((card) => card.id === 'exp.overdue')).not.toHaveProperty('title');
    expect(renameCard(named, 'exp.overdue', 'Vencidas').cards.find((card) => card.id === 'exp.overdue')).not.toHaveProperty('title');
    expect(renameCard(defaultLawHomeLayout(), 'exp.mine', 'x'.repeat(100)).cards.find((card) => card.id === 'exp.mine')?.title).toHaveLength(60);
  });

  it('guarda o filtro só nos cartões de número de Expedições e o remove quando fica vazio', () => {
    const filtered = setCardFilter(defaultLawHomeLayout(), 'exp.overdue', { type: 'ofício', priority: 'high', stage: '' });
    expect(filtered.cards.find((card) => card.id === 'exp.overdue')?.filter).toEqual({ type: 'ofício', priority: 'high' });
    expect(isLawHomeLayout(filtered)).toBe(true);
    expect(setCardFilter(filtered, 'exp.overdue', { type: undefined, priority: undefined }).cards.find((card) => card.id === 'exp.overdue')).not.toHaveProperty('filter');
    expect(setCardFilter(filtered, 'exp.overdue', null).cards.find((card) => card.id === 'exp.overdue')).not.toHaveProperty('filter');
    expect(isFilterable('exp.deadlines')).toBe(false);
    expect(setCardFilter(defaultLawHomeLayout(), 'proc.total', { type: 'x' })).toEqual(defaultLawHomeLayout());
  });

  it('monta a consulta do número filtrado a partir do critério do cartão e do filtro', () => {
    expect(filterQuery('exp.mine', { priority: 'urgent' })).toBe('mine=true&open=true&priority=urgent&pageSize=1');
    expect(filterQuery('exp.overdue', { type: 'ofício', stage: 'analise' })).toBe('due=overdue&type=of%C3%ADcio&stage=analise&pageSize=1');
    expect(filterQuery('exp.dueToday', { type: 'a' })).toContain('due=today');
    expect(filterQuery('exp.pendingConfirmation', { type: 'a' })).toContain('pending=true');
  });

  it('guarda em cada cartão só os critérios do seu módulo e monta a consulta do resumo', () => {
    const proc = setCardFilter(defaultLawHomeLayout(), 'proc.total', { situation: 'Em andamento', class: 'Ação penal', priority: 'high' });
    expect(proc.cards.find((card) => card.id === 'proc.total')?.filter).toEqual({ situation: 'Em andamento', class: 'Ação penal' });
    expect(isLawHomeLayout(proc)).toBe(true);
    const pessoas = setCardFilter(defaultLawHomeLayout(), 'pes.total', { document: 'cpf', class: 'x' });
    expect(pessoas.cards.find((card) => card.id === 'pes.total')?.filter).toEqual({ document: 'cpf' });
    expect(isLawHomeLayout(pessoas)).toBe(true);
    expect(isFilterable('proc.situations')).toBe(false);
    expect(isFilterable('pes.recent')).toBe(true);
    expect(summaryFilterQuery('proc.withNews', { situation: 'Em andamento', class: 'Ação penal' })).toBe('situation=Em+andamento&class=A%C3%A7%C3%A3o+penal');
    expect(summaryFilterQuery('pes.legal', { document: 'cnpj' })).toBe('document=cnpj');
    expect(summaryFilterQuery('proc.noSituation', { situation: 'x', class: 'Ação penal' })).toBe('class=A%C3%A7%C3%A3o+penal');
  });
});
