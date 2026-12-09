'use client';

import { useEffect, useState } from 'react';
import { lawGet } from '../../lib/law-api';

/** Mirrors LawCentralDeadlines from the API: tasks due on each of the last days, counted live. */
export const CENTRAL_LIVE_EVERY_MS = 30_000;
export type CentralDeadlineDay = { day: string; due: number; open: number };
export type CentralDeadlinesState = { days: CentralDeadlineDay[] | null; failed: boolean };

export function useCentralDeadlines(base: string, days = 15): CentralDeadlinesState {
  const [state, setState] = useState<CentralDeadlinesState>({ days: null, failed: false });
  useEffect(() => {
    let active = true;
    lawGet<{ days: CentralDeadlineDay[] }>(`${base}/central/deadlines?days=${days}`).then(
      (response) => { if (active) setState({ days: response.days, failed: false }); },
      () => { if (active) setState({ days: null, failed: true }); },
    );
    // Tempo real: a cada 30 s a contagem é lida de novo. Falha passageira mantém o que já está na tela.
    const timer = setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      lawGet<{ days: CentralDeadlineDay[] }>(`${base}/central/deadlines?days=${days}`).then(
        (response) => { if (active) setState({ days: response.days, failed: false }); },
        () => undefined,
      );
    }, CENTRAL_LIVE_EVERY_MS);
    return () => { active = false; clearInterval(timer); };
  }, [base, days]);
  return state;
}
