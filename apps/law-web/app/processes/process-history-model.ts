import type { LawProcessHistoryEvent } from '@fokus/contracts';

/** Contagem da aba Histórico (REI-858). */
export function historyCountText(count: number): string {
  return count === 1 ? '1 evento' : `${count} eventos`;
}

/** Antes → depois só quando há mudança registrada. */
export function historyChangeLine(change: LawProcessHistoryEvent['changes'][number]): string {
  return `${change.label}: ${change.before} → ${change.after}`;
}
