'use client';

import { defaultLawTaskListPreferences, isLawTaskListPreferences, type LawTaskListPreferences } from '@fokus/contracts';
import { useQuery } from '@tanstack/react-query';
import { useCallback, useMemo, useRef, useState } from 'react';
import { lawSend } from '../../lib/law-api';
import { getLawQueryClient, lawQuery, lawQueryKey } from '../../lib/law-query';

const PATH = '/me/view-preferences/tasks';

/** Column order, visibility, density and theme of the signed-in user, saved in the unit. */
export function useTaskPreferences() {
  // Lida uma vez por sessão: só esta pessoa muda as próprias preferências, e cada gravação já atualiza o cache.
  const stored = useQuery({ ...lawQuery<unknown>(PATH), staleTime: Infinity });
  const [saveProblem, setSaveProblem] = useState<string | null>(null);
  const saving = useRef<Promise<unknown>>(Promise.resolve());
  const preferences = useMemo(() => (isLawTaskListPreferences(stored.data) ? stored.data : defaultLawTaskListPreferences()), [stored.data]);

  const update = useCallback((input: LawTaskListPreferences) => {
    // O campo `theme` do contrato não guia mais a tela (o tema vive no aparelho); segue gravado como claro.
    const next = { ...input, theme: 'light' as const };
    getLawQueryClient().setQueryData(lawQueryKey(PATH), next);
    setSaveProblem(null);
    // Saved one after the other, so an older choice never overwrites a newer one.
    saving.current = saving.current
      .then(() => lawSend('PUT', PATH, next))
      .catch(() => setSaveProblem('Não foi possível salvar suas preferências de exibição.'));
  }, []);

  const problem = saveProblem ?? (stored.isError ? 'Não foi possível ler suas preferências de exibição.' : null);
  // Changes stay disabled until the stored choice is read, so the defaults never replace it.
  return { preferences, loaded: stored.isSuccess, problem, update };
}
