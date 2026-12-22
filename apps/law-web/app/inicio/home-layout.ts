import { defaultLawHomeLayout, LAW_HOME_CARD_IDS, LAW_HOME_FILTER_KEYS, LAW_HOME_TITLE_MAX, type LawHomeCardFilter, type LawHomeCardId, type LawHomeLayout, type LawHomePlacement } from '@fokus/contracts';
import { HOME_CARDS } from './home-catalog';

export const HOME_ROW_HEIGHT = 42;
export const HOME_GAP = 20;
/** Largura da grade a partir da qual ela tem 12 colunas e pode ser reorganizada; abaixo, duas colunas e depois uma. */
export const HOME_WIDE_BREAKPOINT = 900;
export const HOME_PAIR_BREAKPOINT = 520;
const MIN_WIDTH = 2;
const MAX_HEIGHT = 60;
/** Os indicadores do modelo têm 104 px (2 linhas), e os blocos, 290 px (5); os demais cartões não cabem em menos de 3. */
const minHeight = (id: LawHomeCardId): number => (HOME_CARDS[id].indicator ? 2 : HOME_CARDS[id].block ? 5 : 3);
const minWidth = (id: LawHomeCardId): number => (HOME_CARDS[id].block ? 4 : MIN_WIDTH);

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
  return cards.map(({ id, x, y, w, h }) => ({ i: id, x, y, w, h, minW: Math.min(w, minWidth(id)), minH: Math.min(h, minHeight(id)), maxH: MAX_HEIGHT }));
}

/** Uma coluna para telas estreitas: os cartões empilhados na ordem de leitura. */
export function stackedItems(cards: readonly LawHomePlacement[]): HomeGridItem[] {
  let y = 0;
  return [...cards].sort((a, b) => a.y - b.y || a.x - b.x).map((card) => {
    const item = { i: card.id, x: 0, y, w: 1, h: card.h, minW: 1, minH: Math.min(card.h, minHeight(card.id)), maxH: MAX_HEIGHT };
    y += card.h;
    return item;
  });
}

/** Duas colunas para telas médias: os cartões de número em pares, os demais na largura toda, na ordem de leitura. */
export function pairedItems(cards: readonly LawHomePlacement[]): HomeGridItem[] {
  let y = 0;
  let open: HomeGridItem | null = null;
  return [...cards].sort((a, b) => a.y - b.y || a.x - b.x).map((card) => {
    const half = Boolean(HOME_CARDS[card.id].kpi);
    const base = { i: card.id, h: card.h, minW: 1, minH: Math.min(card.h, minHeight(card.id)), maxH: MAX_HEIGHT };
    if (half && open && open.h === card.h) {
      const item = { ...base, x: 1, y: open.y, w: 1 };
      open = null;
      return item;
    }
    const item = { ...base, x: 0, y, w: half ? 1 : 2 };
    open = half ? item : null;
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
  if (HOME_CARDS[id].kpi) return { w: 3, h: minHeight(id) };
  if (HOME_CARDS[id].block) return { w: HOME_CARDS[id].block === 'movements' || HOME_CARDS[id].block === 'deadlines' ? 8 : 4, h: 5 };
  return id === 'exp.deadlines' ? { w: 8, h: 8 } : { w: 4, h: 6 };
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

/** Só os cartões de número de Expedições, Processos e Pessoas aceitam filtro, cada um com os seus critérios. */
export function isFilterable(id: LawHomeCardId): boolean {
  return id in LAW_HOME_FILTER_KEYS;
}

/** Guarda (ou, vazio, remove) o filtro do cartão; critérios em branco são descartados. */
export function setCardFilter(layout: LawHomeLayout, id: LawHomeCardId, filter: LawHomeCardFilter | null): LawHomeLayout {
  if (!isFilterable(id)) return layout;
  const clean: LawHomeCardFilter = {};
  const allowed = LAW_HOME_FILTER_KEYS[id] ?? [];
  for (const key of allowed) {
    const value = filter?.[key];
    if (value) (clean as Record<string, string>)[key] = value;
  }
  const empty = Object.keys(clean).length === 0;
  return { ...layout, cards: layout.cards.map((card) => {
    if (card.id !== id) return card;
    const { filter: _old, ...rest } = card;
    return empty ? rest : { ...rest, filter: clean };
  }) };
}

const BASE_QUERY: Partial<Record<LawHomeCardId, string>> = {
  'exp.mine': 'mine=true&open=true',
  'exp.overdue': 'due=overdue',
  'exp.dueToday': 'due=today',
  'exp.pendingConfirmation': 'pending=true',
};

/** A consulta de tarefas que dá o número do cartão com filtro: o critério do cartão mais os que o usuário escolheu. */
export function filterQuery(id: LawHomeCardId, filter: LawHomeCardFilter): string {
  const params = new URLSearchParams(BASE_QUERY[id] ?? '');
  if (filter.type) params.set('type', filter.type);
  if (filter.priority) params.set('priority', filter.priority);
  if (filter.stage) params.set('stage', filter.stage);
  params.set('pageSize', '1');
  return params.toString();
}

/** A consulta do resumo de Processos ou de Pessoas que dá o número do cartão com filtro. */
export function summaryFilterQuery(id: LawHomeCardId, filter: LawHomeCardFilter): string {
  const params = new URLSearchParams();
  for (const key of LAW_HOME_FILTER_KEYS[id] ?? []) {
    const value = filter[key];
    if (value) params.set(key, value);
  }
  return params.toString();
}

export function resetLayout(): LawHomeLayout {
  return defaultLawHomeLayout();
}
