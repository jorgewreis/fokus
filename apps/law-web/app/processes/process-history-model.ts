import type { LawProcessHistoryEvent } from '@fokus/contracts';

/** Contagem da aba Histórico (REI-858). */
export function historyCountText(count: number): string {
  return count === 1 ? '1 evento' : `${count} eventos`;
}

const NOTHING = '—';

/** Antes → depois; o campo que estava vazio mostra só o valor novo. */
export function historyChangeLine(change: LawProcessHistoryEvent['changes'][number]): string {
  if (change.before === NOTHING) return `${change.label}: ${change.after}`;
  return `${change.label}: ${change.before} → ${change.after === NOTHING ? 'sem valor' : change.after}`;
}
