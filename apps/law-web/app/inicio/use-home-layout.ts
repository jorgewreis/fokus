'use client';

import { defaultLawHomeLayout, isLawHomeLayout, LAW_HOME_CARD_IDS, upgradeLawHomeLayout, type LawHomeCardId, type LawHomeLayout, type LawHomeSettings } from '@fokus/contracts';
import { useQuery } from '@tanstack/react-query';
import { useCallback, useMemo, useState } from 'react';
import { lawSend } from '../../lib/law-api';
import { getLawQueryClient, lawQuery, lawQueryKey } from '../../lib/law-query';
import { usePanelPreference } from '../central/use-panel-preference';

const PATH = '/me/view-preferences/home';
const SETTINGS_PATH = '/home/settings';
const NO_SETTINGS: LawHomeSettings = { locked: [], canManage: false };

function readSettings(value: unknown): LawHomeSettings {
  const found = value as Partial<LawHomeSettings> | null;
  if (!found || typeof found.canManage !== 'boolean' || !Array.isArray(found.locked)) return NO_SETTINGS;
  return { canManage: found.canManage, locked: found.locked.filter((id): id is LawHomeCardId => (LAW_HOME_CARD_IDS as readonly string[]).includes(id)) };
}

const parseHomeLayout = (stored: unknown): LawHomeLayout => (isLawHomeLayout(stored) ? upgradeLawHomeLayout(stored) : defaultLawHomeLayout());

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
  // O painel só abre para edição com as travas conhecidas: sem elas, um cartão travado poderia ser removido na tela e a API recusaria o salvamento.
  const preference = usePanelPreference(PATH, parseHomeLayout, defaultLawHomeLayout, [storedSettings]);
  const { loaded } = preference;
  const settings = useMemo(() => (loaded ? readSettings(storedSettings.data) : NO_SETTINGS), [loaded, storedSettings.data]);
  const [unitProblem, setUnitProblem] = useState<string | null>(null);

  /** Grava a disposição atual e os cartões travados como o padrão da unidade (só quem gere o catálogo). */
  const saveUnitDefault = useCallback(async (next: LawHomeLayout, locked: readonly LawHomeCardId[]) => {
    try {
      await lawSend('PUT', '/home/unit-default', { version: next.version, cards: next.cards, locked });
      setSettings((current) => ({ ...current, locked }));
      setUnitProblem(null);
      return true;
    } catch {
      setUnitProblem('Não foi possível salvar o padrão da unidade.');
      return false;
    }
  }, []);

  const clearUnitDefault = useCallback(async () => {
    try {
      await lawSend('DELETE', '/home/unit-default');
      setSettings((current) => ({ ...current, locked: [] }));
      setUnitProblem(null);
      return true;
    } catch {
      setUnitProblem('Não foi possível remover o padrão da unidade.');
      return false;
    }
  }, []);

  return { ...preference, settings, unitProblem, saveUnitDefault, clearUnitDefault };
}
