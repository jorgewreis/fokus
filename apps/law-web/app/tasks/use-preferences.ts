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

  // Só o tema claro é suportado (decisão de 09/12/2026): o valor salvo, mesmo "dark", é ignorado.
  useEffect(() => {
    document.documentElement.dataset.lawTheme = 'light';
    void setGlobalTheme({ colorMode: 'light' });
  }, []);

  const update = useCallback((input: LawTaskListPreferences) => {
    const next = { ...input, theme: 'light' as const };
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
