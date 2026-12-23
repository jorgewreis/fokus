'use client';

import { Button } from '@fokus/ui';
import type { LawTaskModelStageState } from '@fokus/contracts';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { LawApiError, lawSend } from '../../lib/law-api';
import { getLawQueryClient, lawQuery, lawQueryKey } from '../../lib/law-query';
import { canGoBack, canGoForward, modelStageDelay, modelStageRows, NATURE_LABEL, otherStages } from './model-stage-model';
import './model-stage-panel.css';

/**
 * Etapas do modelo de tarefa em andamento: linha do tempo com o tempo máximo de cada etapa e a ação na linha atual.
 * Só aparece para tarefa nascida de um modelo com etapas; as demais respondem 404 e a seção some.
 */
export function ModelStagePanel({ base, canChange }: { base: string; canChange: boolean }) {
  const path = `${base}/model-stage`;
  // Tarefa sem modelo de etapas responde 404: a leitura falha e a seção não aparece.
  const state = useQuery(lawQuery<LawTaskModelStageState>(path)).data;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!state) return null;

  async function move(step: { direction: 'next' | 'previous' } | { toPosition: number }) {
    setBusy(true); setError('');
    try {
      const response = await lawSend('POST', path, step);
      getLawQueryClient().setQueryData(lawQueryKey(path), await response.json() as LawTaskModelStageState);
    } catch (failure) {
      setError(failure instanceof LawApiError && failure.code === 'permission_denied'
        ? 'Só o responsável ou a chefia muda a etapa.' : 'Não foi possível mudar a etapa. Tente novamente.');
    } finally { setBusy(false); }
  }

  const now = new Date();
  const rows = modelStageRows(state, now);
  const delay = modelStageDelay(state, now);
  return (
    <section className="model-stages" aria-label="Etapas do modelo">
      <div className="model-stages__head">
        <div>
          <h3>Etapas do modelo</h3>
          <p className="panel-note">Cada etapa tem tempo máximo; ao estourar, o sistema avisa quem o modelo indicar.</p>
        </div>
        {delay && <span className="model-stages__late" role="status">{delay}</span>}
      </div>
      <ol className="model-stages__list">
        {rows.map((row) => (
          <li key={row.position} className={`is-${row.status}`} aria-current={row.status === 'current' ? 'step' : undefined}>
            <span className="model-stages__dot" aria-hidden="true" />
            <span><b>{row.name}</b> <span className="panel-note">· {row.detail}</span>
              {row.nature !== 'common' && <span className="panel-note"> · {NATURE_LABEL[row.nature]}</span>}</span>
            {row.status === 'current' && canChange ? (
              <span className="model-stages__actions">
                {canGoForward(state) && <Button action="advance" isDisabled={busy} onClick={() => void move({ direction: 'next' })}>Avançar</Button>}
                {canGoBack(state) && <Button action="back" isDisabled={busy} onClick={() => void move({ direction: 'previous' })}>Voltar</Button>}
                {otherStages(state).map((target) => <Button action="open" key={target.position} isDisabled={busy} onClick={() => void move({ toPosition: target.position })}>Ir para {target.name}</Button>)}
              </span>
            ) : <span className="panel-note">{row.notice}</span>}
          </li>
        ))}
      </ol>
      {error && <p className="panel-error" role="alert">{error}</p>}
    </section>
  );
}
