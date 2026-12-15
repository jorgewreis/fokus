'use client';

import { defaultLawHomeLayout, isLawHomeLayout, LAW_HOME_CARD_IDS, type LawHomeCardId, type LawHomeLayout, type LawHomeSettings } from '@fokus/contracts';
import { useState } from 'react';
import { lawGet, lawSend } from '../../lib/law-api';
import { usePanelPreference } from '../central/use-panel-preference';

const PATH = '/me/view-preferences/home';
const NO_SETTINGS: LawHomeSettings = { locked: [], canManage: false };

function readSettings(value: unknown): LawHomeSettings {
  const found = value as Partial<LawHomeSettings> | null;
  if (!found || typeof found.canManage !== 'boolean' || !Array.isArray(found.locked)) return NO_SETTINGS;
  return { canManage: found.canManage, locked: found.locked.filter((id): id is LawHomeCardId => (LAW_HOME_CARD_IDS as readonly string[]).includes(id)) };
}

async function readHomeLayout() {
  // Sem conhecer as travas da chefia, a disposição só pode ser consultada.
  const [found, stored] = await Promise.all([lawGet<unknown>('/home/settings'), lawGet<unknown>(PATH)]);
  return { settings: readSettings(found), layout: isLawHomeLayout(stored) ? stored : defaultLawHomeLayout() };
}

/**
 * A disposição do Painel geral do usuário, guardada na API só para exibição: cada cartão pede os próprios dados,
 * então uma disposição guardada nunca dá acesso a nada.
 */
export function useHomeLayout() {
  const { settings = NO_SETTINGS, setSettings, ...preference } = usePanelPreference(PATH, defaultLawHomeLayout, readHomeLayout);
  const [unitProblem, setUnitProblem] = useState<string | null>(null);

  /** Grava a disposição atual e os cartões travados como o padrão da unidade (só quem gere o catálogo). */
  async function saveUnitDefault(next: LawHomeLayout, locked: readonly LawHomeCardId[]) {
    try {
      await lawSend('PUT', '/home/unit-default', { version: 1, cards: next.cards, locked });
      setSettings((current) => ({ ...(current ?? NO_SETTINGS), locked }));
      setUnitProblem(null);
      return true;
    } catch {
      setUnitProblem('Não foi possível salvar o padrão da unidade.');
      return false;
    }
  }

  async function clearUnitDefault() {
    try {
      await lawSend('DELETE', '/home/unit-default');
      setSettings((current) => ({ ...(current ?? NO_SETTINGS), locked: [] }));
      setUnitProblem(null);
      return true;
    } catch {
      setUnitProblem('Não foi possível remover o padrão da unidade.');
      return false;
    }
  }

  return { ...preference, settings, unitProblem, saveUnitDefault, clearUnitDefault };
}
