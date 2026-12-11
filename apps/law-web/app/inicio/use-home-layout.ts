'use client';

import { defaultLawHomeLayout, isLawHomeLayout, LAW_HOME_CARD_IDS, type LawHomeCardId, type LawHomeLayout, type LawHomeSettings } from '@fokus/contracts';
import { useCallback, useEffect, useRef, useState } from 'react';
import { lawGet, lawSend } from '../../lib/law-api';

const PATH = '/me/view-preferences/home';
const NO_SETTINGS: LawHomeSettings = { locked: [], canManage: false };

function readSettings(value: unknown): LawHomeSettings {
  const found = value as Partial<LawHomeSettings> | null;
  if (!found || typeof found.canManage !== 'boolean' || !Array.isArray(found.locked)) return NO_SETTINGS;
  return { canManage: found.canManage, locked: found.locked.filter((id): id is LawHomeCardId => (LAW_HOME_CARD_IDS as readonly string[]).includes(id)) };
}

/**
 * A disposição do Painel geral do usuário, guardada na API só para exibição: cada cartão pede os próprios dados,
 * então uma disposição guardada nunca dá acesso a nada.
 */
export function useHomeLayout() {
  const [layout, setLayout] = useState<LawHomeLayout>(defaultLawHomeLayout);
  const [settings, setSettings] = useState<LawHomeSettings>(NO_SETTINGS);
  const [loaded, setLoaded] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const saving = useRef<Promise<unknown>>(Promise.resolve());

  useEffect(() => {
    let active = true;
    // O painel só abre para edição com as travas conhecidas: sem elas, um cartão travado poderia ser removido na tela e a API recusaria o salvamento.
    Promise.all([lawGet<unknown>('/home/settings'), lawGet<unknown>(PATH)]).then(
      ([found, stored]) => {
        if (!active) return;
        setSettings(readSettings(found));
        setLayout(isLawHomeLayout(stored) ? stored : defaultLawHomeLayout());
        setLoaded(true);
      },
      () => { if (active) setProblem('Não foi possível ler a disposição salva do painel.'); },
    );
    return () => { active = false; };
  }, []);

  // As alterações esperam a leitura, para que o padrão nunca substitua o que está guardado. Os envios seguem em fila.
  const commit = useCallback((next: LawHomeLayout) => {
    setLayout(next);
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

  return { layout, settings, loaded, problem, commit, saveUnitDefault, clearUnitDefault };
}
