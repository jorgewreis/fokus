'use client';

import { LAW_CUSTODY_DECISION_KINDS, LAW_CUSTODY_EVENT_LABELS, LAW_CUSTODY_EVENT_TYPES, LAW_CUSTODY_REVIEW_RESTART, LAW_CUSTODY_END_REASONS, LAW_CUSTODY_END_REASON_LABELS, LAW_CUSTODY_TYPES, LAW_CUSTODY_TYPE_LABELS, type LawCustody, type LawCustodyDecisionKind, type LawCustodyEndReason, type LawCustodyEvent, type LawProcessActs, type LawCustodyType,
  type LawPersonCustodies } from '@fokus/contracts';
import { useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { addDays, daysBetween, formatCivilDay, todayInCourt } from '../../lib/dates';
import { LawApiError, lawSend } from '../../lib/law-api';
import { getLawQueryClient, invalidateLaw, lawQuery, lawQueryKey } from '../../lib/law-query';
import { actDay, actReason, actsNote } from './process-acts-model';
import { Modal } from './process-people-block';
import './custody-dialog.css';

const failures: Record<string, string> = {
  custody_already_active: 'Já há uma prisão ativa deste réu por este processo.',
  invalid_custody_date: 'Confira as datas: nenhuma pode ser futura, e nenhuma decisão, nem a soltura, pode ser anterior à prisão.',
  invalid_custody_origin: 'Informe a Vara ou o juízo que mantém a prisão.',
  custody_not_found: 'Esta prisão já foi encerrada ou pertence a outro processo. Atualize a página.',
  custody_requires_natural_person: 'Só pessoa física pode estar presa.',
  defendant_not_found: 'Esta pessoa não é mais ré neste processo. Atualize a página.',
  invalid_custody_decision: 'Confira a decisão: a transferência precisa da unidade prisional, e o que a tarefa de revisão registrou não se exclui por aqui.',
  custody_decision_repeated: 'Esta decisão já está registrada nesse dia.',
  custody_act_unavailable: 'O ato escolhido mudou na última consulta ao DataJud. Escolha de novo.',
  permission_denied: 'Seu perfil não permite alterar a situação do réu.',
};
const failureText = (failure: unknown) => (failure instanceof LawApiError ? failures[failure.code] : undefined) ?? 'Não foi possível salvar. Nada foi alterado.';

type Editing = { kind: 'new'; origin: 'process' | 'external' } | { kind: 'edit' | 'end' | 'decide'; custody: LawCustody } | { kind: 'remove'; custody: LawCustody; event: LawCustodyEvent };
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

  async function send(method: 'POST' | 'PATCH' | 'DELETE', target: string, body?: unknown) {
    if (saving) return;
    setSaving(true); setError(null);
    try {
      const saved = await (await lawSend(method, target, body)).json() as LawPersonCustodies;
      getLawQueryClient().setQueryData(lawQueryKey(path), saved);
      setEditing(null);
      await Promise.all([onChanged(), invalidateLaw('/processes?'), invalidateLaw('/processes/summary'), invalidateLaw('/control-lists'), invalidateLaw('/people')]);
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
        {editing?.kind === 'decide' ? <DecisionForm custody={editing.custody} actsPath={`${path.split('/people/')[0]}/acts`} reviewDays={data.reviewDays} saving={saving} error={error} onCancel={() => start(null)}
          onSubmit={(body) => void send('POST', `${path}/${editing.custody.id}/decisions`, body)} />
          : editing?.kind === 'remove' ? <div className="pd-modal-form" role="group" aria-label="Excluir decisão">
            <p className="pd-help">Excluir “{eventName(editing.event)}”, de {formatCivilDay(editing.event.on)}? O tipo da prisão e a próxima revisão são recalculados. A exclusão fica na Auditoria.</p>
            {error && <p className="pd-error" role="alert">{error}</p>}
            <div className="pd-modal-actions"><button type="button" className="fs-btn act-cancel" disabled={saving} onClick={() => start(null)}>Voltar</button>
              <button type="button" className="fs-btn act-delete" disabled={saving} onClick={() => void send('DELETE', `${path}/${editing.custody.id}/decisions/${editing.event.id}`)}>Excluir decisão</button></div>
          </div>
          : editing ? <CustodyForm key={editing.kind} editing={editing} saving={saving} error={error} onCancel={() => start(null)}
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
              {item.origin === 'external'
                ? <span>{LAW_CUSTODY_TYPE_LABELS[item.type]} desde {formatCivilDay(item.startedOn)}{item.facility ? `, ${item.facility}` : ''}</span>
                : <Timeline item={item} reviewDays={data.reviewDays} onRemove={canEdit && item.origin === 'process' ? (event) => onStart({ kind: 'remove', custody: item, event }) : undefined} />}
              {item.origin === 'external' && <span>{item.externalProcess ? `Processo ${item.externalProcess}. ` : ''}Conferida em {item.checkedOn ? formatCivilDay(item.checkedOn) : 'data não informada'}</span>}
              {canEdit && item.origin !== 'other_process' && (
                <div className="pd-custody-actions">
                  {item.origin === 'process' && <button type="button" className="fs-btn act-create act-sm" onClick={() => onStart({ kind: 'decide', custody: item })}>Registrar decisão</button>}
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
          <ul>{past.map((item) => <li key={item.id}>{titleOf(item)}: de {formatCivilDay(item.startedOn)} a {formatCivilDay(item.endedOn!)}, {LAW_CUSTODY_END_REASON_LABELS[item.endReason!].toLowerCase()}{item.events.length > 1 && <Timeline item={item} reviewDays={null} />}</li>)}</ul>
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

const eventName = (event: LawCustodyEvent) => (event.kind === 'start' ? LAW_CUSTODY_TYPE_LABELS[event.type!] : LAW_CUSTODY_EVENT_LABELS[event.kind]);

/** O caminho da prisão, do início à próxima revisão (Jorge, 31/12/2026). Cada decisão é uma linha, e a revisão nova não apaga a anterior. */
function Timeline({ item, reviewDays, onRemove }: { item: LawCustody; reviewDays: number | null; onRemove?: (event: LawCustodyEvent) => void }) {
  const today = todayInCourt();
  const days = daysBetween(item.startedOn, item.endedOn ?? today);
  const next = !item.endedOn && item.type === 'preventive' && reviewDays !== null ? addDays(item.reviewBaseOn, reviewDays) : null;
  return (
    <>
      {!item.endedOn && (
        <dl className="pd-custody-numbers">
          <div><dt>Tempo de prisão</dt><dd>{days} {days === 1 ? 'dia' : 'dias'}</dd></div>
          <div><dt>Próxima revisão</dt><dd>{next ? formatCivilDay(next) : 'Sem prazo'}</dd></div>
        </dl>
      )}
      <ol className="pd-custody-line" aria-label="Histórico da prisão">
        {item.events.map((event) => (
          <li key={event.id ?? event.kind}>
            <time dateTime={event.on}>{formatCivilDay(event.on)}</time>
            <strong>{eventName(event)}</strong>
            {(event.facility || event.act || event.note) && <span>{[event.facility, event.note, event.act && `DataJud: ${event.act}`].filter(Boolean).join(' · ')}</span>}
            {event.by && <span>Registrada por {event.by}</span>}
            {onRemove && event.removable && <button type="button" className="pd-custody-remove" aria-label={`Excluir ${eventName(event)} de ${formatCivilDay(event.on)}`} onClick={() => onRemove(event)}>Excluir</button>}
          </li>
        ))}
        {next && <li data-next><time dateTime={next}>{formatCivilDay(next)}</time><strong>Próxima revisão</strong><span>{reviewDays} dias da última decisão</span></li>}
      </ol>
    </>
  );
}

const GROUPS: ReadonlyArray<{ label: string; kinds: readonly LawCustodyDecisionKind[] }> = [
  { label: 'Prisão', kinds: ['conversion', 'decree', 'temporary_extension', 'sentence'] },
  { label: 'Manutenção', kinds: ['review_kept', 'release_denied', 'kept_judgment'] },
  { label: 'Outras', kinds: LAW_CUSTODY_DECISION_KINDS.filter((kind) => ['flagrante_approved', 'transfer', 'other'].includes(kind)) },
];

function DecisionForm({ custody, actsPath, reviewDays, saving, error, onSubmit, onCancel }: { custody: LawCustody; actsPath: string; reviewDays: number | null; saving: boolean; error: string | null; onSubmit: (body: Record<string, unknown>) => void; onCancel: () => void }) {
  const today = todayInCourt();
  const acts = useQuery({ ...lawQuery<LawProcessActs>(actsPath), retry: false });
  const [kind, setKind] = useState<LawCustodyDecisionKind | ''>('');
  const [actKey, setActKey] = useState('');
  const [on, setOn] = useState('');
  const [facility, setFacility] = useState('');
  const [note, setNote] = useState('');
  const [restarts, setRestarts] = useState(false);
  const start = custody.events.find((event) => event.kind === 'start');
  // Antes do histórico só cabia o tipo atual: a conversão pergunta o que a prisão era.
  const asksFrom = kind === 'conversion' && start?.type === 'preventive';
  const [fromType, setFromType] = useState<'flagrante' | 'temporary'>('flagrante');
  const restart = kind ? LAW_CUSTODY_REVIEW_RESTART[kind] : undefined;
  const becomes = (kind && LAW_CUSTODY_EVENT_TYPES[kind]) || custody.type;
  // O ato só serve se couber entre a prisão e hoje.
  const options = (acts.data?.acts ?? []).filter((act) => { const day = actDay(act); return !day || (day >= custody.startedOn && day <= today); });
  const note90 = restart && (restart === 'always' || restarts) && becomes === 'preventive' && reviewDays !== null && on ? (() => {
    const base = on > custody.reviewBaseOn ? on : custody.reviewBaseOn;
    return `Próxima revisão: ${formatCivilDay(addDays(base, reviewDays))}${base === on ? '' : ', contada de uma decisão mais nova já registrada'}.`;
  })() : null;

  function submit(event: FormEvent) {
    event.preventDefault();
    onSubmit({ kind, on, ...(kind === 'transfer' ? { facility: facility.trim() } : {}), ...(restart && restart !== 'always' ? { restartsReview: restarts } : {}), ...(actKey ? { actKey } : {}), ...(note.trim() ? { note: note.trim() } : {}), ...(asksFrom ? { fromType } : {}) });
  }
  return (
    <form className="pd-modal-form" aria-label="Registrar decisão" onSubmit={submit}>
      <label>O que foi decidido<select required autoFocus value={kind} onChange={(event) => { const next = event.target.value as LawCustodyDecisionKind; setKind(next); setRestarts(LAW_CUSTODY_REVIEW_RESTART[next] === 'yes'); }}>
        <option value="">Escolha a decisão</option>
        {GROUPS.map((group) => <optgroup key={group.label} label={group.label}>{group.kinds.map((code) => <option key={code} value={code}>{LAW_CUSTODY_EVENT_LABELS[code]}</option>)}</optgroup>)}
      </select></label>
      {asksFrom && <label>Antes, a prisão era<select value={fromType} onChange={(event) => setFromType(event.target.value as 'flagrante' | 'temporary')}><option value="flagrante">Em flagrante</option><option value="temporary">Temporária</option></select></label>}
      {kind === 'transfer' && <label>Nova unidade prisional<input type="text" required maxLength={160} value={facility} onChange={(event) => setFacility(event.target.value)} /></label>}
      <label>Ato do processo (opcional)<select value={actKey} onChange={(event) => { const act = options.find((item) => item.key === event.target.value); setActKey(event.target.value); const day = act && actDay(act); if (day) setOn(day); }}>
        <option value="">Sem ligar a um ato</option>{options.map((act) => <option key={act.key} value={act.key}>{actReason(act)}</option>)}</select></label>
      {options.length === 0 && <p className="pd-help" role="status">{actsNote(acts.data, acts.isError).replace(' Escolha um ato cadastrado.', ' Informe a data.') || 'Nenhum ato do processo é posterior à prisão. Informe a data.'}</p>}
      <label>Data da decisão<input type="date" required min={custody.startedOn} max={today} value={on} onChange={(event) => setOn(event.target.value)} /></label>
      <label>Observação (opcional)<input type="text" maxLength={200} value={note} onChange={(event) => setNote(event.target.value)} /></label>
      {restart && restart !== 'always' && becomes === 'preventive' && <label className="pd-custody-check"><input type="checkbox" checked={restarts} onChange={(event) => setRestarts(event.target.checked)} />Reinicia o prazo da revisão periódica</label>}
      {note90 && <p className="pd-help" role="status">{note90}</p>}
      {error && <p className="pd-error" role="alert">{error}</p>}
      <div className="pd-modal-actions">
        <button type="button" className="fs-btn act-cancel" disabled={saving} onClick={onCancel}>Voltar</button>
        <button type="submit" className="fs-btn act-confirm" disabled={saving}>Salvar</button>
      </div>
    </form>
  );
}

function CustodyForm({ editing, saving, error, onSubmit, onCancel }: { editing: Exclude<Editing, { kind: 'decide' | 'remove' }>; saving: boolean; error: string | null; onSubmit: (body: Record<string, unknown>) => void; onCancel: () => void }) {
  const today = todayInCourt();
  const item = editing.kind === 'new' ? null : editing.custody;
  const external = editing.kind === 'new' ? editing.origin === 'external' : item!.origin === 'external';
  const [type, setType] = useState<LawCustodyType>(item?.events.find((event) => event.kind === 'start')?.type ?? item?.type ?? 'preventive');
  const [startedOn, setStartedOn] = useState(item?.startedOn ?? today);
  const [facility, setFacility] = useState(item?.facility ?? '');
  const [court, setCourt] = useState(item?.externalCourt ?? '');
  const [process, setProcess] = useState(item?.externalProcess ?? '');
  const [endedOn, setEndedOn] = useState(today);
  const [reason, setReason] = useState<LawCustodyEndReason>('release');
  const text = (value: string) => value.trim() || null;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (editing.kind === 'end') { onSubmit({ endedOn, reason }); return; }
    const details = { ...(external || editing.kind === 'new' ? { type } : { initialType: type }), startedOn, facility: text(facility), ...(external ? { externalCourt: text(court), externalProcess: text(process) } : {}) };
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
        <label>{external ? 'Tipo de prisão' : 'Como começou'}<select autoFocus={!external} value={type} onChange={(event) => setType(event.target.value as LawCustodyType)}>{LAW_CUSTODY_TYPES.map((code) => <option key={code} value={code}>{LAW_CUSTODY_TYPE_LABELS[code]}</option>)}</select></label>
        <div className="pd-modal-row pd-modal-row--even">
          <label>Data da prisão<input type="date" required max={today} value={startedOn} onChange={(event) => setStartedOn(event.target.value)} /></label>
        </div>
        <label>{editing.kind === 'edit' ? 'Unidade prisional atual (opcional)' : 'Unidade prisional (opcional)'}<input type="text" maxLength={160} value={facility} onChange={(event) => setFacility(event.target.value)} /></label>
        {!external && <p className="pd-help">Conversão, manutenção, transferência e as demais decisões entram em Registrar decisão. A revisão da preventiva é contada da última que a decretou ou manteve.</p>}
      </>}
      {error && <p className="pd-error" role="alert">{error}</p>}
      <div className="pd-modal-actions">
        <button type="button" className="fs-btn act-cancel" disabled={saving} onClick={onCancel}>Voltar</button>
        <button type="submit" className="fs-btn act-confirm" disabled={saving}>Salvar</button>
      </div>
    </form>
  );
}
