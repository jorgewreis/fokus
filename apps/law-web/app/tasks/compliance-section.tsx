'use client';

import Button from '@atlaskit/button/default/button';
import { useEffect, useState } from 'react';
import { LawApiError, lawGet, lawSend } from '../../lib/law-api';

/** REI-520: registros gerenciais de cumprimento. Não há documento processual aqui; só o controle da expedição. */
type RecipientStatus = 'pending' | 'attempted' | 'returned' | 'partial' | 'complied' | 'not_complied';
type EventKind = 'attempt' | 'return' | 'partial' | 'complied' | 'not_complied';
type Compliance = {
  closed: boolean;
  recipients: { recipientId: string; name: string; status: RecipientStatus }[];
  events: { eventId: string; recipientId: string | null; kind: EventKind | 'closure'; occurredAt: string;
    reason: string | null; observation: string | null }[];
};

const statusLabels: Record<RecipientStatus, string> = {
  pending: 'Sem movimentação', attempted: 'Tentativa registrada', returned: 'Devolvida', partial: 'Cumprimento parcial',
  complied: 'Cumprida', not_complied: 'Não cumprida',
};
const kindLabels: Record<EventKind | 'closure', string> = {
  attempt: 'Tentativa', return: 'Devolução', partial: 'Cumprimento parcial', complied: 'Cumprimento total',
  not_complied: 'Não cumprimento', closure: 'Encerramento do cumprimento',
};
const kinds: readonly EventKind[] = ['attempt', 'partial', 'complied', 'return', 'not_complied'];
const reasonRequired = (kind: EventKind) => kind === 'return' || kind === 'not_complied';

const failures: Record<string, string> = {
  recipients_pending: 'Para encerrar, todos os destinatários precisam estar cumpridos ou não cumpridos.',
  expedition_closed: 'A expedição já foi encerrada ou concluída. O cumprimento não pode mais ser alterado.',
  recipient_not_found: 'O destinatário não foi encontrado nesta expedição.',
  invalid_change: 'Confira os campos. Devolução e não cumprimento exigem motivo.',
  permission_denied: 'Seu perfil não permite registrar cumprimento.',
};

const failureMessage = (error: unknown): string =>
  (error instanceof LawApiError && failures[error.code]) || 'Não foi possível concluir. Tente novamente.';

