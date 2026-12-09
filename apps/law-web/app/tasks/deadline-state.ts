import type { StreamIconName } from '../stream-icon';

/** Estado visual de um prazo: no prazo, próximo, vencido, vencido há mais de 3 dias, concluído, sem prazo ou cancelado. */
export type DeadlineState = 'ok' | 'near' | 'overdue' | 'severe' | 'closed' | 'none' | 'cancelled';

/** Vencido há mais de 3 dias corridos passa a ser "severe" (caveira). */
export const SEVERE_OVERDUE_DAYS = 3;

export const DEADLINE_STATES: readonly DeadlineState[] = ['ok', 'near', 'overdue', 'severe', 'closed', 'none', 'cancelled'];

export const DEADLINE_ICON: Record<DeadlineState, StreamIconName> = {
  ok: 'Calendar-Clock--Streamline-Ultimate.png',
  near: 'Calendar-Warning--Streamline-Ultimate.png',
  overdue: 'Calendar-Disable-1--Streamline-Ultimate.png',
  severe: 'Calendar-Skull--Streamline-Ultimate.png',
  closed: 'Calendar-Check-1--Streamline-Ultimate.png',
  none: 'Calendar-Question--Streamline-Ultimate.png',
  cancelled: 'Calendar-Remove--Streamline-Ultimate.png',
};

export const DEADLINE_LABEL: Record<DeadlineState, string> = {
  ok: 'No prazo',
  near: 'Prazo próximo',
  overdue: 'Vencido',
  severe: `Vencido há mais de ${SEVERE_OVERDUE_DAYS} dias`,
  closed: 'Concluído',
  none: 'Sem prazo definido',
  cancelled: 'Prazo suspenso / tarefa cancelada',
};

/** Estado do prazo de uma linha. Encerrada em etapa de cancelamento vira "cancelled"; sem data vira "none". */
export function deadlineState(
  row: { dueStatus: string; daysUntilDue: number | null; stageCategory?: string },
  nearDays = 3,
): DeadlineState {
  if (row.dueStatus === 'closed') return row.stageCategory === 'cancelled' ? 'cancelled' : 'closed';
  if (row.daysUntilDue === null) return 'none';
  if (row.dueStatus === 'overdue') return row.daysUntilDue < -SEVERE_OVERDUE_DAYS ? 'severe' : 'overdue';
  if (row.dueStatus === 'today' || row.daysUntilDue === 0) return 'near';
  return row.daysUntilDue <= nearDays ? 'near' : 'ok';
}
