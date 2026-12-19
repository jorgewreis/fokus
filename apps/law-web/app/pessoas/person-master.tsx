'use client';

import {
  LAW_CONTACT_SOURCES, LAW_CONTACT_SOURCE_LABELS,
  type LawContactSource, type LawPersonDetail, type LawPersonDocument, type LawPersonDuplicate, type LawPersonMerge,
} from '@fokus/contracts';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Button, LoadingState } from '@fokus/ui';
import { LawApiError, lawSend } from '../../lib/law-api';
import { formatCourtDate } from '../../lib/dates';
import { lawQuery } from '../../lib/law-query';
import { documentLabels, formatDocumentNumber } from './person-format';
import type { ProvenanceDraft } from './person-form-model';
import { duplicateReasonsText, mergeFailures, mergeMovedText, mergeReasonProblem, provenanceText } from './person-master-model';

/**
 * Pessoa mestre (REI-842): revelação auditada do documento, sinal de duplicata com unificação manual, histórico das
 * unificações com desfazer e a procedência de cada contato.
 */

const failureOf = (failure: unknown, fallback: string) =>
  (failure instanceof LawApiError ? mergeFailures[failure.code] : undefined) ?? fallback;

/** Mostra o documento inteiro só a quem tem person.document.reveal, um clique por vez; cada clique fica na auditoria. */
export function RevealDocuments({ personId }: { personId: string }) {
  const [shown, setShown] = useState<LawPersonDocument[] | null>(null);
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle');
  async function reveal() {
    setState('busy');
    try {
      const response = await lawSend('POST', `/people/${encodeURIComponent(personId)}/documents/reveal`);
      setShown(((await response.json()) as { documents: LawPersonDocument[] }).documents);
      setState('idle');
    } catch {
      setState('failed');
    }
  }
  if (shown) {
    return (
      <div className="people-master__revealed" role="status">
        <ul>{shown.map((document, index) => (
          <li key={index}><strong>{documentLabels[document.type]}</strong> {formatDocumentNumber(document.type, document.number)}{document.issuer ? ` · ${document.issuer}` : ''}</li>
        ))}</ul>
        <Button appearance="subtle" onClick={() => setShown(null)}>Ocultar</Button>
      </div>
    );
  }
  return (
    <div className="people-master__reveal">
      <Button appearance="subtle" onClick={() => void reveal()} isDisabled={state === 'busy'}>Revelar documentos</Button>
      <p className="panel-note">Os números aparecem mascarados. Revelar fica registrado na auditoria da unidade.</p>
      {state === 'failed' && <p className="panel-error" role="alert">Não foi possível revelar os documentos agora.</p>}
    </div>
  );
}

/** Campos de procedência do contato no mini formulário de cada lista. */
export function ProvenanceFields({ value, today, onChange }: {
  value: Partial<ProvenanceDraft>;
  today: string;
  onChange: (patch: Partial<ProvenanceDraft>) => void;
}) {
  return (
    <div className="people-form__row people-form__row--provenance">
      <label>Procedência
        <select value={value.source ?? ''} onChange={(event) => onChange({ source: event.target.value as LawContactSource | '' })}>
          <option value="">Não informada</option>
          {LAW_CONTACT_SOURCES.map((source) => <option key={source} value={source}>{LAW_CONTACT_SOURCE_LABELS[source]}</option>)}
        </select>
      </label>
      <label>Informado por
        <input type="text" value={value.informedBy ?? ''} maxLength={120} placeholder="Quem passou o dado" onChange={(event) => onChange({ informedBy: event.target.value })} />
      </label>
      <label>Informado em
        <input type="date" value={value.informedAt ?? ''} max={today} onChange={(event) => onChange({ informedAt: event.target.value })} />
      </label>
    </div>
  );
}

/** Linha de procedência na lista, com o selo de conferido. */
export function ProvenanceTag({ value }: { value: Partial<ProvenanceDraft> }) {
  const text = provenanceText(value);
  if (!text) return null;
  return <span className={`people-master__provenance${value.verifiedAt ? ' people-master__provenance--verified' : ''}`}> · {text}</span>;
}

/**
 * Possíveis duplicatas da ficha aberta, só como aviso: o cadastro não é bloqueado. Com person.merge, cada uma pode ser
 * unificada nesta ficha, que fica; a outra sai, e tudo o que ela tinha vem para cá.
 */
