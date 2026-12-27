'use client';

import { LAW_CUSTODY_END_REASONS, LAW_CUSTODY_END_REASON_LABELS, LAW_CUSTODY_TYPES, LAW_CUSTODY_TYPE_LABELS, type LawCustody, type LawCustodyEndReason, type LawCustodyType,
  type LawPersonCustodies } from '@fokus/contracts';
import { useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { formatCivilDay, todayInCourt } from '../../lib/dates';
import { LawApiError, lawSend } from '../../lib/law-api';
import { getLawQueryClient, invalidateLaw, lawQuery, lawQueryKey } from '../../lib/law-query';
import { Modal } from './process-people-block';
import './custody-dialog.css';

const failures: Record<string, string> = {
  custody_already_active: 'Já há uma prisão ativa deste réu por este processo.',
  invalid_custody_date: 'Confira as datas: nenhuma pode ser futura, e a última decisão e a soltura não podem ser anteriores à prisão.',
  invalid_custody_origin: 'Informe a Vara ou o juízo que mantém a prisão.',
  custody_not_found: 'Esta prisão já foi encerrada ou pertence a outro processo. Atualize a página.',
  custody_requires_natural_person: 'Só pessoa física pode estar presa.',
  defendant_not_found: 'Esta pessoa não é mais ré neste processo. Atualize a página.',
  permission_denied: 'Seu perfil não permite alterar a situação do réu.',
};
const failureText = (failure: unknown) => (failure instanceof LawApiError ? failures[failure.code] : undefined) ?? 'Não foi possível salvar. Nada foi alterado.';

type Editing = { kind: 'new'; origin: 'process' | 'external' } | { kind: 'edit' | 'end'; custody: LawCustody };
const titleOf = (item: LawCustody) => (item.origin === 'process' ? 'Por este processo' : item.origin === 'other_process' ? `Pelo processo ${item.cnj}` : `Por ${item.externalCourt}`);

/**
 * Situação prisional do réu (Jorge, 26/12/2026): o status "Réu preso" é da pessoa; neste processo ela está presa ou solta. O sistema
 * tira do que é registrado aqui as prioridades do processo e a lista de réus presos.
 */
export function CustodyDialog({ path, canEdit, onClose, onChanged }: { path: string; canEdit: boolean; onClose: () => void; onChanged: () => Promise<void> }) {
  const query = useQuery({ ...lawQuery<LawPersonCustodies>(path), staleTime: 0 });
  const [editing, setEditing] = useState<Editing | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const data = query.data;

  async function send(method: 'POST' | 'PATCH', target: string, body: unknown) {
    if (saving) return;
    setSaving(true); setError(null);
    try {
      const saved = await (await lawSend(method, target, body)).json() as LawPersonCustodies;
      getLawQueryClient().setQueryData(lawQueryKey(path), saved);
      setEditing(null);
      await Promise.all([onChanged(), invalidateLaw('/control-lists'), invalidateLaw('/people')]);
    } catch (failure) { setError(failureText(failure)); } finally { setSaving(false); }
  }
  const start = (next: Editing | null) => { setError(null); setEditing(next); };

  return (
    <Modal title="Situação prisional" onClose={onClose}>
      {!data ? <p className="pd-help" role={query.isError ? 'alert' : 'status'}>{query.isError ? 'Não foi possível carregar a situação do réu.' : 'Carregando a situação do réu…'}</p> : <>
        <p className="pd-current">{data.fullName}</p>
        <p className="pd-custody-status">
          <span className="pd-chip">{data.detained ? 'Réu preso' : 'Sem prisão ativa'}</span>
          <span className="pd-chip">{data.situation === 'detained' ? 'Preso neste processo' : 'Solto neste processo'}</span>
        </p>
        {editing ? <CustodyForm key={editing.kind} editing={editing} saving={saving} error={error} onCancel={() => start(null)}
          onSubmit={(body) => void (editing.kind === 'new' ? send('POST', path, body) : editing.kind === 'end' ? send('POST', `${path}/${editing.custody.id}/end`, body) : send('PATCH', `${path}/${editing.custody.id}`, body))} />
          : <CustodyList data={data} canEdit={canEdit} saving={saving} error={error} onStart={start} onClose={onClose}
            onCheck={(item) => void send('PATCH', `${path}/${item.id}`, { checkedOn: todayInCourt() })} />}
      </>}
    </Modal>
  );
}

function CustodyList({ data, canEdit, saving, error, onStart, onCheck, onClose }: {
  data: LawPersonCustodies; canEdit: boolean; saving: boolean; error: string | null; onStart: (next: Editing) => void; onCheck: (item: LawCustody) => void; onClose: () => void;
}) {
  const active = data.custodies.filter((item) => !item.endedOn);
  const past = data.custodies.filter((item) => item.endedOn);
  return (
    <>
      {active.length > 0 && (
        <ul className="pd-custody-list" aria-label="Prisões ativas">
          {active.map((item) => (
            <li key={item.id}>
              <strong>{titleOf(item)}</strong>
              <span>{LAW_CUSTODY_TYPE_LABELS[item.type]} desde {formatCivilDay(item.startedOn)}{item.facility ? `, ${item.facility}` : ''}</span>
              {item.origin !== 'external' && item.reviewBaseOn !== item.startedOn && <span>Última decisão em {formatCivilDay(item.reviewBaseOn)}</span>}
              {item.origin === 'external' && <span>{item.externalProcess ? `Processo ${item.externalProcess}. ` : ''}Conferida em {item.checkedOn ? formatCivilDay(item.checkedOn) : 'data não informada'}</span>}
              {canEdit && item.origin !== 'other_process' && (
                <div className="pd-custody-actions">
                  <button type="button" className="fs-btn act-confirm act-sm" onClick={() => onStart({ kind: 'end', custody: item })}>Registrar fim da prisão</button>
                  <button type="button" className="fs-btn act-edit act-sm" onClick={() => onStart({ kind: 'edit', custody: item })}>Alterar dados</button>
                  {item.origin === 'external' && <button type="button" className="fs-btn act-mark act-sm" disabled={saving} onClick={() => onCheck(item)}>Conferi hoje: continua preso</button>}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {data.restrictedActive && <p className="pd-help">Há prisão ativa por outro processo, que o seu perfil não pode abrir.</p>}
      {past.length > 0 && (
        <details className="pd-custody-past">
          <summary>Prisões encerradas ({past.length})</summary>
          <ul>{past.map((item) => <li key={item.id}>{titleOf(item)}: de {formatCivilDay(item.startedOn)} a {formatCivilDay(item.endedOn!)}, {LAW_CUSTODY_END_REASON_LABELS[item.endReason!].toLowerCase()}</li>)}</ul>
        </details>
      )}
      {active.length === 0 && !data.restrictedActive && <p className="pd-help">Nenhuma prisão ativa registrada.</p>}
      {error && <p className="pd-error" role="alert">{error}</p>}
      <div className="pd-modal-actions pd-custody-actions">
        {canEdit && data.situation === 'released' && <button type="button" className="fs-btn act-create" onClick={() => onStart({ kind: 'new', origin: 'process' })}>Registrar prisão</button>}
        {canEdit && <button type="button" className="fs-btn act-add" onClick={() => onStart({ kind: 'new', origin: 'external' })}>Prisão por outra Vara</button>}
        <button type="button" className="fs-btn act-cancel" onClick={onClose}>Fechar</button>
      </div>
    </>
  );
}

function CustodyForm({ editing, saving, error, onSubmit, onCancel }: { editing: Editing; saving: boolean; error: string | null; onSubmit: (body: Record<string, unknown>) => void; onCancel: () => void }) {
  const today = todayInCourt();
  const item = editing.kind === 'new' ? null : editing.custody;
  const external = editing.kind === 'new' ? editing.origin === 'external' : item!.origin === 'external';
  const [type, setType] = useState<LawCustodyType>(item?.type ?? 'preventive');
  const [startedOn, setStartedOn] = useState(item?.startedOn ?? today);
  const [reviewBaseOn, setReviewBaseOn] = useState(item && item.reviewBaseOn !== item.startedOn ? item.reviewBaseOn : '');
  const [facility, setFacility] = useState(item?.facility ?? '');
  const [court, setCourt] = useState(item?.externalCourt ?? '');
  const [process, setProcess] = useState(item?.externalProcess ?? '');
  const [endedOn, setEndedOn] = useState(today);
  const [reason, setReason] = useState<LawCustodyEndReason>('release');
  const text = (value: string) => value.trim() || null;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (editing.kind === 'end') { onSubmit({ endedOn, reason }); return; }
    const details = { type, startedOn, facility: text(facility), ...(external ? { externalCourt: text(court), externalProcess: text(process) } : { reviewBaseOn: reviewBaseOn || (editing.kind === 'new' ? null : startedOn) }) };
    onSubmit(editing.kind === 'new' ? { origin: editing.origin, ...details } : details);
  }
  const label = editing.kind === 'end' ? 'Registrar fim da prisão' : editing.kind === 'edit' ? 'Alterar dados da prisão' : external ? 'Prisão por outra Vara' : 'Registrar prisão por este processo';
  return (
    <form className="pd-modal-form" aria-label={label} onSubmit={submit}>
      <p className="pd-help">{editing.kind === 'end' ? `${titleOf(editing.custody)}. O registro continua no histórico.` : external
        ? 'O Law não recebe notícia da soltura em outra Vara. Confira de tempos em tempos e registre a data da conferência.' : label}</p>
      {editing.kind === 'end' ? (
        <div className="pd-modal-row pd-modal-row--even">
          <label>Data<input type="date" required autoFocus min={editing.custody.startedOn} max={today} value={endedOn} onChange={(event) => setEndedOn(event.target.value)} /></label>
          <label>Motivo<select value={reason} onChange={(event) => setReason(event.target.value as LawCustodyEndReason)}>{LAW_CUSTODY_END_REASONS.map((code) => <option key={code} value={code}>{LAW_CUSTODY_END_REASON_LABELS[code]}</option>)}</select></label>
        </div>
      ) : <>
        {external && <label>Vara ou juízo<input type="text" required autoFocus maxLength={160} value={court} onChange={(event) => setCourt(event.target.value)} /></label>}
        {external && <label>Número do processo (opcional)<input type="text" maxLength={40} value={process} onChange={(event) => setProcess(event.target.value)} /></label>}
        <label>Tipo de prisão<select autoFocus={!external} value={type} onChange={(event) => setType(event.target.value as LawCustodyType)}>{LAW_CUSTODY_TYPES.map((code) => <option key={code} value={code}>{LAW_CUSTODY_TYPE_LABELS[code]}</option>)}</select></label>
        <div className="pd-modal-row pd-modal-row--even">
          <label>Data da prisão<input type="date" required max={today} value={startedOn} onChange={(event) => setStartedOn(event.target.value)} /></label>
          {!external && <label>Última decisão (opcional)<input type="date" min={startedOn} max={today} value={reviewBaseOn} onChange={(event) => setReviewBaseOn(event.target.value)} /></label>}
        </div>
        <label>Unidade prisional (opcional)<input type="text" maxLength={160} value={facility} onChange={(event) => setFacility(event.target.value)} /></label>
        {!external && type === 'preventive' && <p className="pd-help">A revisão é contada da última decisão que decretou ou manteve a prisão. Sem ela, da data da prisão.</p>}
      </>}
      {error && <p className="pd-error" role="alert">{error}</p>}
      <div className="pd-modal-actions">
        <button type="button" className="fs-btn act-cancel" disabled={saving} onClick={onCancel}>Voltar</button>
        <button type="submit" className="fs-btn act-confirm" disabled={saving}>Salvar</button>
      </div>
    </form>
  );
}
