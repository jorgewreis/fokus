'use client';

import { defaultLawCentralLayout, isLawCentralLayout, type LawCentralLayout } from '@fokus/contracts';
import { useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { lawSend } from '../../lib/law-api';
import { getLawQueryClient, lawQuery, lawQueryKey } from '../../lib/law-query';
import { useCentralStore } from './central-store';

const PATH = '/me/view-preferences/central';

/**
 * The layout of the signed-in user, saved in the API. The API stores it for display only: every
 * widget asks the API for its own data, so a stored layout never grants access to anything.
 */
export function useCentralLayout() {
  const layout = useCentralStore((state) => state.layout);
  const setLayout = useCentralStore((state) => state.setLayout);
  // Lida uma vez por sessão: cada gravação já atualiza o cache.
  const stored = useQuery({ ...lawQuery<unknown>(PATH), staleTime: Infinity });
  const [saveProblem, setSaveProblem] = useState<string | null>(null);
  const saving = useRef<Promise<unknown>>(Promise.resolve());
  const { data, isSuccess } = stored;

  // O painel arrasta cartões pelo store; a leitura só o abastece.
  useEffect(() => {
    if (isSuccess) setLayout(isLawCentralLayout(data) ? data : defaultLawCentralLayout());
  }, [data, isSuccess, setLayout]);

  // Changes wait for the stored layout, so the defaults never replace it. Saves run one after the other.
  const commit = useCallback((next: LawCentralLayout) => {
    setLayout(next);
    getLawQueryClient().setQueryData(lawQueryKey(PATH), next);
    setSaveProblem(null);
    saving.current = saving.current
      .then(() => lawSend('PUT', PATH, next))
      .catch(() => setSaveProblem('Não foi possível salvar a disposição do painel.'));
  }, [setLayout]);

  const problem = saveProblem ?? (stored.isError ? 'Não foi possível ler a disposição salva do painel.' : null);
  return { layout, loaded: isSuccess, problem, commit };
}