export function DuplicatesNotice({ person, canMerge, onChanged }: { person: LawPersonDetail; canMerge: boolean; onChanged: () => void }) {
  const duplicates = useQuery({ ...lawQuery<{ duplicates: LawPersonDuplicate[] }>(`/people/${encodeURIComponent(person.id)}/duplicates`), gcTime: 0 });
  const [merging, setMerging] = useState<LawPersonDuplicate | null>(null);
  const [reason, setReason] = useState('');
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const list = duplicates.data?.duplicates ?? [];
  if (!duplicates.isSuccess || list.length === 0) return null;
  const reasonProblem = mergeReasonProblem(reason);

  async function merge() {
    if (!merging) return;
    setTried(true);
    if (reasonProblem) return;
    setBusy(true);
    setProblem(null);
    try {
      await lawSend('POST', `/people/${encodeURIComponent(person.id)}/merge`, { absorbedId: merging.id, reason: reason.trim() });
      setMerging(null);
      onChanged();
    } catch (failure) {
      setProblem(failureOf(failure, 'Não foi possível unificar. Tente de novo.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="people-form__section people-master__duplicates" aria-label="Possíveis duplicatas">
      <h3>Possíveis duplicatas</h3>
      <p className="panel-note">Contatos parecidos com este na unidade. Confira antes de cadastrar de novo; unificar junta as duas fichas nesta.</p>
      <ul>
        {list.map((candidate) => (
          <li key={candidate.id}>
            <strong>{candidate.fullName}</strong>
            {candidate.birthDate ? <span> · {candidate.birthDate.split('-').reverse().join('/')}</span> : null}
            {candidate.document ? <span> · {documentLabels[candidate.document.type]} {candidate.document.masked}</span> : null}
            <span className="people-master__reason"> — {duplicateReasonsText(candidate.reasons)}</span>
            {canMerge && merging?.id !== candidate.id && (
              <Button appearance="subtle" onClick={() => { setMerging(candidate); setReason(''); setTried(false); setProblem(null); }}>Unificar nesta ficha</Button>
            )}
          </li>
        ))}
      </ul>
      {merging && (
        <div className="people-master__merge" role="group" aria-label={`Unificar ${merging.fullName}`}>
          <p>{merging.fullName} sairá do cadastro. Documentos, contatos, vínculos e processos que esta ficha não tem passam para ela. A unificação pode ser desfeita.</p>
          <label>Motivo
            <textarea value={reason} maxLength={500} rows={2} aria-invalid={tried && reasonProblem ? true : undefined}
              placeholder="Por que são a mesma pessoa (por exemplo, o mesmo RG nos autos)" onChange={(event) => setReason(event.target.value)} />
          </label>
          {tried && reasonProblem && <p className="panel-error">{reasonProblem}</p>}
          {problem && <p className="panel-error" role="alert">{problem}</p>}
          <div className="panel-actions">
            <Button appearance="subtle" onClick={() => setMerging(null)} isDisabled={busy}>Cancelar</Button>
            <Button appearance="primary" onClick={() => void merge()} isDisabled={busy}>Confirmar unificação</Button>
          </div>
        </div>
      )}
    </section>
  );
}

/** Unificações em que esta ficha ficou, com o que veio de cada uma e o desfazer. */
export function MergeHistory({ personId, onChanged }: { personId: string; onChanged: () => void }) {
  const merges = useQuery({ ...lawQuery<{ merges: LawPersonMerge[] }>(`/people/${encodeURIComponent(personId)}/merges`), gcTime: 0 });
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  if (merges.isPending) return <LoadingState variant="lines" label="Carregando as unificações…" count={2} />;
  const list = merges.data?.merges ?? [];
  if (list.length === 0) return null;

  async function undo(merge: LawPersonMerge) {
    setBusy(merge.id);
    setProblem(null);
    try {
      await lawSend('POST', `/people/merges/${encodeURIComponent(merge.id)}/undo`);
      onChanged();
    } catch (failure) {
      setProblem(failureOf(failure, 'Não foi possível desfazer a unificação. Tente de novo.'));
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="people-form__section people-master__history" aria-label="Unificações">
      <h3>Unificações</h3>
      <ul>
        {list.map((merge) => (
          <li key={merge.id}>
            <strong>{merge.absorbedName}</strong> em {formatCourtDate(merge.mergedAt)}: {mergeMovedText(merge.moved)}.
            <span className="people-master__reason"> Motivo: {merge.reason}</span>
            {merge.undoneAt
              ? <span className="panel-note"> Desfeita em {formatCourtDate(merge.undoneAt)}.</span>
              : <Button appearance="subtle" onClick={() => void undo(merge)} isDisabled={busy !== null}>Desfazer</Button>}
          </li>
        ))}
      </ul>
      {problem && <p className="panel-error" role="alert">{problem}</p>}
    </section>
  );
}
