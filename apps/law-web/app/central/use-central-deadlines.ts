'use client';

import { useQuery } from '@tanstack/react-query';
import { LAW_LIVE_EVERY_MS, lawQuery } from '../../lib/law-query';

/** Mirrors LawCentralDeadlines from the API: tasks due on each of the last days, counted live. */
export const CENTRAL_LIVE_EVERY_MS = LAW_LIVE_EVERY_MS;
export type CentralDeadlineDay = { day: string; due: number; open: number };
export type CentralDeadlinesState = { days: CentralDeadlineDay[] | null; failed: boolean; reload: () => void };

/**
 * Tempo real: a cada 30 s a contagem é lida de novo, só com a aba visível. Uma falha passageira mantém o que já está na tela.
 * Os cartões e gráficos que pedem o mesmo intervalo dividem uma leitura só.
 */
export function useCentralDeadlines(base: string, days = 15): CentralDeadlinesState {
  const deadlines = useQuery({ ...lawQuery<{ days: CentralDeadlineDay[] }>(`${base}/central/deadlines?days=${days}`), refetchInterval: CENTRAL_LIVE_EVERY_MS });
  return { days: deadlines.data?.days ?? null, failed: deadlines.isError && !deadlines.data, reload: () => void deadlines.refetch() };
}
