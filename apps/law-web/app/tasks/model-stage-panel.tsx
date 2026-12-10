'use client';

import Button from '../action-button';
import type { LawTaskModelStageState } from '@fokus/contracts';
import { useEffect, useState } from 'react';
import { LawApiError, lawGet, lawSend } from '../../lib/law-api';
import { canGoBack, canGoForward, modelStageDelay, modelStageRows, NATURE_LABEL, otherStages, PROOF_LABEL } from './model-stage-model';

/**
 * Etapas do modelo de tarefa em andamento: linha do tempo com o tempo máximo de cada etapa e a ação na linha atual.
 * Só aparece para tarefa nascida de um modelo com etapas; as demais respondem 404 e a seção some.
 */
export function ModelStagePanel({ base, canChange }: { base: string; canChange: boolean }) {
  const path = `${base}/model-stage`;
  const [state, setState] = useState<LawTaskModelStageState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let current = true;
    lawGet<LawTaskModelStageState>(path).then((value) => { if (current) setState(value); }, () => { if (current) setState(null); });
    return () => { current = false; };
  }, [path]);
  if (!state) return null;

  async function move(step: { direction: 'next' | 'previous' } | { toPosition: number }) {
    setBusy(true); setError('');
    try {
      const response = await lawSend('POST', path, step);
      setState(await response.json() as LawTaskModelStageState);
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
              {row.nature !== 'common' && <span className="panel-note"> · {NATURE_LABEL[row.nature]}{row.requiresProof ? `, ${PROOF_LABEL[row.nature]}` : ''}</span>}</span>
            {row.status === 'current' && canChange ? (
              <span className="model-stages__actions">
                {canGoForward(state) && <Button appearance="primary" isDisabled={busy} onClick={() => void move({ direction: 'next' })}>Avançar</Button>}
                {canGoBack(state) && <Button isDisabled={busy} onClick={() => void move({ direction: 'previous' })}>Voltar</Button>}
                {otherStages(state).map((target) => <Button key={target.position} isDisabled={busy} onClick={() => void move({ toPosition: target.position })}>Ir para {target.name}</Button>)}
              </span>
            ) : <span className="panel-note">{row.notice}</span>}
          </li>
        ))}
      </ol>
      {error && <p className="panel-error" role="alert">{error}</p>}
    </section>
  );
}
