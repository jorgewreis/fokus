'use client';

import { LAW_CUSTODY_SIGNAL_LABELS, type LawProcessListItem } from '@fokus/contracts';
import { useEffect, useRef, useState } from 'react';
import { LawApiError, lawSend } from '../../lib/law-api';
import { invalidateLaw } from '../../lib/law-query';
import { useLawSession } from '../session-context';
import { CUSTODY_SIGNAL_ACTIONS, custodySignalText } from './custody-signal-model';
import { DoubleTag } from './double-tag';

const CHANGED = 'O andamento mudou desde que a ficha foi aberta.';
type Focus = 'confirm' | 'open' | 'notice';

/**
 * Linha da ficha que só existe quando o andamento indica prisão ou soltura sem registro. Quem decide é a pessoa: registrar ou dizer que não há o
 * quê. Depois de conferida, a linha fica com o resultado até a ficha fechar: sem ela, o foco e a resposta se perderiam.
 */
export function CustodySignalRow({ item, canEdit, onOpenPeople }: { item: LawProcessListItem; canEdit: boolean; onOpenPeople: () => void }) {
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [focus, setFocus] = useState<Focus | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const readsPeople = useLawSession().authorization?.permissions.includes('person.read') ?? false;
  // Cada passo troca os botões de lugar: o foco vai para o que tomou o lugar do que foi acionado.
  useEffect(() => { if (focus) root.current?.querySelector<HTMLElement>(`[data-focus="${focus}"]`)?.focus(); }, [focus, confirming, notice]);
  const signal = item.custodySignal;
  if (!signal && !notice) return null;

  async function review() {
    if (saving || !signal) return;
    setSaving(true); setError(null);
    try {
      await lawSend('PUT', `/processes/${encodeURIComponent(item.cnj)}/custody-signal/review`, { kind: signal.kind, key: signal.key });
      setNotice('Conferência registrada. O aviso volta se o DataJud informar outro andamento.'); setConfirming(false); setFocus('notice');
      await invalidateLaw('/processes');
    } catch (failure) {
      if (failure instanceof LawApiError && failure.code === 'custody_signal_changed') {
        setNotice(CHANGED); setConfirming(false); setFocus('notice');
        await invalidateLaw('/processes');
      } else setError(failure instanceof LawApiError && failure.code === 'permission_denied' ? 'Seu perfil não permite conferir a situação dos réus.' : 'Não foi possível salvar. Nada foi alterado.');
    } finally { setSaving(false); }
  }

  const actions = signal && CUSTODY_SIGNAL_ACTIONS[signal.kind];
  return (
    <div ref={root} className={`pd-row${confirming ? ' is-editing' : ''}`}>
      <dt>Situação prisional</dt>
      <dd>
        <span className="pd-value">
          {notice && <span className="pd-help" role="status" tabIndex={-1} data-focus="notice" style={{ display: 'block' }}>{notice}</span>}
          {signal && actions && (!notice || notice === CHANGED) && <>
            <DoubleTag tone="late" fact={LAW_CUSTODY_SIGNAL_LABELS[signal.kind]} mark="conferir" />
            <span className="pd-help" style={{ display: 'block', marginTop: 4 }}>{custodySignalText(signal)}</span>
            {canEdit && readsPeople && !confirming && <span className="pd-inline" style={{ gap: '4px 16px', marginTop: 4 }}>
              <button type="button" className="pd-link" onClick={onOpenPeople}>{actions.register}</button>
              <button type="button" className="pd-link" data-focus="open" onClick={() => { setError(null); setNotice(null); setConfirming(true); setFocus('confirm'); }}>{actions.none}</button>
            </span>}
            {confirming && <span className="pd-edit" style={{ marginTop: 8, gridTemplateColumns: 'minmax(0, 1fr)' }} role="group" aria-label={actions.none} tabIndex={-1} data-focus="confirm">
              <span className="pd-help">{actions.help}</span>
              {error && <span className="pd-error" role="alert">{error}</span>}
              <span className="pd-actions">
                <button type="button" className="fs-btn act-confirm" disabled={saving} onClick={() => void review()}>Confirmar</button>
                <button type="button" className="fs-btn act-cancel" disabled={saving} onClick={() => { setConfirming(false); setFocus('open'); }}>Cancelar</button>
              </span>
            </span>}
          </>}
        </span>
      </dd>
    </div>
  );
}
