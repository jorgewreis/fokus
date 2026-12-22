'use client';

import type { LawTaskList } from '@fokus/contracts';
import { useQuery } from '@tanstack/react-query';
import { lawQuery } from '../../lib/law-query';
import { DUE_SOON_DAYS, dueSoonRange } from '../inicio/home-indicator-model';
import { useCourtNow } from '../use-court-now';

const EVERY_MS = 60_000;

/** `today`: vencem hoje. Sem nenhum hoje, `soon`: vencem nos próximos dias. */
export type DueBadge = { kind: 'today' | 'soon'; value: number; label: string };

/** Selo de Expedições (REI-897, decisão de Jorge em 22/12/2026): os prazos do dia ou, sem nenhum, os próximos de vencer. */
export function dueBadge(today: number, soon: number): DueBadge | null {
  const deadlines = (value: number) => (value === 1 ? '1 prazo vence' : `${value} prazos vencem`);
  if (today > 0) return { kind: 'today', value: today, label: `${deadlines(today)} hoje` };
  if (soon > 0) return { kind: 'soon', value: soon, label: `${deadlines(soon)} nos próximos ${DUE_SOON_DAYS} dias` };
  return null;
}

/**
 * Lê o mesmo endereço do cartão "Prazos em 5 dias" do Início: os dois dividem a resposta e nunca divergem. A API já aplica
 * o sigilo e o fuso da unidade. Sem resposta, o menu fica sem selo.
 */
export function useDueBadge(enabled: boolean): DueBadge | null {
  const { from, to } = dueSoonRange(useCourtNow());
  const { data } = useQuery({ ...lawQuery<LawTaskList>(`/workspaces/all/tasks?open=true&dueFrom=${from}&dueTo=${to}&pageSize=1`), refetchInterval: EVERY_MS, enabled });
  return enabled && data ? dueBadge(data.quickCounts.dueToday, data.total) : null;
}
