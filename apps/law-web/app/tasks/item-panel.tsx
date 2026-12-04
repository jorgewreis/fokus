'use client';

import Button from '@atlaskit/button/default/button';
import {
  EXPEDITION_PRIORITIES,
  type ExpeditionPriority,
  type LawExpedition,
  type LawExpeditionUpdate,
  type LawStageHistoryEntry,
  type LawTaskListRow,
  type LawUnitMember,
  type LawWorkTaskUpdate,
} from '@fokus/contracts';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { LawApiError, lawGet, lawSend } from '../../lib/law-api';
import { personName, priorityLabels } from './format';

const failures: Record<string, string> = {
  work_item_closed: 'O item já foi encerrado e não pode mais ser alterado.',
  work_item_not_found: 'O item não foi encontrado ou está fora do seu acesso.',
  permission_denied: 'Seu perfil não permite esta ação.',
  invalid_change: 'A API recusou os dados informados. Revise os campos.',
  invalid_stage_transition: 'O item não pode ser cancelado a partir da etapa atual.',
};

const failureMessage = (error: unknown): string =>
  (error instanceof LawApiError ? failures[error.code] : undefined) ?? 'Não foi possível concluir. Tente novamente.';

const TIME_ZONE = 'America/Bahia';
const dayInBahia = new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });
const moment = new Intl.DateTimeFormat('pt-BR', { timeZone: TIME_ZONE, dateStyle: 'short', timeStyle: 'short' });

type Stages = readonly { code: string; name: string }[];

function Panel({ title, saving, onClose, onSubmit, children }: {
  title: string; saving: boolean; onClose: () => void; onSubmit: () => void; children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
  }, []);
  return (
    <dialog ref={dialog} className="task-panel" aria-labelledby="item-panel-title" onClose={onClose}
      onCancel={(event) => { if (saving) event.preventDefault(); }}>
      <form onSubmit={(event: FormEvent) => { event.preventDefault(); onSubmit(); }} noValidate>
        <h2 id="item-panel-title">{title}</h2>
        {children}
      </form>
    </dialog>
  );
}

/** Runs one change; the panel closes only when the server accepted it. */
function useChange(onChanged: () => void, onClose: () => void) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  async function apply(send: () => Promise<unknown>) {
    setSaving(true);
    setError('');
    try {
      await send();
      onChanged();
      onClose();
    } catch (failure) {
      setError(failureMessage(failure));
      // What the list shows may be what made the server refuse.
      onChanged();
    } finally {
      setSaving(false);
    }
  }
  return { saving, error, apply };
}

function Cancellation({ label, warning, saving, onConfirm }: {
  label: string; warning: string; saving: boolean; onConfirm: (reason: string) => void;
}) {
  const [reason, setReason] = useState('');
  const [missing, setMissing] = useState(false);
  return (
    <fieldset className="panel-allocation">
      <legend>{label}</legend>
      <p className="panel-note">{warning}</p>
      <label>Justificativa
        <textarea value={reason} maxLength={500} rows={3} aria-invalid={missing || undefined}
          aria-describedby={missing ? 'cancellation-error' : undefined}
          onChange={(event) => { setReason(event.target.value); setMissing(false); }} />
      </label>
      {missing && <span className="panel-error" id="cancellation-error">Explique o motivo do cancelamento.</span>}
      <Button appearance="danger" isDisabled={saving}
        onClick={() => { if (reason.trim().length < 3) setMissing(true); else onConfirm(reason.trim()); }}>{label}</Button>
    </fieldset>
  );
}

