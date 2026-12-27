'use client';

import type { LawControlList, LawControlListField, LawControlListHistory, LawControlListRecord, LawControlListValues, LawProcessPeople } from '@fokus/contracts';
import { isValidCnjNumber } from '@fokus/contracts';
import { Button, Dialog } from '@fokus/ui';
import { useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { formatCivilDay, formatCourtMoment, todayInCourt } from '../../../lib/dates';
import { lawSend } from '../../../lib/law-api';
import { lawQuery } from '../../../lib/law-query';
import { controlListFailure, fieldText } from './control-lists-model';

export type RecordDialogTarget = { mode: 'include' } | { mode: 'open'; record: LawControlListRecord };
type Props = { list: LawControlList; target: RecordDialogTarget; canEdit: boolean; onClose: () => void; onDone: (message: string) => void };
const actionNames = { included: 'incluiu o registro', updated: 'alterou o registro', closed: 'encerrou o registro' } as const;

/** Inclui, altera e encerra um registro. O que mudou fica no histórico dele. */
export function RecordDialog({ list, target, canEdit, onClose, onDone }: Props) {
  const [view, setView] = useState<'read' | 'edit' | 'close'>('read');
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState('');
  const record = target.mode === 'open' ? target.record : null;
  const base = `/control-lists/${encodeURIComponent(list.id)}/records`;
  async function send(method: 'POST' | 'PATCH', path: string, body: unknown, message: string) {
    if (saving) return;
    setSaving(true); setProblem('');
    try { await lawSend(method, path, body); onDone(message); } catch (error) { setProblem(controlListFailure(error)); setSaving(false); }
  }
  const state = { saving, problem };
  const title = !record ? `Incluir em ${list.name}` : view === 'close' ? 'Encerrar registro' : view === 'edit' ? 'Alterar registro' : record.personName;
  return (
    <Dialog placement="center" className="cl-dialog" aria-label={title} onDismiss={onClose} canDismiss={() => !saving}>
      <h2>{title}</h2>
      {!record ? <IncludeForm list={list} {...state} onCancel={onClose} onSubmit={(body, name) => void send('POST', base, body, `${name}: registro incluído.`)} />
        : view === 'edit' ? <EditForm list={list} record={record} {...state} onCancel={() => { setProblem(''); setView('read'); }} onSubmit={(body) => void send('PATCH', `${base}/${record.id}`, body, `${record.personName}: registro alterado.`)} />
          : view === 'close' ? <CloseForm list={list} record={record} {...state} onCancel={() => { setProblem(''); setView('read'); }} onSubmit={(body) => void send('POST', `${base}/${record.id}/close`, body, `${record.personName}: registro encerrado.`)} />
            : <RecordView list={list} record={record} path={`${base}/${record.id}/history`} canEdit={canEdit && !record.closedOn} onEdit={() => setView('edit')} onEnd={() => setView('close')} onClose={onClose} />}
    </Dialog>
  );
}

function RecordView({ list, record, path, canEdit, onEdit, onEnd, onClose }: { list: LawControlList; record: LawControlListRecord; path: string; canEdit: boolean; onEdit: () => void; onEnd: () => void; onClose: () => void }) {
  const history = useQuery({ ...lawQuery<LawControlListHistory>(path), staleTime: 0 });
  return (
    <>
      <dl className="cl-facts">
        <div><dt>Processo</dt><dd>{record.cnj}</dd></div>
        <div><dt>Data-base</dt><dd>{formatCivilDay(record.baseOn)}</dd></div>
        {record.nextReviewOn && !record.closedOn && <div><dt>Próxima revisão</dt><dd>{formatCivilDay(record.nextReviewOn)}</dd></div>}
        <div><dt>Motivo da inclusão</dt><dd>{record.reason}</dd></div>
        {list.fields.map((field) => <div key={field.id}><dt>{field.label}</dt><dd>{fieldText(field, record.values[field.id]) ?? 'Não informado'}</dd></div>)}
        {record.closedOn && <div><dt>Encerrado</dt><dd>{formatCivilDay(record.closedOn)}, {record.closeReason}</dd></div>}
      </dl>
      <h3>Histórico</h3>
      {!history.data ? <p className="panel-note" role={history.isError ? 'alert' : 'status'}>{history.isError ? 'Não foi possível carregar o histórico.' : 'Carregando o histórico…'}</p> : (
        <ol className="cl-history">
          {history.data.events.map((event) => (
            <li key={event.id}><p><strong>{event.actor}</strong> {actionNames[event.action]} em {formatCourtMoment(event.at)}</p>
              {event.changes.map((change) => <p key={change.label}>{change.label}: {event.action === 'updated' ? `${change.before ?? 'vazio'} para ${change.after ?? 'vazio'}` : change.after}</p>)}</li>
          ))}
        </ol>
      )}
      <div className="cl-actions">
        {canEdit && <><Button action="confirm" onClick={onEnd}>Encerrar registro</Button><Button action="edit" onClick={onEdit}>Alterar</Button></>}
        <Button action="cancel" onClick={onClose}>Fechar</Button>
      </div>
    </>
  );
}

type FormState = { saving: boolean; problem: string; onCancel: () => void };
const Actions = ({ saving, problem, onCancel, label }: FormState & { label: string }) => (
  <>
    {problem && <p className="panel-error" role="alert">{problem}</p>}
    <div className="cl-actions"><Button action="cancel" isDisabled={saving} onClick={onCancel}>Cancelar</Button><Button action="confirm" type="submit" isDisabled={saving}>{label}</Button></div>
  </>
);

function FieldInput({ field, value, onChange }: { field: LawControlListField; value: string | boolean | null; onChange: (value: string | boolean | null) => void }) {
  if (field.type === 'boolean') {
    return <label>{field.label}<select value={value === null ? '' : value ? 'sim' : 'nao'} onChange={(event) => onChange(event.target.value === '' ? null : event.target.value === 'sim')}><option value="">Não informado</option><option value="sim">Sim</option><option value="nao">Não</option></select></label>;
  }
  const text = typeof value === 'string' ? value : '';
  if (field.type === 'option') {
    const options = text && !field.options.includes(text) ? [text, ...field.options] : field.options;
    return <label>{field.label}<select value={text} onChange={(event) => onChange(event.target.value || null)}><option value="">Não informado</option>{options.map((option) => <option key={option} value={option}>{option}</option>)}</select></label>;
  }
  return <label>{field.label}<input type={field.type === 'date' ? 'date' : 'text'} maxLength={field.type === 'text' ? 200 : undefined} value={text} onChange={(event) => onChange(event.target.value || null)} /></label>;
}

function useValues(list: LawControlList, initial: LawControlListValues = {}) {
  const [values, setValues] = useState<LawControlListValues>(() => Object.fromEntries(list.fields.map((field) => [field.id, initial[field.id] ?? null])));
  const inputs = list.fields.map((field) => <FieldInput key={field.id} field={field} value={values[field.id] ?? null} onChange={(value) => setValues((current) => ({ ...current, [field.id]: value }))} />);
  return { values, inputs };
}

function IncludeForm({ list, onSubmit, ...state }: { list: LawControlList; onSubmit: (body: unknown, name: string) => void } & FormState) {
  const today = todayInCourt();
  const [cnj, setCnj] = useState('');
  const [personId, setPersonId] = useState('');
  const [baseOn, setBaseOn] = useState(today);
  const [reason, setReason] = useState('');
  const { values, inputs } = useValues(list);
  const valid = isValidCnjNumber(cnj.trim());
  const query = useQuery({ ...lawQuery<LawProcessPeople>(`/processes/${encodeURIComponent(cnj.trim())}/people`), enabled: valid });
  const people = valid ? query.data?.people ?? [] : [];
  const person = people.find((item) => item.personId === personId);
  const hint = cnj.trim() === '' ? 'Informe o número para escolher a pessoa.' : !valid ? 'Digite o número completo do processo.'
    : query.isError ? controlListFailure(query.error).replace('Não foi possível salvar. Nada foi alterado.', 'Não foi possível buscar o processo.') : query.isPending ? 'Buscando o processo…' : people.length === 0 ? 'O processo não tem pessoas vinculadas. Vincule a pessoa na ficha dele.' : '';
  function submit(event: FormEvent) {
    event.preventDefault();
    if (person) onSubmit({ cnj: cnj.trim(), personId, baseOn, reason: reason.trim(), values }, person.fullName);
  }
  return (
    <form className="cl-form" onSubmit={submit}>
      <label>Número do processo<input value={cnj} required autoFocus autoComplete="off" inputMode="numeric" maxLength={25} placeholder="0000000-00.0000.0.00.0000" onChange={(event) => { setCnj(event.target.value); setPersonId(''); }} /></label>
      {hint && <p className="panel-note" role="status">{hint}</p>}
      <label>Pessoa<select required disabled={people.length === 0} value={personId} onChange={(event) => setPersonId(event.target.value)}><option value="">Escolha a pessoa</option>{people.map((item) => <option key={item.personId} value={item.personId}>{item.fullName}</option>)}</select></label>
      <label>Data-base<input type="date" required max={today} value={baseOn} onChange={(event) => setBaseOn(event.target.value)} /></label>
      <label>Motivo da inclusão<input required maxLength={200} value={reason} placeholder="Ex.: decisão que fixou a medida" onChange={(event) => setReason(event.target.value)} /></label>
      {inputs}
      <Actions {...state} label="Incluir registro" />
    </form>
  );
}

function EditForm({ list, record, onSubmit, ...state }: { list: LawControlList; record: LawControlListRecord; onSubmit: (body: unknown) => void } & FormState) {
  const [baseOn, setBaseOn] = useState(record.baseOn);
  const { values, inputs } = useValues(list, record.values);
  return (
    <form className="cl-form" onSubmit={(event) => { event.preventDefault(); onSubmit({ baseOn, values }); }}>
      <p className="panel-note">{record.personName}, processo {record.cnj}</p>
      <label>Data-base<input type="date" required autoFocus max={todayInCourt()} value={baseOn} onChange={(event) => setBaseOn(event.target.value)} /></label>
      {list.reviewDays !== null && <p className="panel-note">Ao mudar a data-base, a próxima revisão é recontada.</p>}
      {inputs}
      <Actions {...state} label="Salvar" />
    </form>
  );
}

function CloseForm({ list, record, onSubmit, ...state }: { list: LawControlList; record: LawControlListRecord; onSubmit: (body: unknown) => void } & FormState) {
  const today = todayInCourt();
  const [closedOn, setClosedOn] = useState(today);
  const [reason, setReason] = useState('');
  return (
    <form className="cl-form" onSubmit={(event) => { event.preventDefault(); onSubmit({ closedOn, reason }); }}>
      <p className="panel-note">{record.personName} sai dos ativos e continua em Encerrados, com o histórico. Um registro encerrado não volta a ser alterado.</p>
      <label>Motivo<select required autoFocus value={reason} onChange={(event) => setReason(event.target.value)}><option value="">Escolha o motivo</option>{list.closeReasons.map((item) => <option key={item} value={item}>{item}</option>)}</select></label>
      <label>Data<input type="date" required min={record.baseOn} max={today} value={closedOn} onChange={(event) => setClosedOn(event.target.value)} /></label>
      <Actions {...state} label="Encerrar registro" />
    </form>
  );
}
