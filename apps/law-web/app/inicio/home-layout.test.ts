import { defaultLawHomeLayout, isLawHomeLayout } from '@fokus/contracts';
import { describe, expect, it } from 'vitest';
import { addCard, applyGridItems, availableToAdd, removeCard, renameCard, shownCards } from './home-layout';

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
});
