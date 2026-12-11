import { defaultLawHomeLayout, LAW_HOME_CARD_IDS, LAW_HOME_TITLE_MAX, type LawHomeCardId, type LawHomeLayout, type LawHomePlacement } from '@fokus/contracts';
import { HOME_CARDS } from './home-catalog';

export const HOME_ROW_HEIGHT = 72;
const MIN_SIZE = 2;
const MAX_HEIGHT = 40;

export type HomeGridItem = { i: LawHomeCardId; x: number; y: number; w: number; h: number; minW: number; minH: number; maxH: number };

/** O cartão pode aparecer neste perfil? */
export function cardAllowed(id: LawHomeCardId, permissions: readonly string[]): boolean {
  return permissions.includes(HOME_CARDS[id].permission);
}

/** Os cartões da disposição que o perfil pode ver, na ordem de leitura. */
export function shownCards(layout: LawHomeLayout, permissions: readonly string[]): LawHomePlacement[] {
  return layout.cards.filter((card) => cardAllowed(card.id, permissions));
}

export function gridItems(cards: readonly LawHomePlacement[]): HomeGridItem[] {
  return cards.map(({ id, x, y, w, h }) => ({ i: id, x, y, w, h, minW: MIN_SIZE, minH: MIN_SIZE, maxH: MAX_HEIGHT }));
}

/** Uma coluna para telas estreitas: os cartões empilhados na ordem de leitura. */
export function stackedItems(cards: readonly LawHomePlacement[]): HomeGridItem[] {
  let y = 0;
  return [...cards].sort((a, b) => a.y - b.y || a.x - b.x).map((card) => {
    const item = { i: card.id, x: 0, y, w: 1, h: card.h, minW: 1, minH: MIN_SIZE, maxH: MAX_HEIGHT };
    y += card.h;
    return item;
  });
}

/** Guarda as posições que a grade informa; cartões que o perfil não vê (e por isso não estão na grade) ficam como estavam. */
export function applyGridItems(layout: LawHomeLayout, items: readonly { i: string; x: number; y: number; w: number; h: number }[]): LawHomeLayout {
  const placed = new Map(items.map((item) => [item.i, item]));
  return {
    ...layout,
    cards: layout.cards.map((card) => {
      const item = placed.get(card.id);
      return item ? { ...card, x: item.x, y: item.y, w: item.w, h: item.h } : card;
    }),
  };
}

/** Largura e altura iniciais de um cartão adicionado: indicadores pequenos, listas e gráficos maiores. */
function sizeFor(id: LawHomeCardId): { w: number; h: number } {
  if (HOME_CARDS[id].kpi) return { w: 3, h: 2 };
  return id === 'exp.deadlines' ? { w: 8, h: 6 } : { w: 4, h: 4 };
}

/** Adiciona um cartão no fim da disposição (abaixo de todos os outros). */
export function addCard(layout: LawHomeLayout, id: LawHomeCardId): LawHomeLayout {
  if (layout.cards.some((card) => card.id === id)) return layout;
  const bottom = layout.cards.reduce((max, card) => Math.max(max, card.y + card.h), 0);
  return { ...layout, cards: [...layout.cards, { id, x: 0, y: bottom, ...sizeFor(id) }] };
}

export function removeCard(layout: LawHomeLayout, id: LawHomeCardId): LawHomeLayout {
  return { ...layout, cards: layout.cards.filter((card) => card.id !== id) };
}

/** Os cartões que o perfil pode ver mas que não estão no painel: o que "Adicionar cartão" oferece. */
export function availableToAdd(layout: LawHomeLayout, permissions: readonly string[]): LawHomeCardId[] {
  const used = new Set(layout.cards.map((card) => card.id));
  return LAW_HOME_CARD_IDS.filter((id) => !used.has(id) && cardAllowed(id, permissions));
}

/** Dá um título ao cartão; vazio ou igual ao do catálogo volta ao título do catálogo. */
export function renameCard(layout: LawHomeLayout, id: LawHomeCardId, title: string): LawHomeLayout {
  const clean = title.trim().slice(0, LAW_HOME_TITLE_MAX);
  const custom = clean && clean !== HOME_CARDS[id].title ? clean : undefined;
  return { ...layout, cards: layout.cards.map((card) => {
    if (card.id !== id) return card;
    const { title: _old, ...rest } = card;
    return custom ? { ...rest, title: custom } : rest;
  }) };
}

export function resetLayout(): LawHomeLayout {
  return defaultLawHomeLayout();
}
