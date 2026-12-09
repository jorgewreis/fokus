'use client';

import Button from '@atlaskit/button/default/button';
import { LAW_PROCESS_UNIT_SITUATIONS, type LawProcessListItem } from '@fokus/contracts';
import { useState, type FormEvent } from 'react';
import { lawSend } from '../../lib/law-api';
import { plainDate, sourceNames } from './labels';

type ManualSituation = NonNullable<LawProcessListItem['situation']>;

/**
 * Situação do processo: a unidade pode cadastrar e alterar à mão a qualquer momento.
 * Sem situação da unidade, o último andamento do DataJud aparece como referência.
 */
export function SituationBlock({ item, canCreate, onSaved }: {
  item: LawProcessListItem;
  canCreate: boolean;
  /** Atualiza o painel aberto com a situação salva (REI-673). */
  onSaved: (situation: ManualSituation | null) => void;
}) {
  const saved = item.situation?.origin === 'manual' ? item.situation.text : '';
  // DataJud já vem no enum da unidade (REI-668): pré-seleciona para adoção com um salvar.
  const suggested = item.situation?.origin === 'datajud'
    && (LAW_PROCESS_UNIT_SITUATIONS as readonly string[]).includes(item.situation.text)
    ? item.situation.text
    : '';
  const [text, setText] = useState(saved || suggested);
  // Um valor gravado antes da lista fechada continua visível e pode ser trocado ou limpo.
  const legacy = saved !== '' && !(LAW_PROCESS_UNIT_SITUATIONS as readonly string[]).includes(saved) ? saved : null;
  const [error, setError] = useState<string | null>(null);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    try {
      const next = text.trim();
      await lawSend('PUT', `/processes/${encodeURIComponent(item.cnj)}/situation`, { text: next });
      onSaved(next
        ? { text: next, movement: null, date: null, origin: 'manual' }
        : null);
    } catch {
      setError('Não foi possível salvar a situação.');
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
      {!item.situation && !canCreate && <p className="panel-note">Sem movimentação no DataJud até agora.</p>}
      {canCreate && (
        <form className="processes-form" onSubmit={(event) => void submit(event)} aria-label="Cadastro da situação" style={{ border: 0, padding: 0 }}>
          <label>Situação da unidade
            <select value={text} onChange={(event) => setText(event.target.value)}>
              <option value="">Sem situação</option>
              {legacy && <option value={legacy}>{legacy} (valor anterior)</option>}
              {LAW_PROCESS_UNIT_SITUATIONS.map((option) => <option key={option} value={option}>{option}</option>)}
            </select>
          </label>
          <p className="panel-note">A unidade define a situação do processo. O andamento do DataJud continua disponível nas consultas externas.</p>
          {error && <p className="panel-note" role="alert">{error}</p>}
          <Button appearance="default" type="submit">Salvar situação</Button>
        </form>
      )}
    </section>
  );
}