export function CompliancePanel({ path, canChange }: { path: string; canChange: boolean }) {
  const [data, setData] = useState<Compliance | null>(null);
  const [failed, setFailed] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [version, setVersion] = useState(0);
  const [newRecipient, setNewRecipient] = useState('');
  const [recipientId, setRecipientId] = useState('');
  const [kind, setKind] = useState<EventKind>('attempt');
  const [reason, setReason] = useState('');
  const [observation, setObservation] = useState('');
  const [closureObservation, setClosureObservation] = useState('');

  useEffect(() => {
    let active = true;
    lawGet<Compliance>(`${path}/compliance`).then(
      (result) => {
        if (!active) return;
        setData(result);
        setRecipientId((current) => (result.recipients.some((item) => item.recipientId === current) ? current : result.recipients[0]?.recipientId ?? ''));
      },
      (failure) => { if (active) setFailed(failureMessage(failure)); },
    );
    return () => { active = false; };
  }, [path, version]);

  async function run(send: () => Promise<unknown>, done: () => void) {
    setSaving(true);
    setError('');
    try {
      await send();
      done();
      setVersion((current) => current + 1);
    } catch (failure) {
      setError(failureMessage(failure));
    } finally {
      setSaving(false);
    }
  }

  const name = newRecipient.trim();
  const needsReason = reasonRequired(kind);
  const open = Boolean(data) && !data?.closed && canChange;
  const ready = data?.recipients.length ? data.recipients.every((item) => item.status === 'complied' || item.status === 'not_complied') : false;

  return (
    <section aria-label="Cumprimento da expedição" className="panel-history compliance">
      <h3>Cumprimento</h3>
      {failed && <p className="panel-note">Cumprimento indisponível no momento.</p>}
      {!failed && !data && <p className="panel-note" role="status">Carregando cumprimento…</p>}
      {data && (
        <>
          {data.closed && <p className="panel-note" role="status">Cumprimento encerrado: os registros são somente leitura.</p>}
          {data.recipients.length === 0
            ? <p className="panel-note">Nenhum destinatário registrado.</p>
            : (
              <ul className="compliance-list">
                {data.recipients.map((item) => (
                  <li key={item.recipientId}>
                    <span>{item.name}</span>
                    <span className={`compliance-status compliance-status-${item.status}`}>{statusLabels[item.status]}</span>
                  </li>
                ))}
              </ul>
            )}
          {open && (
            <div className="compliance-form">
              <label>Novo destinatário
                <input value={newRecipient} maxLength={200} onChange={(event) => setNewRecipient(event.target.value)} />
              </label>
              <Button type="button" isDisabled={saving || !name} onClick={() => void run(
                () => lawSend('POST', `${path}/compliance/recipients`, { name }).then((response) => { if (!response.ok) throw new LawApiError(response.status, 'request_failed'); }),
                () => setNewRecipient(''),
              )}>Adicionar destinatário</Button>
            </div>
          )}
          {open && data.recipients.length > 0 && (
            <div className="compliance-form">
              <label>Destinatário
                <select value={recipientId} onChange={(event) => setRecipientId(event.target.value)}>
                  {data.recipients.map((item) => <option key={item.recipientId} value={item.recipientId}>{item.name}</option>)}
                </select>
              </label>
              <label>Movimentação
                <select value={kind} onChange={(event) => setKind(event.target.value as EventKind)}>
                  {kinds.map((item) => <option key={item} value={item}>{kindLabels[item]}</option>)}
                </select>
              </label>
              <label>{needsReason ? 'Motivo (obrigatório)' : 'Motivo'}
                <input value={reason} maxLength={500} onChange={(event) => setReason(event.target.value)} />
              </label>
              <label>Observações
                <input value={observation} maxLength={2000} onChange={(event) => setObservation(event.target.value)} />
              </label>
              <Button type="button" isDisabled={saving || !recipientId || (needsReason && !reason.trim())} onClick={() => void run(
                () => lawSend('POST', `${path}/compliance/recipients/${encodeURIComponent(recipientId)}/events`, {
                  kind, ...(reason.trim() ? { reason: reason.trim() } : {}), ...(observation.trim() ? { observation: observation.trim() } : {}),
                }).then((response) => { if (!response.ok) throw new LawApiError(response.status, 'request_failed'); }),
                () => { setReason(''); setObservation(''); },
              )}>Registrar movimentação</Button>
            </div>
          )}
          {open && data.recipients.length > 0 && (
            <div className="compliance-form">
              <label>Observações do encerramento
                <input value={closureObservation} maxLength={2000} onChange={(event) => setClosureObservation(event.target.value)} />
              </label>
              <Button type="button" isDisabled={saving || !ready} onClick={() => void run(
                () => lawSend('POST', `${path}/compliance/closure`, closureObservation.trim() ? { observation: closureObservation.trim() } : {})
                  .then((response) => { if (!response.ok) throw new LawApiError(response.status, 'request_failed'); }),
                () => setClosureObservation(''),
              )}>Encerrar cumprimento</Button>
              {!ready && <span className="panel-note">Exige que todos os destinatários tenham desfecho final.</span>}
            </div>
          )}
          {data.events.length > 0 && (
            <ol className="compliance-timeline">
              {data.events.map((event) => {
                const recipient = data.recipients.find((item) => item.recipientId === event.recipientId);
                return (
                  <li key={event.eventId}>
                    {kindLabels[event.kind]}
                    <span className="panel-note"> · {recipient?.name ?? 'Expedição'} · {new Date(event.occurredAt).toLocaleString('pt-BR')}</span>
                    {event.reason && <span className="panel-note"> · Motivo: {event.reason}</span>}
                    {event.observation && <span className="panel-note"> · {event.observation}</span>}
                  </li>
                );
              })}
            </ol>
          )}
        </>
      )}
      {error && <p className="panel-error" role="alert">{error}</p>}
    </section>
  );
}
