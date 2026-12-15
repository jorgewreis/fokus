'use client';

import { LAW_ALL_SPACES, type LawTaskList } from '@fokus/contracts';
import { taskRowKey } from './format';
import { useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useState } from 'react';
import { LawApiError } from '../../lib/law-api';
import { lawQuery } from '../../lib/law-query';

const none: ReadonlySet<string> = new Set();

/**
 * Rows that are new or have another `updatedAt` since the previous load of the same query. With every space of the
 * unit (REI-830) a row is told by its space and id, as the table keys it.
 */
export function changedRows(previous: LawTaskList, next: LawTaskList, aggregate = false): Set<string> {
  const key = (row: LawTaskList['items'][number]) => taskRowKey(row, aggregate);
  const stamps = new Map(previous.items.map((row) => [key(row), row.updatedAt]));
  return new Set(next.items.filter((row) => stamps.get(key(row)) !== row.updatedAt).map(key));
}

/**
 * What the list knows about the current query. `since` holds the cache's timestamps when the query became current:
 * only an answer newer than them counts, so a list read before (by this screen or another) is never shown as the
 * answer to the current filters.
 */
type Seen = {
  path: string;
  since: { data: number; error: number };
  /** Last answer shown for this query and when it arrived, to tell which rows changed in the next one. */
  list: LawTaskList | undefined;
  updatedAt: number;
  changed: ReadonlySet<string>;
};

/**
 * Loads one page of tasks and reloads it when the user comes back to the tab.
 * The cache shares a read in flight between the screens that ask for the same path, repeats passing failures and
 * cancels reads nobody waits for. What it holds from before is not shown: mounting the list or changing the query waits
 * for a new read, as before the cache.
 */
export function useTaskList(path: string) {
  // staleTime 0: toda montagem e troca de consulta lê de novo. A volta à aba é tratada aqui, sempre: o gatilho de foco
  // do cache só relê consultas vencidas, e os dois juntos fariam duas leituras.
  const tasks = useQuery({ ...lawQuery<LawTaskList>(path), staleTime: 0, refetchOnWindowFocus: false });
  const { refetch } = tasks;
  // Estável entre renderizações: telas põem `reload` na dependência de um setInterval.
  const reload = useCallback(() => void refetch(), [refetch]);

  useEffect(() => {
    const refresh = () => { if (document.visibilityState === 'visible') void refetch(); };
    document.addEventListener('visibilitychange', refresh);
    return () => document.removeEventListener('visibilitychange', refresh);
  }, [refetch]);

  const [seen, setSeen] = useState<Seen>(() => ({
    path, since: { data: tasks.dataUpdatedAt, error: tasks.errorUpdatedAt }, list: undefined, updatedAt: 0, changed: none,
  }));
  if (seen.path !== path) {
    setSeen({ path, since: { data: tasks.dataUpdatedAt, error: tasks.errorUpdatedAt }, list: undefined, updatedAt: 0, changed: none });
  }
  const current = seen.path === path ? seen : { ...seen, since: { data: tasks.dataUpdatedAt, error: tasks.errorUpdatedAt } };
  const answered = tasks.dataUpdatedAt > current.since.data;
  const failed = tasks.isError && tasks.errorUpdatedAt > current.since.error;
  // `dataUpdatedAt` muda a cada leitura bem-sucedida, mesmo quando o cache reaproveita a mesma lista:
  // uma releitura sem alterações também limpa os destaques, como antes.
  if (seen.path === path && answered && seen.updatedAt !== tasks.dataUpdatedAt) {
    const changed = seen.list && tasks.data ? changedRows(seen.list, tasks.data, path.startsWith(`/workspaces/${LAW_ALL_SPACES}/`)) : none;
    setSeen({ ...seen, list: tasks.data, updatedAt: tasks.dataUpdatedAt, changed });
  }

  const forbidden = failed && tasks.error instanceof LawApiError && tasks.error.status === 403;
  // `pending`: no answer yet for this query. `refreshing`: same query, newer data on the way.
  // Old rows are kept only for a failed refresh of the same query, never after access is refused.
  // Never present rows from an earlier query, or read before, as results of the current filters.
  const pending = !answered && !failed;
  return {
    list: answered && !forbidden ? tasks.data ?? null : null,
    error: (forbidden ? 'forbidden' : failed ? 'failed' : null) as 'forbidden' | 'failed' | null,
    changed: forbidden || seen.path !== path ? none : seen.changed,
    pending,
    refreshing: !pending && tasks.isFetching,
    reload,
  };
}
