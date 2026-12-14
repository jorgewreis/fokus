'use client';

import { useQuery } from '@tanstack/react-query';
import { lawQuery } from '../../lib/law-query';

/** Mirrors LawCentralHistory from the API: one entry per Salvador day, oldest first; gaps are null. */
export type CentralHistoryDay = {
  day: string;
  unit: { overdue: number; dueToday: number; pendingConfirmation: number } | null;
  person: { open: number; overdue: number; dueToday: number; pendingConfirmation: number } | null;
};

export type CentralHistoryState = { days: CentralHistoryDay[] | null; failed: boolean };

/** Last `days` days of the Central snapshots for the space. The Relatórios trend reads the same path and shares the answer. */
export function useCentralHistory(base: string, days = 70): CentralHistoryState {
  const history = useQuery(lawQuery<{ days: CentralHistoryDay[] }>(`${base}/central/history?days=${days}`));
  return { days: history.data?.days ?? null, failed: history.isError && !history.data };
}
