'use client';

import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { useCallback, useMemo, useRef, useState } from 'react';
import { lawSend } from '../../lib/law-api';
import { getLawQueryClient, lawQuery, lawQueryKey } from '../../lib/law-query';

/** Outra leitura de que o painel precisa antes de aceitar edições (no Painel geral, as travas da chefia). */
type RequiredRead = Pick<UseQueryResult<unknown>, 'isSuccess' | 'isError' | 'isFetching' | 'refetch'>;

/**
 * A disposição de um painel guardada em `path`, lida pelo cache do TanStack Query uma vez por sessão.
 * Enquanto alguma leitura falha, o painel mostra a disposição padrão só para consulta e pode ler de novo.
 * As edições só valem com todas as leituras conhecidas; cada uma atualiza o cache e segue para a API em fila.
 * `parse` e `defaults` precisam ser estáveis entre renderizações (funções do módulo).
 */
export function usePanelPreference<Layout>(
  path: string,
  parse: (stored: unknown) => Layout,
  defaults: () => Layout,
  required: readonly RequiredRead[] = [],
) {
  // Lida uma vez por sessão: cada gravação já atualiza o cache.
  const stored = useQuery({ ...lawQuery<unknown>(path), staleTime: Infinity });
  const reads = [stored, ...required];
  const loaded = reads.every((read) => read.isSuccess);
  const usingDefault = !loaded && reads.some((read) => read.isError);
  const reading = usingDefault && reads.some((read) => read.isFetching);
  const layout = useMemo(() => (loaded ? parse(stored.data) : defaults()), [loaded, stored.data, parse, defaults]);
  const [saveFailed, setSaveFailed] = useState(false);
  const saveQueue = useRef(Promise.resolve());
  const latestSave = useRef(0);

  function retryRead() {
    reads.filter((read) => read.isError).forEach((read) => void read.refetch());
  }

  // As alterações esperam a leitura, para que o padrão nunca substitua o que está guardado. Os envios seguem em fila.
  const commit = useCallback((next: Layout) => {
    if (!loaded) return;
    getLawQueryClient().setQueryData(lawQueryKey(path), next);
    setSaveFailed(false);
    const revision = ++latestSave.current;
    saveQueue.current = saveQueue.current.then(async () => {
      try {
        await lawSend('PUT', path, next);
      } catch {
        // Uma falha antiga não invalida um rascunho mais recente que já entrou na fila.
        if (revision === latestSave.current) setSaveFailed(true);
      }
    });
  }, [loaded, path]);

  return { layout, loaded, usingDefault, reading, saveFailed, commit, retryRead, retrySave: () => commit(layout) };
}
