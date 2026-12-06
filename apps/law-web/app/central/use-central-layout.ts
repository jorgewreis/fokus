'use client';

import { defaultLawCentralLayout, isLawCentralLayout, type LawCentralLayout } from '@fokus/contracts';
import { useCallback, useEffect, useRef, useState } from 'react';
import { lawGet, lawSend } from '../../lib/law-api';
import { useCentralStore } from './central-store';

const PATH = '/me/view-preferences/central';

/**
 * The layout of the signed-in user, saved in the API. The API stores it for display only: every
 * widget asks the API for its own data, so a stored layout never grants access to anything.
 */
export function useCentralLayout() {
  const layout = useCentralStore((state) => state.layout);
  const setLayout = useCentralStore((state) => state.setLayout);
  const [loaded, setLoaded] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const saving = useRef<Promise<unknown>>(Promise.resolve());

  useEffect(() => {
    let active = true;
    lawGet<unknown>(PATH).then(
      (stored) => {
        if (!active) return;
        setLayout(isLawCentralLayout(stored) ? stored : defaultLawCentralLayout());
        setLoaded(true);
      },
      () => { if (active) setProblem('Não foi possível ler a disposição salva do painel.'); },
    );
    return () => { active = false; };
  }, [setLayout]);

  // Changes wait for the stored layout, so the defaults never replace it. Saves run one after the other.
  const commit = useCallback((next: LawCentralLayout) => {
    setLayout(next);
    setProblem(null);
    saving.current = saving.current
      .then(() => lawSend('PUT', PATH, next))
      .catch(() => setProblem('Não foi possível salvar a disposição do painel.'));
  }, [setLayout]);

  return { layout, loaded, problem, commit };
}
