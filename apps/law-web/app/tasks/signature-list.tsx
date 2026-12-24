'use client';

import { isAllSpaces, spaceBase } from '../../lib/space-scope';
import { Button, Dialog, ConfidentialityBadge, EmptyState, LoadingState } from '@fokus/ui';
import { useMemo, useState } from 'react';
import { LawApiError, lawSend } from '../../lib/law-api';
import { SignatureFields, useSignatureDefaults } from './signature-fields';
import { TaskTitle } from './task-title';
import {
  SIGNATURE_DISCLAIMER,
  signatureStageModel,
  type SignatureListSource,
} from './signature-stage-model';
import { CompletionDialog } from './completion-dialog';
import './signature-list.css';
import { formatCourtDate } from '../../lib/dates';


const failures: Record<string, string> = {
  signature_closed: 'a pendência já não está aberta',
  signer_not_eligible: 'só uma magistrada ativa da unidade conclui a assinatura',
  signature_not_found: 'a pendência não foi encontrada',
  permission_denied: 'seu perfil não permite esta ação',
  invalid_signer: 'quem foi indicado não é magistrada ativa da unidade',
};
const reason = (error: unknown) => (error instanceof LawApiError ? failures[error.code] : undefined) ?? 'não foi possível concluir';

function Settings({ base }: { base: string }) {
  const { settings, value, setValue, failed } = useSignatureDefaults(base, true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');

  async function save() {
    setSaving(true);
    setMessage('');
    try {
      await lawSend('PUT', `${base}/signature-settings`,
        { signerSubject: value.signerSubject || null, systemName: value.systemName.trim() || null });
      setMessage('Padrão salvo.');
    } catch (error) {
      setMessage(`O padrão não foi salvo: ${reason(error)}.`);
    } finally {
      setSaving(false);
    }
  }

  return (
    <details className="signature-settings">
      <summary>Padrão da etapa de assinatura</summary>
      {failed && <p role="alert">Não foi possível carregar o padrão.</p>}
      {settings && (
        <div className="signature-settings__fields">
          <SignatureFields settings={settings} value={value} disabled={saving} onChange={setValue} />
          <Button action="confirm" isDisabled={saving} onClick={() => void save()}>Salvar padrão</Button>
        </div>
      )}
      <p role="status">{message}</p>
    </details>
  );
}

/** A devolução leva o motivo para o histórico, onde quem refaz a tarefa o lê. */
function ReturnDialog({ title, saving, onCancel, onSubmit }: { title: string; saving: boolean; onCancel: () => void; onSubmit: (reason: string) => void }) {
  const [reason, setReason] = useState('');
  return (
    <Dialog placement="center" className="confirm-dialog completion-dialog law-panel" aria-label="Devolver assinatura" onDismiss={onCancel}>
      <form onSubmit={(event) => { event.preventDefault(); onSubmit(reason.trim()); }}>
        <h2>Devolver sem assinar</h2>
        <p>{title}. Na sequência da expedição, a tarefa anterior reabre com o prazo contado de agora e a assinatura volta a ser pedida quando ela terminar.</p>
        <label>O que precisa ser corrigido<textarea value={reason} maxLength={500} rows={3} onChange={(event) => setReason(event.target.value)} /></label>
        <div className="panel-actions">
          <Button action="cancel" onClick={onCancel} isDisabled={saving}>Cancelar</Button>
          <Button action="confirm" type="submit" isDisabled={saving}>Devolver</Button>
        </div>
      </form>
    </Dialog>
  );
}

export type SignatureListProps = {
  spaceId: string;
  items: readonly SignatureListSource[] | null;
  failed: boolean;
  canSign: boolean;
  canConfigure: boolean;
  onRetry: () => void;
  onSigned: () => void;
};

/** What waits for the signature of the signed-in user and, for whoever leads the unit, of every signer (REI-896). The document itself never comes here. */
export function SignatureList({ spaceId, items, failed, canSign, canConfigure, onRetry, onSigned }: SignatureListProps) {
  const base = `/workspaces/${encodeURIComponent(spaceId)}`;
  const [signing, setSigning] = useState('');
  const [message, setMessage] = useState('');
  const [numbering, setNumbering] = useState<SignatureListSource | null>(null);
  const [returning, setReturning] = useState<SignatureListSource | null>(null);
  const [registered, setRegistered] = useState<SignatureListSource[]>([]);
  const permissions = useMemo(() => ({ canComplete: canSign }), [canSign]);

  const source = useMemo(() => {
    if (!items) return null;
    const stillOpen = new Set(items.map((item) => item.id));
    const closed = registered.filter((item) => !stillOpen.has(item.id));
    return [...items, ...closed];
  }, [items, registered]);

  async function giveBack(why: string) {
    const item = returning!;
    setSigning(item.id);
    setMessage('');
    try {
      await lawSend('POST', `${isAllSpaces(spaceId) ? spaceBase(item.spaceId) : base}/signatures/${encodeURIComponent(item.id)}/return`, why ? { reason: why } : undefined);
      setMessage(`“${item.title}” foi devolvida.`);
      setReturning(null);
    } catch (error) {
      setMessage(`“${item.title}” não foi devolvida: ${reason(error)}.`);
      setReturning(null);
    } finally {
      setSigning('');
      onSigned();
    }
  }

  async function sign(item: SignatureListSource, numberSectorId?: string) {
    setSigning(item.id);
    setMessage('');
    try {
      // Com todos os espaços na lista (REI-830), a baixa vai para o espaço da própria assinatura.
      const target = isAllSpaces(spaceId) ? spaceBase(item.spaceId) : base;
      await lawSend('POST', `${target}/signatures/${encodeURIComponent(item.id)}/completion`, numberSectorId ? { numberSectorId } : undefined);
      setNumbering(null);
      const closedAt = new Date().toISOString();
      setRegistered((current) => [
        ...current.filter((entry) => entry.id !== item.id),
        {
          ...item,
          outcome: 'registered',
          closedAt,
          closedBy: 'Você (baixa sintética)',
        },
      ]);
      setMessage(`Baixa registrada em “${item.title}”. A peça permanece só no sistema de origem.`);
    } catch (error) {
      // Quem escolhe o setor só é perguntado quando a tarefa assinada também gera o número do documento.
      if (!numberSectorId && error instanceof LawApiError && error.code === 'number_sector_required') { setNumbering(item); return; }
      setMessage(`“${item.title}” não recebeu baixa: ${reason(error)}.`);
    } finally {
      setSigning('');
      onSigned();
    }
  }

  return (
    <section className="signature-area" aria-label="Assinaturas pendentes">
      <p className="task-muted">{SIGNATURE_DISCLAIMER} Dê baixa depois de assinar no sistema de origem.</p>
      <p role="status">{message}</p>
      {returning && <ReturnDialog title={returning.title} saving={Boolean(signing)} onCancel={() => setReturning(null)} onSubmit={(reason) => void giveBack(reason)} />}
      {numbering && <CompletionDialog title={numbering.title} fields={[]} saving={Boolean(signing)} problem={null}
        numbered={{ spaceId: isAllSpaces(spaceId) ? numbering.spaceId ?? spaceId : spaceId, taskId: numbering.workItemId }}
        onCancel={() => setNumbering(null)} onSubmit={(_values, sectorId) => void sign(numbering, sectorId)} />}
      {failed && (
        <div role="alert"><p>Não foi possível carregar as assinaturas.</p><Button action="retry" onClick={onRetry}>Tentar novamente</Button></div>
      )}
      {!failed && !source && <LoadingState variant="list" label="Carregando assinaturas…" count={4} />}
      {source?.length === 0 && (
        <EmptyState illustration="inbox" title="Nenhuma assinatura pendente">
          <p>Nada aguarda assinatura neste espaço.</p>
        </EmptyState>
      )}
      {source && source.length > 0 && (
        <div className="signature-scroll">
          <table className="signature-table">
            <thead>
              <tr>
                <th scope="col">Assinatura</th>
                <th scope="col">Prazo</th>
                <th scope="col">Situação</th>
                <th scope="col"><span className="visually-hidden">Ação</span></th>
              </tr>
            </thead>
            <tbody>
              {source.map((item) => {
                const model = signatureStageModel(item, permissions);
                return (
                  <tr key={item.id} data-outcome={model.outcome}>
                    <th scope="row">
                      <span className="signature-item__title"><TaskTitle title={item.title} /></span>
                      {item.expeditionTitle && <span className="task-muted"> · {item.expeditionTitle}</span>}
                      <span className="signature-item__meta task-cnj">
                        {item.cnj}
                        {item.confidentialityLevel > 0 && <ConfidentialityBadge level={item.confidentialityLevel} compact />}
                      </span>
                      <span className="signature-item__meta task-muted">
                        {item.systemName} · pedido em {formatCourtDate(item.requestedAt)}
                        {item.requestedBy ? ` por ${item.requestedBy}` : ''}
                        {item.isDesignatedSigner === false && item.signerName ? ` · para ${item.signerName} assinar` : ''}
                      </span>
                      <p className="signature-item__next" role="status">
                        <span className="signature-stage__label">Próximo passo</span>
                        {model.nextStep}
                      </p>
                      {model.blockReason && (
                        <p className="signature-item__blocked" role="status">{model.blockReason}</p>
                      )}
                      <ol className="signature-item__history" aria-label={`Histórico sintético de ${item.title}`}>
                        {model.history.map((event) => (
                          <li key={event.key}>
                            <span className="signature-stage__when">{event.atLabel}</span>
                            {' · '}
                            {event.label}
                          </li>
                        ))}
                      </ol>
                    </th>
                    <td>{item.dueAt ? formatCourtDate(item.dueAt) : 'Sem prazo'}</td>
                    <td>
                      <span className={`signature-outcome is-${model.outcome}`} aria-label={model.accessibleStatus}>
                        {model.statusLabel}
                      </span>
                    </td>
                    <td>
                      {model.canRegisterCompletion && (
                        <Button action="confirm"
                          isDisabled={Boolean(signing)}
                          aria-label={`Dar baixa em ${item.title}`}
                          onClick={() => void sign(item)}
                        >
                          Dar baixa
                        </Button>
                      )}
                      {model.canRegisterCompletion && (
                        <Button action="back" isDisabled={Boolean(signing)} aria-label={`Devolver ${item.title}`} onClick={() => setReturning(item)}>Devolver</Button>
                      )}
                      {model.outcome === 'blocked' && (
                        <span className="task-muted">Baixa bloqueada neste perfil</span>
                      )}
                      {model.outcome === 'registered' && (
                        <span className="task-muted">Baixa já registrada</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {canConfigure && !isAllSpaces(spaceId) && <Settings base={base} />}
    </section>
  );
}
