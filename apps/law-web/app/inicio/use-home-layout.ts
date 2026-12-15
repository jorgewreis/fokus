'use client';

import { defaultLawHomeLayout, isLawHomeLayout, LAW_HOME_CARD_IDS, type LawHomeCardId, type LawHomeLayout, type LawHomeSettings } from '@fokus/contracts';
import { useQuery } from '@tanstack/react-query';
import { useCallback, useMemo, useRef, useState } from 'react';
import { lawSend } from '../../lib/law-api';
import { getLawQueryClient, lawQuery, lawQueryKey } from '../../lib/law-query';

const PATH = '/me/view-preferences/home';
const SETTINGS_PATH = '/home/settings';
const NO_SETTINGS: LawHomeSettings = { locked: [], canManage: false };

function readSettings(value: unknown): LawHomeSettings {
  const found = value as Partial<LawHomeSettings> | null;
  if (!found || typeof found.canManage !== 'boolean' || !Array.isArray(found.locked)) return NO_SETTINGS;
  return { canManage: found.canManage, locked: found.locked.filter((id): id is LawHomeCardId => (LAW_HOME_CARD_IDS as readonly string[]).includes(id)) };
}

/** As travas mudam só por quem gere o padrão da unidade; a resposta da gravação atualiza o cache. */
function setSettings(change: (current: LawHomeSettings) => LawHomeSettings) {
  getLawQueryClient().setQueryData(lawQueryKey(SETTINGS_PATH), (current: unknown) => change(readSettings(current)));
}

/**
 * A disposição do Painel geral do usuário, guardada na API só para exibição: cada cartão pede os próprios dados,
 * então uma disposição guardada nunca dá acesso a nada.
 */
export function useHomeLayout() {
  // Lidas uma vez por sessão: cada gravação já atualiza o cache.
  const storedSettings = useQuery({ ...lawQuery<unknown>(SETTINGS_PATH), staleTime: Infinity });
  const stored = useQuery({ ...lawQuery<unknown>(PATH), staleTime: Infinity });
  const [problem, setProblem] = useState<string | null>(null);
  const saving = useRef<Promise<unknown>>(Promise.resolve());
  // O painel só abre para edição com as travas conhecidas: sem elas, um cartão travado poderia ser removido na tela e a API recusaria o salvamento.
  const loaded = storedSettings.isSuccess && stored.isSuccess;
  const settings = useMemo(() => (loaded ? readSettings(storedSettings.data) : NO_SETTINGS), [loaded, storedSettings.data]);
  const layout = useMemo(() => (loaded && isLawHomeLayout(stored.data) ? stored.data : defaultLawHomeLayout()), [loaded, stored.data]);
  const readProblem = storedSettings.isError || stored.isError ? 'Não foi possível ler a disposição salva do painel.' : null;

  // As alterações esperam a leitura, para que o padrão nunca substitua o que está guardado. Os envios seguem em fila.
  const commit = useCallback((next: LawHomeLayout) => {
    getLawQueryClient().setQueryData(lawQueryKey(PATH), next);
    setProblem(null);
    saving.current = saving.current
      .then(() => lawSend('PUT', PATH, next))
      .catch(() => setProblem('Não foi possível salvar a disposição do painel.'));
  }, []);

  /** Grava a disposição atual e os cartões travados como o padrão da unidade (só quem gere o catálogo). */
  const saveUnitDefault = useCallback(async (next: LawHomeLayout, locked: readonly LawHomeCardId[]) => {
    try {
      await lawSend('PUT', '/home/unit-default', { version: 1, cards: next.cards, locked });
      setSettings((current) => ({ ...current, locked }));
      setProblem(null);
      return true;
    } catch {
      setProblem('Não foi possível salvar o padrão da unidade.');
      return false;
    }
  }, []);

  const clearUnitDefault = useCallback(async () => {
    try {
      await lawSend('DELETE', '/home/unit-default');
      setSettings((current) => ({ ...current, locked: [] }));
      setProblem(null);
      return true;
    } catch {
      setProblem('Não foi possível remover o padrão da unidade.');
      return false;
    }
  }, []);

  return { layout, settings, loaded, problem: problem ?? readProblem, commit, saveUnitDefault, clearUnitDefault };
}
