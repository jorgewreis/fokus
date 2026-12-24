import {
  defaultLawCentralLayout,
  type LawCentralLayout,
  type LawCentralPlacement,
  type LawCentralWidgetId,
} from '@fokus/contracts';

/** Names of the widgets, shown in the Display menu and on each card. */
export const CENTRAL_WIDGET_TITLES: Readonly<Record<LawCentralWidgetId, string>> = {
  mine: 'Minhas tarefas',
  overdue: 'Vencidas',
  dueToday: 'Vencem hoje',
  pendingConfirmation: 'Responsável a confirmar',
  deadlines: 'Prazos dos últimos 15 dias',
  pendencies: 'Pendências',
  expeditions: 'Expedições',
};

/** Linha de contexto de cada card, logo abaixo do título. */
export const CENTRAL_WIDGET_SUBTITLES: Readonly<Record<LawCentralWidgetId, string>> = {
  mine: 'Atribuídas a você',
  overdue: 'Prazo antes de hoje',
  dueToday: 'Prazo no dia de hoje',
  pendingConfirmation: 'Atribuições a aceitar',
  deadlines: 'Prazo de cada dia e como está agora',
  pendencies: 'O que precisa de atenção agora',
  expeditions: 'A expedição mais urgente',
};

/** Position of one widget in the grid, as react-grid-layout reads and writes it. */
export type CentralGridItem = { i: LawCentralWidgetId; x: number; y: number; w: number; h: number; minW?: number; minH?: number; maxH?: number };

export const CENTRAL_ROW_HEIGHT = 72;
const CENTRAL_MIN_SIZE = 2;
const CENTRAL_MAX_HEIGHT = 40;
export const CENTRAL_NARROW_BREAKPOINT = 720;

export function visibleWidgets(layout: LawCentralLayout): LawCentralPlacement[] {
  return layout.widgets.filter((widget) => widget.visible);
}

/** Shows or hides one widget. The last visible widget stays, so the page is never empty. */
export function toggleWidget(layout: LawCentralLayout, id: LawCentralWidgetId): LawCentralLayout {
  const target = layout.widgets.find((widget) => widget.id === id);
  if (!target) return layout;
  if (target.visible && visibleWidgets(layout).length === 1) return layout;
  return { ...layout, widgets: layout.widgets.map((widget) => (widget.id === id ? { ...widget, visible: !widget.visible } : widget)) };
}

/** Positions of the visible widgets, in the grid's own units. */
export function gridItems(layout: LawCentralLayout): CentralGridItem[] {
  // The same limits the contract accepts, so a drag or resize can never produce a layout that cannot be saved.
  return visibleWidgets(layout).map(({ id, x, y, w, h }) => ({ i: id, x, y, w, h, minW: CENTRAL_MIN_SIZE, minH: CENTRAL_MIN_SIZE, maxH: CENTRAL_MAX_HEIGHT }));
}

/** Stores the positions react-grid-layout reports. Hidden widgets keep the place they had. */
export function applyGridItems(layout: LawCentralLayout, items: readonly { i: string; x: number; y: number; w: number; h: number }[]): LawCentralLayout {
  const placed = new Map(items.map((item) => [item.i, item]));
  return {
    ...layout,
    widgets: layout.widgets.map((widget) => {
      const item = placed.get(widget.id);
      return item && widget.visible ? { ...widget, x: item.x, y: item.y, w: item.w, h: item.h } : widget;
    }),
  };
}

/** One column for narrow screens: the visible widgets stacked in their reading order. */
export function stackedItems(layout: LawCentralLayout): CentralGridItem[] {
  let y = 0;
  return [...visibleWidgets(layout)]
    .sort((a, b) => a.y - b.y || a.x - b.x)
    .map((widget) => {
      const item = { i: widget.id, x: 0, y, w: 1, h: widget.h };
      y += widget.h;
      return item;
    });
}

export function resetLayout(): LawCentralLayout {
  return defaultLawCentralLayout();
}
