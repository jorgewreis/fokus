'use client';

import { defaultLawHomeLayout, isLawHomeLayout, type LawHomeLayout } from '@fokus/contracts';
import { useCallback, useEffect, useRef, useState } from 'react';
import { lawGet, lawSend } from '../../lib/law-api';

const PATH = '/me/view-preferences/home';

/**
 * A disposição do Painel geral do usuário, guardada na API só para exibição: cada cartão pede os próprios dados,
 * então uma disposição guardada nunca dá acesso a nada.
 */
export function useHomeLayout() {
  const [layout, setLayout] = useState<LawHomeLayout>(defaultLawHomeLayout);
  const [loaded, setLoaded] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const saving = useRef<Promise<unknown>>(Promise.resolve());

  useEffect(() => {
    let active = true;
    lawGet<unknown>(PATH).then(
      (stored) => {
        if (!active) return;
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

  return { layout, loaded, problem, commit };
}
