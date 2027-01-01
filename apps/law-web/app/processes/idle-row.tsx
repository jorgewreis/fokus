'use client';

import { LAW_JUDICIAL_ACT_KINDS, LAW_JUDICIAL_ACT_LABELS, type LawJudicialActKind, type LawProcessListItem } from '@fokus/contracts';
import { useState, type FormEvent, type ReactNode } from 'react';
import { todayInCourt } from '../../lib/dates';
import { LawApiError, lawSend } from '../../lib/law-api';
import { invalidateLaw } from '../../lib/law-query';
import { DoubleTag } from './double-tag';
import Link from 'next/link';
import { useLawSession } from '../session-context';
import { idleOrigin, idleTag, idleText, movementText, waitingText } from './idle-model';

const failures: Record<string, string> = {
  invalid_judicial_act_date: 'A data do ato não pode ser futura.',
  permission_denied: 'Seu perfil não permite alterar o cadastro do processo.',
};

/**
 * Linha "Último ato do juiz" da ficha: o tempo parado, de onde saiu a data e o registro à mão, para o processo sigiloso, que não vai à
 * fonte externa, e para o ato que ela ainda não publicou. O registro só vale enquanto for mais recente que o ato do DataJud.
 */
export function IdleRow({ item, canEdit, pencil }: { item: LawProcessListItem; canEdit: boolean; pencil: ReactNode }) {
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [on, setOn] = useState('');
  const [kind, setKind] = useState<LawJudicialActKind>('order');
  const canExpedite = useLawSession().authorization?.permissions.includes('work.create') ?? false;
  const idle = item.idle;
  if (!idle) return null;
  const tag = idleTag(idle);
  const movement = movementText(idle);
  const waiting = waitingText(idle);

  async function send(act: { on: string; kind: LawJudicialActKind } | null) {
    if (saving) return;
    setSaving(true); setError(null);
    try {
      await lawSend('PUT', `/processes/${encodeURIComponent(item.cnj)}/judicial-act`, { act });
      await invalidateLaw('/processes');
      setEditing(false);
    } catch (failure) {
      setError((failure instanceof LawApiError ? failures[failure.code] : undefined) ?? 'Não foi possível salvar. Nada foi alterado.');
    } finally { setSaving(false); }
  }
  const submit = (event: FormEvent) => { event.preventDefault(); void send({ on, kind }); };

  return (
    <div className={`pd-row${editing ? ' is-editing' : ''}${canEdit ? ' is-editable' : ''}`}>
      <dt>Último ato do juiz</dt>
      <dd>
        {editing ? (
          <form className="pd-edit" aria-label="Registrar o último ato do juiz" onSubmit={submit}>
            <div className="pd-line">
              <select aria-label="Tipo do ato" value={kind} onChange={(event) => setKind(event.target.value as LawJudicialActKind)}>
                {LAW_JUDICIAL_ACT_KINDS.map((code) => <option key={code} value={code}>{LAW_JUDICIAL_ACT_LABELS[code]}</option>)}
              </select>
              <input type="date" aria-label="Data do ato" required max={todayInCourt()} value={on} onChange={(event) => setOn(event.target.value)} />
            </div>
            <p className="pd-help">Vale enquanto for mais recente que o último ato informado pelo DataJud.</p>
            {error && <p className="pd-error" role="alert">{error}</p>}
            <div className="pd-actions">
              <button type="submit" className="fs-btn act-confirm" disabled={saving}>Salvar</button>
              <button type="button" className="fs-btn act-cancel" disabled={saving} onClick={() => { setEditing(false); setError(null); }}>Cancelar</button>
              {idle.basis === 'manual' && <button type="button" className="fs-btn act-clear" disabled={saving} onClick={() => void send(null)}>Apagar registro</button>}
            </div>
          </form>
        ) : (
          <>
            <span className="pd-value">
              {tag ? <DoubleTag tone={tag.tone} fact={`Há ${tag.count}`} mark={tag.mark} /> : idle.state === 'unknown' ? <span className="pd-empty">{idleText(idle)}</span> : idleText(idle)}
              <span className="pd-help" style={{ display: 'block' }}>{idleOrigin(idle)}{movement && ` ${movement}`}</span>
              {waiting && <span className="pd-help" style={{ display: 'block' }}>{waiting.full}</span>}
              {waiting && !waiting.none && <Link className="pd-link" href={`/expedicoes/tarefas?espaco=todos&visao=expedicoes&q=${encodeURIComponent(item.cnj)}`}>Ver as expedições do processo</Link>}
              {tag && canExpedite && (waiting === null || waiting.none) && <Link className="pd-link" href={`/expedicoes/tarefas?nova=expedicao&processo=${encodeURIComponent(item.cnj)}`}>Abrir expedição para este processo</Link>}
            </span>
            {canEdit && (
              <button type="button" className="pd-pencil" aria-label="Registrar o último ato do juiz" onClick={() => {
                setOn(idle.basis === 'manual' ? idle.since ?? '' : '');
                setKind(LAW_JUDICIAL_ACT_KINDS.find((code) => idle.basis === 'manual' && LAW_JUDICIAL_ACT_LABELS[code] === idle.act) ?? 'order');
                setEditing(true);
              }}>{pencil}</button>
            )}
          </>
        )}
      </dd>
    </div>
  );
}
