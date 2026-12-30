'use client';

import { LAW_CHARGE_CLOSE_REASON_LABELS, LAW_CHARGE_SUSPENSION_REASON_LABELS, LAW_CHARGE_SUSPENSION_REASONS, LAW_HEINOUSNESS_LABELS, LAW_SENTENCE_KIND_LABELS, LAW_SENTENCE_REGIME_LABELS, lawPenaltyText,
  type LawCharge, type LawChargeSuspensionInput, type LawChargeSuspensionReason, type LawProcessCharges, type LawProcessListItem } from '@fokus/contracts';
import { useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { formatCivilDay, todayInCourt } from '../../lib/dates';
import { LawApiError, lawSend } from '../../lib/law-api';
import { getLawQueryClient, invalidateLaw, lawQuery, lawQueryKey } from '../../lib/law-query';
import { processPrescription, useUnitCompetences } from '../../lib/unit-competences';
import { useLawSession } from '../session-context';
import { ChargeDialog } from './charge-dialog';
import { DoubleTag } from './double-tag';
import { chargeProblem, fineLine, guideLines, isConvicted, missingText, prescriptionTag, quietText, type GuideLine } from './prescription-model';
import { Modal } from './process-people-block';
import './charges.css';

type Defendant = LawProcessCharges['defendants'][number];
type Suspension = Defendant['suspensions'][number];
type Open = { kind: 'charge'; person: Defendant; charge: LawCharge | null } | { kind: 'suspension'; person: Defendant; suspension: Suspension | null };

const failures: Record<string, string> = {
  defendant_not_found: 'Esta pessoa não é mais ré neste processo. Atualize a página.', charge_not_found: 'Esta imputação não existe mais. Atualize a página.',
  suspension_not_found: 'Esta suspensão não existe mais. Atualize a página.', charge_changed: 'Outra pessoa alterou esta imputação enquanto a tela estava aberta. Feche, confira o que mudou e refaça a sua alteração.',
  competence_not_active: 'A unidade não usa mais uma competência com controle de prescrição. Atualize a página.',
  prescription_incomplete: 'Falta dado para fechar a conta: complete a imputação antes de conferir.',
  permission_denied: 'Seu perfil não permite esta alteração.',
};
const failureText = (failure: unknown): string => {
  if (!(failure instanceof LawApiError)) return 'Não foi possível salvar. Nada foi alterado.';
  if (failure.code === 'invalid_charge') return chargeProblem(failure.fields ?? []);
  return failures[failure.code] ?? 'Não foi possível salvar. Nada foi alterado.';
};

/**
 * Aba Imputações (Jorge, 28/12/2026): por réu e crime, os dados da denúncia e da sentença, com a prescrição e a multa calculadas. Os mesmos
 * dados servem à Guia. O sistema mostra a conta e avisa: quem declara a prescrição é a magistrada.
 */
export function ChargesBlock({ item, canEdit }: { item: LawProcessListItem; canEdit: boolean }) {
  const base = `/processes/${encodeURIComponent(item.cnj)}`;
  const path = `${base}/charges`;
  const { authorization } = useLawSession();
  const canReview = authorization?.permissions.includes('process.prescription.review') ?? false;
  const query = useQuery({ ...lawQuery<LawProcessCharges>(path), staleTime: 0 });
  const use = processPrescription(useUnitCompetences(), item);
  const [open, setOpen] = useState<Open | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send(method: 'POST' | 'PUT' | 'DELETE', target: string, body?: unknown) {
    if (saving) return;
    setSaving(true); setError(null);
    try {
      const saved = await (await lawSend(method, target, body)).json() as LawProcessCharges;
      getLawQueryClient().setQueryData(lawQueryKey(path), saved);
      setOpen(null);
      // A etiqueta da lista, da ficha e do painel vem da mesma conta.
      await invalidateLaw('/processes');
    } catch (failure) {
      setError(failureText(failure));
      // A lista atrás da janela passa a mostrar o que a outra pessoa gravou.
      if (failure instanceof LawApiError && failure.code === 'charge_changed') await invalidateLaw(path);
    } finally { setSaving(false); }
  }
  const show = (next: Open | null) => { setError(null); setOpen(next); };

  if (!query.data) return <p className="pd-help" role={query.isError ? 'alert' : 'status'}>{query.isError ? 'Não foi possível carregar as imputações.' : 'Carregando as imputações…'}</p>;
  const { defendants } = query.data;
  // Competência removida: o processo com imputação continua como estava, e o que não tem deixa de receber.
  const closed = (use === 'kept' || use === 'none') && !defendants.some((person) => person.charges.length > 0);
  if (closed) return <p className="pd-help">Esta unidade não usa mais uma competência com controle de prescrição. Quem já tem imputação registrada continua acompanhado.</p>;
  if (defendants.length === 0) return <p className="pd-help">Ninguém vinculado como réu, indiciado ou equivalente. Vincule a pessoa na aba Pessoas para registrar a imputação e acompanhar a prescrição.</p>;
  return (
    <>
      {error && !open && <p className="pd-error" role="alert">{error}</p>}
      {defendants.map((person) => (
        <section key={person.personId} className="pd-charges" aria-label={`Imputações de ${person.fullName}`}>
          <h3>{person.fullName}</h3>
          {!person.hasBirthDate && person.charges.length > 0 && <p className="pd-charge-warn">Sem data de nascimento no cadastro: o prazo pode cair pela metade se o réu tinha menos de 21 anos no fato ou se já tem 70.</p>}
          {person.charges.length === 0 && <p className="pd-help">Nenhuma imputação registrada.</p>}
          {person.charges.length > 0 && <ul>{person.charges.map((charge) => (
            <ChargeItem key={charge.id} cnj={item.cnj} fullName={person.fullName} charge={charge} canEdit={canEdit} canReview={canReview} saving={saving} onEdit={() => show({ kind: 'charge', person, charge })}
              onReview={() => void send('POST', `${path}/${charge.id}/review`, { fingerprint: charge.fingerprint })} />
          ))}</ul>}
          {person.suspensions.length > 0 && (
            <ul className="pd-charge-suspensions" aria-label="Suspensões do prazo">
              {person.suspensions.map((item) => (
                <li key={item.id}>
                  <span>Prazo suspenso de {formatCivilDay(item.startedOn)} {item.endedOn ? `a ${formatCivilDay(item.endedOn)}` : 'em diante'}: {LAW_CHARGE_SUSPENSION_REASON_LABELS[item.reason]}</span>
                  {canEdit && <button type="button" className="pd-link" onClick={() => show({ kind: 'suspension', person, suspension: item })}>Alterar</button>}
                </li>
              ))}
            </ul>
          )}
          {canEdit && (
            <div className="pd-actions">
              <button type="button" className="fs-btn act-create act-sm" onClick={() => show({ kind: 'charge', person, charge: null })}>Nova imputação</button>
              {person.charges.length > 0 && <button type="button" className="fs-btn act-add act-sm" onClick={() => show({ kind: 'suspension', person, suspension: null })}>Suspensão do prazo</button>}
            </div>
          )}
        </section>
      ))}
      {open?.kind === 'charge' && (
        <ChargeDialog fullName={open.person.fullName} charge={open.charge} saving={saving} error={error} onClose={() => show(null)}
          onSubmit={(input) => void (open.charge ? send('PUT', `${path}/${open.charge.id}`, { version: open.charge.version, charge: input }) : send('POST', path, { personId: open.person.personId, charge: input }))} />
      )}
      {open?.kind === 'suspension' && (
        <SuspensionDialog fullName={open.person.fullName} item={open.suspension} saving={saving} error={error} onClose={() => show(null)}
          onDelete={() => void send('DELETE', `${base}/charge-suspensions/${open.suspension!.id}`)}
          onSubmit={(suspension) => void (open.suspension ? send('PUT', `${base}/charge-suspensions/${open.suspension.id}`, suspension) : send('POST', `${base}/charge-suspensions`, { personId: open.person.personId, suspension }))} />
      )}
    </>
  );
}

function ChargeItem({ cnj, fullName, charge, canEdit, canReview, saving, onEdit, onReview }: { cnj: string; fullName: string; charge: LawCharge; canEdit: boolean; canReview: boolean; saving: boolean; onEdit: () => void; onReview: () => void }) {
  const { prescription } = charge;
  const tag = prescriptionTag(prescription);
  const fine = fineLine(charge);
  const heinous = charge.heinous ?? charge.heinousSuggested;
  const sentence = charge.sentenceKind && [
    `Sentença ${LAW_SENTENCE_KIND_LABELS[charge.sentenceKind].toLowerCase()} de ${formatCivilDay(charge.sentenceOn!)}`,
    charge.appealDecisionOn ? `acórdão de ${formatCivilDay(charge.appealDecisionOn)}` : null, charge.fineOnly ? 'só pena de multa' : charge.appliedDays !== null ? lawPenaltyText(charge.appliedDays) : null, charge.regime ? `regime ${LAW_SENTENCE_REGIME_LABELS[charge.regime].toLowerCase()}` : null,
  ].filter(Boolean).join(', ');
  return (
    <li className="pd-charge">
      <div className="pd-charge__head">
        <div><strong>{charge.title}</strong><span>{[charge.reference, charge.factOn ? `fato em ${formatCivilDay(charge.factOn)}` : null, heinous !== 'none' ? LAW_HEINOUSNESS_LABELS[heinous].toLowerCase() : null].filter(Boolean).join(' · ')}</span></div>
        {tag ? <DoubleTag tone={tag.tone} fact={`${tag.lead} ${tag.date}`} mark={tag.mark} /> : <span className="pd-chip">{charge.closeReason ? LAW_CHARGE_CLOSE_REASON_LABELS[charge.closeReason] : quietText(prescription)}</span>}
      </div>
      {!charge.closeReason && [...prescription.reasons, missingText(prescription.missing)].filter(Boolean).map((reason) => <p key={reason}>{reason.replace(/\.?$/, '.')}</p>)}
      {prescription.warnings.map((warning) => <p key={warning} className="pd-charge-warn">{warning}</p>)}
      {sentence && <p>{sentence}.</p>}
      {fine && <p>{fine}</p>}
      {prescription.steps.length > 0 && (
        <details>
          <summary>Como o prazo foi calculado</summary>
          <dl>{prescription.steps.map((step) => <div key={step.label}><dt>{step.label}</dt><dd>{step.value}</dd></div>)}</dl>
        </details>
      )}
      {isConvicted(charge) && <GuideData lines={guideLines(cnj, fullName, charge)} />}
      <div className="pd-charge__foot">
        <span className="pd-help">{charge.review === 'current' ? `Conta conferida em ${formatCivilDay(charge.reviewedOn!)}.` : charge.review === 'stale' ? `Conferida em ${formatCivilDay(charge.reviewedOn!)}, mas algo mudou depois: confira de novo.` : 'Conta ainda não conferida.'}</span>
        {canReview && charge.review !== 'current' && tag && prescription.state !== 'incomplete' && <button type="button" className="fs-btn act-mark act-sm" disabled={saving} onClick={onReview}>Conferi a conta</button>}
        {canEdit && <button type="button" className="fs-btn act-edit act-sm" aria-label={`Alterar a imputação de ${charge.title}`} onClick={onEdit}>Alterar</button>}
      </div>
    </li>
  );
}

/** Dados para a Guia (Jorge, 28/12/2026): o Law não emite documento. O servidor lança a Guia no sistema do tribunal com o que está aqui. */
function GuideData({ lines }: { lines: GuideLine[] }) {
  const [copied, setCopied] = useState<boolean | null>(null);
  const missing = lines.filter((line) => line.value === null).length;
  async function copy() {
    try { await navigator.clipboard.writeText(lines.map((line) => `${line.label}: ${line.value ?? 'não informado'}`).join('\n')); setCopied(true); } catch { setCopied(false); }
  }
  return (
    <details className="pd-guide">
      <summary>Dados para a Guia</summary>
      <p className="pd-help">O Law não emite a Guia. Use estes dados ao preenchê-la no sistema do tribunal.{missing > 0 && ` ${missing === 1 ? 'Falta 1 dado' : `Faltam ${missing} dados`}: complete em Alterar.`}</p>
      <dl>{lines.map((line) => <div key={line.label}><dt>{line.label}</dt><dd className={line.value === null ? 'pd-guide__missing' : undefined}>{line.value ?? 'Não informado'}</dd></div>)}</dl>
      <div className="pd-guide__actions">
        <button type="button" className="fs-btn act-export act-sm" onClick={() => void copy()}>Copiar os dados</button>
        <span className="pd-help" role="status">{copied === true ? 'Dados copiados.' : copied === false ? 'Não foi possível copiar. Selecione o texto acima.' : ''}</span>
      </div>
    </details>
  );
}

function SuspensionDialog({ fullName, item, saving, error, onClose, onSubmit, onDelete }: {
  fullName: string; item: Suspension | null; saving: boolean; error: string | null; onClose: () => void; onSubmit: (input: LawChargeSuspensionInput) => void; onDelete: () => void;
}) {
  const [reason, setReason] = useState<LawChargeSuspensionReason>(item?.reason ?? 'absent_defendant');
  const [startedOn, setStartedOn] = useState(item?.startedOn ?? '');
  const [endedOn, setEndedOn] = useState(item?.endedOn ?? '');
  const [removing, setRemoving] = useState(false);
  const submit = (event: FormEvent) => { event.preventDefault(); onSubmit({ reason, startedOn, endedOn: endedOn || null }); };
  return (
    <Modal title={item ? 'Alterar suspensão do prazo' : 'Suspensão do prazo'} onClose={onClose}>
      <form className="pd-modal-form" aria-label="Suspensão do prazo" onSubmit={submit}>
        <p className="pd-current">{fullName}</p>
        <label>Causa<select autoFocus value={reason} onChange={(event) => setReason(event.target.value as LawChargeSuspensionReason)}>
          {LAW_CHARGE_SUSPENSION_REASONS.map((code) => <option key={code} value={code}>{LAW_CHARGE_SUSPENSION_REASON_LABELS[code]}</option>)}</select></label>
        <div className="pd-charge-grid">
          <label>Início<input type="date" required max={todayInCourt()} value={startedOn} onChange={(event) => setStartedOn(event.target.value)} /></label>
          <label>Volta a correr em (opcional)<input type="date" min={startedOn || undefined} value={endedOn} onChange={(event) => setEndedOn(event.target.value)} /></label>
        </div>
        <p className="pd-help">{reason === 'absent_defendant' ? 'Vale para todas as imputações desta pessoa no processo. Sem data de fim, o prazo volta a correr depois do tempo do art. 109 (Súmula 415 do STJ).' : 'Vale para todas as imputações desta pessoa no processo. Sem data de fim, o prazo fica suspenso até ela ser informada.'}</p>
        {removing && <p className="pd-charge-warn" role="alert">Apagar a suspensão refaz a conta de todas as imputações desta pessoa. O registro fica na auditoria.</p>}
        {error && <p className="pd-error" role="alert">{error}</p>}
        <div className="pd-modal-actions">
          {item && (removing ? <button type="button" className="fs-btn act-delete" disabled={saving} onClick={onDelete}>Confirmar e apagar</button>
            : <button type="button" className="fs-btn act-delete" disabled={saving} onClick={() => setRemoving(true)}>Apagar</button>)}
          <button type="button" className="fs-btn act-cancel" disabled={saving} onClick={onClose}>Cancelar</button>
          <button type="submit" className="fs-btn act-confirm" disabled={saving}>Salvar</button>
        </div>
      </form>
    </Modal>
  );
}
