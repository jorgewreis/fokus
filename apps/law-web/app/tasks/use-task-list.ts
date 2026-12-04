'use client';

import type { LawTaskList } from '@fokus/contracts';
import { useCallback, useEffect, useState } from 'react';
import { LawApiError, lawGet } from '../../lib/law-api';

type Loaded = {
  /** Path of the list or failure being shown; differs from the requested one while a new query loads. */
  path: string | null;
  list: LawTaskList | null;
  error: 'forbidden' | 'failed' | null;
  /** Rows that are new or have another `updatedAt` since the previous load of the same query. */
  changed: ReadonlySet<string>;
};

const initial: Loaded = { path: null, list: null, error: null, changed: new Set() };

function changedRows(previous: LawTaskList, next: LawTaskList): Set<string> {
  const stamps = new Map(previous.items.map((row) => [row.id, row.updatedAt]));
  return new Set(next.items.filter((row) => stamps.get(row.id) !== row.updatedAt).map((row) => row.id));
}

function loadedList(current: Loaded, path: string, list: LawTaskList): Loaded {
  const changed = current.path === path && current.list ? changedRows(current.list, list) : new Set<string>();
  return { path, list, error: null, changed };
}

function failedList(current: Loaded, path: string, error: unknown): Loaded {
  const forbidden = error instanceof LawApiError && error.status === 403;
  const sameQuery = current.path === path;
  return {
    path,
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
      (list) => { if (active) setState((current) => loadedList(current, path, list)); },
      (error: unknown) => { if (active) setState((current) => failedList(current, path, error)); },
    );
    return () => { active = false; };
  }, [path, version]);

  useEffect(() => {
    const refresh = () => { if (document.visibilityState === 'visible') reload(); };
    document.addEventListener('visibilitychange', refresh);
    return () => document.removeEventListener('visibilitychange', refresh);
  }, [reload]);

  return { ...state, pending: state.path !== path, reload };
}
