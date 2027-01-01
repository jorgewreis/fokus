'use client';

import { LAW_CUSTODY_SIGNAL_LABELS, type LawProcessListItem } from '@fokus/contracts';
import { useState } from 'react';
import { LawApiError, lawSend } from '../../lib/law-api';
import { invalidateLaw } from '../../lib/law-query';
import { useLawSession } from '../session-context';
import { CUSTODY_SIGNAL_ACTIONS, custodySignalText } from './custody-signal-model';
import { DoubleTag } from './double-tag';

const failures: Record<string, string> = {
  custody_signal_changed: 'O andamento mudou desde que a ficha foi aberta. Confira o novo.',
  permission_denied: 'Seu perfil não permite conferir a situação dos réus.',
};

/** Linha da ficha que só existe quando o andamento indica prisão ou soltura sem registro. Quem decide é a pessoa: registrar ou dizer que não há o quê. */
export function CustodySignalRow({ item, canEdit, onOpenPeople }: { item: LawProcessListItem; canEdit: boolean; onOpenPeople: () => void }) {
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const readsPeople = useLawSession().authorization?.permissions.includes('person.read') ?? false;
  const signal = item.custodySignal;
  if (!signal) return null;
  const actions = CUSTODY_SIGNAL_ACTIONS[signal.kind];

  async function review() {
    if (saving || !signal) return;
    setSaving(true); setError(null);
    try {
      await lawSend('PUT', `/processes/${encodeURIComponent(item.cnj)}/custody-signal/review`, { kind: signal.kind, key: signal.key });
      await invalidateLaw('/processes');
      setConfirming(false);
    } catch (failure) {
      setError((failure instanceof LawApiError ? failures[failure.code] : undefined) ?? 'Não foi possível salvar. Nada foi alterado.');
      if (failure instanceof LawApiError && failure.code === 'custody_signal_changed') await invalidateLaw('/processes');
    } finally { setSaving(false); }
  }

  return (
    <div className={`pd-row${confirming ? ' is-editing' : ''}`}>
      <dt>Situação prisional</dt>
      <dd>
        <span className="pd-value">
          <DoubleTag tone="late" fact={LAW_CUSTODY_SIGNAL_LABELS[signal.kind]} mark="conferir" />
          <span className="pd-help" style={{ display: 'block', marginTop: 4 }}>{custodySignalText(signal)}</span>
          {canEdit && readsPeople && !confirming && <span className="pd-inline" style={{ gap: '4px 16px', marginTop: 4 }}>
            <button type="button" className="pd-link" onClick={onOpenPeople}>{actions.register}</button>
            <button type="button" className="pd-link" onClick={() => { setError(null); setConfirming(true); }}>{actions.none}</button>
          </span>}
          {confirming && <span className="pd-edit" style={{ marginTop: 8, gridTemplateColumns: 'minmax(0, 1fr)' }} role="group" aria-label={actions.none}>
            <span className="pd-help">{actions.help}</span>
            {error && <span className="pd-error" role="alert">{error}</span>}
            <span className="pd-actions">
              <button type="button" className="fs-btn act-confirm" disabled={saving} onClick={() => void review()}>Confirmar</button>
              <button type="button" className="fs-btn act-cancel" disabled={saving} onClick={() => setConfirming(false)}>Cancelar</button>
            </span>
          </span>}
        </span>
      </dd>
    </div>
  );
}
