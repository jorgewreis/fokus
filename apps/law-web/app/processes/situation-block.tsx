'use client';

import Button from '@atlaskit/button/default/button';
import type { LawProcessListItem } from '@fokus/contracts';
import { useState, type FormEvent } from 'react';
import { LawApiError, lawSend } from '../../lib/law-api';
import { plainDate, sourceNames } from './labels';

/**
 * Situação do processo: o último andamento do DataJud, com a origem em tag. Só na ausência de movimentação
 * a unidade pode cadastrar a situação à mão.
 */
export function SituationBlock({ item, canCreate, onSaved }: { item: LawProcessListItem; canCreate: boolean; onSaved: () => void }) {
  const [text, setText] = useState(item.situation?.origin === 'manual' ? item.situation.text : '');
  const [error, setError] = useState<string | null>(null);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    try {
      await lawSend('PUT', `/processes/${encodeURIComponent(item.cnj)}/situation`, { text: text.trim() });
      onSaved();
    } catch (failure) {
      setError(failure instanceof LawApiError && failure.status === 409
        ? 'O DataJud já trouxe movimentação: a situação vem dele.' : 'Não foi possível salvar a situação.');
    }
  };
  return (
    <section aria-label="Situação" className="processes-situation">
      <h3>Situação</h3>
      {item.situation?.origin === 'datajud' && (
        <p><strong>{item.situation.text}</strong>
          {item.situation.movement ? ` · ${item.situation.date ? `${plainDate(item.situation.date)} · ` : ''}${item.situation.movement}` : ''}{' '}
          <span className="panel-source-tag">{sourceNames.datajud}</span></p>
      )}
      {item.situation?.origin === 'manual' && !canCreate && <p>{item.situation.text} <span className="panel-source-tag">Unidade</span></p>}
      {!item.situation && !(item.situationEditable && canCreate) && <p className="panel-note">Sem movimentação no DataJud até agora.</p>}
      {item.situationEditable && canCreate && (
        <form className="processes-form" onSubmit={(event) => void submit(event)} aria-label="Cadastro da situação" style={{ border: 0, padding: 0 }}>
          <label>Situação da unidade<input type="text" value={text} maxLength={120} onChange={(event) => setText(event.target.value)} /></label>
          <p className="panel-note">Sem movimentação no DataJud, a unidade registra a situação. Quando houver andamento, ele passa a valer.</p>
          {error && <p className="panel-note" role="alert">{error}</p>}
          <Button appearance="default" type="submit">Salvar situação</Button>
        </form>
      )}
    </section>
  );
}
