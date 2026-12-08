'use client';

import { useEffect, useState } from 'react';
import { lawGet } from '../../lib/law-api';

/** Mirrors LawCentralHistory from the API: one entry per Salvador day, oldest first; gaps are null. */
export type CentralHistoryDay = {
  day: string;
  unit: { overdue: number; dueToday: number; pendingConfirmation: number } | null;
  person: { open: number; overdue: number; dueToday: number; pendingConfirmation: number } | null;
};

export type CentralHistoryState = { days: CentralHistoryDay[] | null; failed: boolean };

/** Last `days` days of the Central snapshots for the space, read once per mount. */
export function useCentralHistory(base: string, days = 70): CentralHistoryState {
  const [state, setState] = useState<CentralHistoryState>({ days: null, failed: false });
  useEffect(() => {
    let active = true;
    lawGet<{ days: CentralHistoryDay[] }>(`${base}/central/history?days=${days}`).then(
      (response) => { if (active) setState({ days: response.days, failed: false }); },
      () => { if (active) setState({ days: null, failed: true }); },
    );
    return () => { active = false; };
  }, [base, days]);
  return state;
}