function History({ path, stages, members }: { path: string; stages: Stages; members: readonly LawUnitMember[] | null }) {
  const [entries, setEntries] = useState<LawStageHistoryEntry[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    lawGet<LawStageHistoryEntry[]>(path).then(
      (result) => { if (active) setEntries(result); },
      () => { if (active) setFailed(true); },
    );
    return () => { active = false; };
  }, [path]);

  const stageName = (code: string) => stages.find((stage) => stage.code === code)?.name ?? code;
  const actor = (subject: string) => {
    const member = members?.find((item) => item.subject === subject);
    return member ? ` · ${personName(member)}` : '';
  };
  return (
    <section aria-label="Histórico de etapas" className="panel-history">
      <h3>Histórico de etapas</h3>
      {failed && <p className="panel-error" role="alert">Não foi possível carregar o histórico.</p>}
      {!failed && !entries && <p className="panel-note" role="status">Carregando histórico…</p>}
      {entries?.length === 0 && <p className="panel-note">Nenhuma mudança de etapa até agora.</p>}
      {entries && entries.length > 0 && (
        <ol>
          {entries.map((entry, index) => (
            <li key={`${entry.occurredAt}-${index}`}>
              {stageName(entry.fromStage)} → {stageName(entry.toStage)}
              <span className="panel-note"> · {moment.format(new Date(entry.occurredAt))}{actor(entry.actorSubject)}</span>
              {entry.reason && <p className="panel-note">Justificativa: {entry.reason}</p>}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

export type TaskDetailPanelProps = {
  spaceId: string;
  task: LawTaskListRow;
  stages: Stages;
  /** Used to name who changed a stage; null when the user cannot list people. */
  members: readonly LawUnitMember[] | null;
  canChange: boolean;
  onChanged: () => void;
  onClose: () => void;
};

export function TaskDetailPanel({ spaceId, task, stages, members, canChange, onChanged, onClose }: TaskDetailPanelProps) {
  // The values the panel opened with: a reload of the list must not turn them into pending edits.
  const [opened] = useState(task);
  const openedDay = opened.dueAt ? dayInBahia.format(new Date(opened.dueAt)) : '';
  const [title, setTitle] = useState(opened.title);
  const [day, setDay] = useState(openedDay);
  const { saving, error, apply } = useChange(onChanged, onClose);
  const closed = task.stage.category === 'completed' || task.stage.category === 'cancelled';
  const editable = canChange && !closed;
  const base = `/workspaces/${encodeURIComponent(spaceId)}/work-items/${encodeURIComponent(opened.id)}`;

  const changes: LawWorkTaskUpdate = {
    ...(title.trim() && title.trim() !== opened.title ? { title: title.trim() } : {}),
    // A date typed here means the whole day, so it is stored at noon to read the same in any nearby zone.
    ...(day && day !== openedDay ? { dueAt: `${day}T12:00:00-03:00` } : {}),
  };
  const dirty = Object.keys(changes).length > 0;
  const save = () => { if (editable && dirty && title.trim()) void apply(() => lawSend('PATCH', base, changes)); };

  return (
    <Panel title="Detalhes da tarefa" saving={saving} onClose={onClose} onSubmit={save}>
      <p className="panel-note">Processo {opened.cnj} · {task.stage.name}</p>
      {closed && <p className="panel-note" role="status">Tarefa encerrada: os dados não podem mais ser alterados.</p>}
      <label>Título
        <input value={title} maxLength={500} disabled={!editable} aria-invalid={!title.trim() || undefined}
          onChange={(event) => setTitle(event.target.value)} />
      </label>
      {!title.trim() && <span className="panel-error">Informe o título.</span>}
      <label>Prazo de cumprimento
        <input type="date" value={day} disabled={!editable} onChange={(event) => setDay(event.target.value)} />
      </label>
      {error && <p className="panel-error" role="alert">{error}</p>}
      <div className="panel-actions">
        <Button appearance="subtle" onClick={onClose} isDisabled={saving}>Fechar</Button>
        {editable && <Button type="submit" appearance="primary" isDisabled={saving || !dirty || !title.trim()}>Salvar alterações</Button>}
      </div>
      {editable && (
        <Cancellation label="Cancelar tarefa" saving={saving}
          warning="A tarefa é encerrada e continua no histórico. Não há como reabrir."
          onConfirm={(reason) => void apply(() => lawSend('POST', `${base}/cancellation`, { reason }))} />
      )}
      <History path={`${base}/stage-history`} stages={stages} members={members} />
    </Panel>
  );
}

export type ExpeditionPanelProps = {
  spaceId: string;
  expeditionId: string;
  stages: Stages;
  canChange: boolean;
  /** Cancelling a whole expedition also needs the permission to assign. */
  canCancel: boolean;
  onChanged: () => void;
  onClose: () => void;
};

export function ExpeditionPanel({ spaceId, expeditionId, stages, canChange, canCancel, onChanged, onClose }: ExpeditionPanelProps) {
  const [expedition, setExpedition] = useState<LawExpedition | null>(null);
  const [failed, setFailed] = useState('');
  const [fields, setFields] = useState({ determinationTitle: '', origin: '', priority: 'medium' as ExpeditionPriority });
  const { saving, error, apply } = useChange(onChanged, onClose);
  const root = `/workspaces/${encodeURIComponent(spaceId)}`;
  const path = `${root}/expeditions/${encodeURIComponent(expeditionId)}`;

  useEffect(() => {
    let active = true;
    lawGet<LawExpedition>(path).then(
      (result) => {
        if (!active) return;
        setExpedition(result);
        setFields({ determinationTitle: result.determination.title, origin: result.origin, priority: result.priority });
      },
      (failure) => { if (active) setFailed(failureMessage(failure)); },
    );
    return () => { active = false; };
  }, [path]);

  const closed = expedition ? expedition.stage === 'completed' || expedition.stage === 'cancelled' : false;
  const editable = Boolean(expedition) && canChange && !closed;
  const changes: LawExpeditionUpdate = {};
  if (expedition) {
    const determinationTitle = fields.determinationTitle.trim();
    const origin = fields.origin.trim();
    if (determinationTitle && determinationTitle !== expedition.determination.title) changes.determinationTitle = determinationTitle;
    if (origin && origin !== expedition.origin) changes.origin = origin;
    if (fields.priority !== expedition.priority) changes.priority = fields.priority;
  }
  const dirty = Object.keys(changes).length > 0;
  const complete = Boolean(fields.determinationTitle.trim() && fields.origin.trim());
  const save = () => { if (editable && dirty && complete) void apply(() => lawSend('PATCH', path, changes)); };

  return (
    <Panel title="Dados da expedição" saving={saving} onClose={onClose} onSubmit={save}>
      {failed && <p className="panel-error" role="alert">{failed}</p>}
      {!failed && !expedition && <p className="panel-note" role="status">Carregando expedição…</p>}
      {expedition && (
        <>
          <p className="panel-note">{stages.find((stage) => stage.code === expedition.stage)?.name ?? expedition.stage}</p>
          {closed && <p className="panel-note" role="status">Expedição encerrada: os dados não podem mais ser alterados.</p>}
          <label>Determinação
            <input value={fields.determinationTitle} maxLength={500} disabled={!editable}
              onChange={(event) => setFields({ ...fields, determinationTitle: event.target.value })} />
          </label>
          <label>Origem
            <input value={fields.origin} maxLength={120} disabled={!editable}
              onChange={(event) => setFields({ ...fields, origin: event.target.value })} />
          </label>
          <label>Prioridade
            <select value={fields.priority} disabled={!editable}
              onChange={(event) => setFields({ ...fields, priority: event.target.value as ExpeditionPriority })}>
              {EXPEDITION_PRIORITIES.map((priority) => <option key={priority} value={priority}>{priorityLabels[priority]}</option>)}
            </select>
          </label>
          {!complete && <span className="panel-error">A determinação e a origem são obrigatórias.</span>}
        </>
      )}
      {error && <p className="panel-error" role="alert">{error}</p>}
      <div className="panel-actions">
        <Button appearance="subtle" onClick={onClose} isDisabled={saving}>Fechar</Button>
        {editable && <Button type="submit" appearance="primary" isDisabled={saving || !dirty || !complete}>Salvar alterações</Button>}
      </div>
      {editable && canCancel && (
        <Cancellation label="Cancelar expedição" saving={saving}
          warning="As tarefas ainda abertas são canceladas junto. As concluídas são preservadas. Não há como reabrir."
          onConfirm={(reason) => void apply(() => lawSend('POST', `${root}/work-items/${encodeURIComponent(expeditionId)}/cancellation`, { reason }))} />
      )}
    </Panel>
  );
}
