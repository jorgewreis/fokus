'use client';

import type { LawTaskList } from '@fokus/contracts';
import { useCallback, useEffect, useState } from 'react';
import { LawApiError, lawGet } from '../../lib/law-api';

type Loaded = {
  /** Path of the list or failure being shown; differs from the requested one while a new query loads. */
  path: string | null;
  /** Reload that produced it, to tell a refresh of the same query still in flight. */
  version: number;
  list: LawTaskList | null;
  error: 'forbidden' | 'failed' | null;
  /** Rows that are new or have another `updatedAt` since the previous load of the same query. */
  changed: ReadonlySet<string>;
};

const initial: Loaded = { path: null, version: 0, list: null, error: null, changed: new Set() };

function changedRows(previous: LawTaskList, next: LawTaskList): Set<string> {
  const stamps = new Map(previous.items.map((row) => [row.id, row.updatedAt]));
  return new Set(next.items.filter((row) => stamps.get(row.id) !== row.updatedAt).map((row) => row.id));
}

function loadedList(current: Loaded, path: string, version: number, list: LawTaskList): Loaded {
  const changed = current.path === path && current.list ? changedRows(current.list, list) : new Set<string>();
  return { path, version, list, error: null, changed };
}

function failedList(current: Loaded, path: string, version: number, error: unknown): Loaded {
  const forbidden = error instanceof LawApiError && error.status === 403;
  const sameQuery = current.path === path;
  return {
    path,
    version,
    // Old rows are kept only for a failed refresh of the same query, never after access is refused.
    list: !forbidden && sameQuery ? current.list : null,
    error: forbidden ? 'forbidden' : 'failed',
    changed: sameQuery && !forbidden ? current.changed : new Set(),
  };
}

/** Loads one page of tasks and reloads it when the user comes back to the tab. */
export function useTaskList(path: string) {
  const [state, setState] = useState<Loaded>(initial);
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion((current) => current + 1), []);

  useEffect(() => {
    let active = true;
    lawGet<LawTaskList>(path).then(
      (list) => { if (active) setState((current) => loadedList(current, path, version, list)); },
      (error: unknown) => { if (active) setState((current) => failedList(current, path, version, error)); },
    );
    return () => { active = false; };
  }, [path, version]);

  useEffect(() => {
    const refresh = () => { if (document.visibilityState === 'visible') reload(); };
    document.addEventListener('visibilitychange', refresh);
    return () => document.removeEventListener('visibilitychange', refresh);
  }, [reload]);

  const pending = state.path !== path;
  // `pending`: the rows shown belong to another query. `refreshing`: same query, newer data on the way.
  // Never present rows from an earlier query as results of the current filters.
  return { list: pending ? null : state.list, error: pending ? null : state.error, changed: state.changed, pending, refreshing: !pending && state.version !== version, reload };
}
