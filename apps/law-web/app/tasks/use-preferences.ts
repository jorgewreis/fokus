'use client';

import { setGlobalTheme } from '@atlaskit/tokens/set-global-theme';
import { defaultLawTaskListPreferences, isLawTaskListPreferences, type LawTaskListPreferences } from '@fokus/contracts';
import { useCallback, useEffect, useRef, useState } from 'react';
import { lawGet, lawSend } from '../../lib/law-api';

const PATH = '/me/view-preferences/tasks';

/** Column order, visibility, density and theme of the signed-in user, saved in the unit. */
export function useTaskPreferences() {
  const [preferences, setPreferences] = useState<LawTaskListPreferences>(defaultLawTaskListPreferences);
  const [loaded, setLoaded] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const saving = useRef<Promise<unknown>>(Promise.resolve());

  useEffect(() => {
    let active = true;
    lawGet<unknown>(PATH).then(
      (stored) => {
        if (!active) return;
        if (isLawTaskListPreferences(stored)) setPreferences(stored);
        setLoaded(true);
      },
      () => {
        if (active) setProblem('Não foi possível ler suas preferências de exibição.');
      },
    );
    return () => { active = false; };
  }, []);

  useEffect(() => {
    document.documentElement.dataset.lawTheme = preferences.theme;
    void setGlobalTheme({ colorMode: preferences.theme });
  }, [preferences.theme]);

  const update = useCallback((next: LawTaskListPreferences) => {
    setPreferences(next);
    setProblem(null);
    // Saved one after the other, so an older choice never overwrites a newer one.
    saving.current = saving.current
      .then(() => lawSend('PUT', PATH, next))
      .catch(() => setProblem('Não foi possível salvar suas preferências de exibição.'));
  }, []);

  // Changes stay disabled until the stored choice is read, so the defaults never replace it.
  return { preferences, loaded, problem, update };
}
