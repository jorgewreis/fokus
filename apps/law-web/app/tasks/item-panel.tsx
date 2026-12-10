'use client';

import type { AssignmentCandidate } from './assignment-candidate';

import Button from '../action-button';
import {
  EXPEDITION_PRIORITIES,
  LAW_SIGNATURE_STAGE,
  type ExpeditionPriority,
  type LawExpedition,
  type LawExpeditionTaskAddition,
  type LawExpeditionUpdate,
  type LawTaskListRow,
  type LawUnitMember,
  type LawWorkTaskUpdate,
} from '@fokus/contracts';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { LawApiError, lawGet, lawSend } from '../../lib/law-api';
import { AllocationFields, type AllocationChoice } from './allocation-fields';
import {
  DEADLINE_DISCLAIMER,
  deadlineCreationHint,
  deadlineDetailModel,
  deadlineExampleLine,
  deadlineKindFromExpedition,
} from './deadline-presentation-model';
import { DetailHeader } from './detail-header';
import { detailHeaderModel } from './detail-header-model';
import { priorityLabels } from './format';
import { CompliancePanel } from './compliance-section';
import { CourtConsultationsBlock } from './court-consultations';
import { PanelHistory } from './panel-history';
import { ProcessBlock, useProcess } from './process-block';
import { forecastLabel, parseDays } from './schedule';
import { SignatureFields, useSignatureDefaults } from './signature-fields';
import { signatureRefusals } from './signature-refusals';
import { SignatureStagePanel } from './signature-stage-panel';
import { shortTaskTitle } from './task-title';
import {
  REQUEST_SIGNATURE_SUBMIT_LABEL,
  SIGNATURE_DISCLAIMER,
  signatureDetailModel,
} from './signature-stage-model';
import { StageProgress } from './stage-progress';
import { ModelStagePanel } from './model-stage-panel';
import { stageProgressModel } from './stage-progress-model';
import { useNow } from './use-now';
import { GlyphText, StreamIcon } from '../stream-icon';

const failures: Record<string, string> = {
  work_item_closed: 'O item já foi encerrado e não pode mais ser alterado.',
  work_item_not_found: 'O item não foi encontrado ou está fora do seu acesso.',
  permission_denied: 'Seu perfil não permite esta ação.',
  invalid_change: 'A API recusou os dados informados. Revise os campos.',
  invalid_stage_transition: 'O item não pode ser cancelado a partir da etapa atual.',
  invalid_assignee: 'Ninguém pôde ser indicado desta forma. Escolha outra forma de alocação.',
  expedition_catalog_unavailable: 'O catálogo de tarefas deste espaço não está disponível.',
};

/** Optional frontend-first fields for the signature stage demo (API omits them). */
type SignatureDemoRow = LawTaskListRow & {
  signatureSystemName?: string | null;
  signatureRequestedBy?: string | null;
  signatureRequestedAt?: string | null;
  signatureClosedAt?: string | null;
  signatureClosedBy?: string | null;
  signatureIsDesignatedSigner?: boolean;
};

function failureMessage(error: unknown): string {
  const code = error instanceof LawApiError ? error.code : '';
  const refusal = signatureRefusals[code];
  return failures[code] ?? (refusal ? `A assinatura não foi pedida: ${refusal}.` : 'Não foi possível concluir. Tente novamente.');
}

const TIME_ZONE = 'America/Bahia';
const dayInBahia = new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });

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
  label: string; warning: string; saving: boolean; onConfirm: () => void;
}) {
  // Nenhuma ação de status pede justificativa; a API continua aceitando o motivo, que segue vazio.
  return (
    <fieldset className="panel-allocation">
      <legend>{label}</legend>
      <p className="panel-note"><StreamIcon name="Alert-Circle--Streamline-Ultimate.png" /> {warning}</p>
      <Button appearance="danger" isDisabled={saving} onClick={() => onConfirm()}>{label}</Button>
    </fieldset>
  );
}

function SignatureRequest({ spaceBase, saving, onRequest }: {
  spaceBase: string; saving: boolean; onRequest: (signature: { signerSubject?: string; systemName?: string }) => void;
}) {
  const [asked, setAsked] = useState(false);
  const { settings, value, setValue, failed } = useSignatureDefaults(spaceBase, asked);
  return (
    <fieldset className="panel-allocation">
      <legend>Assinatura</legend>
      <p className="panel-note">{SIGNATURE_DISCLAIMER}</p>
      {!asked && <Button isDisabled={saving} onClick={() => setAsked(true)}>Pedir assinatura</Button>}
      {asked && !settings && <p className="panel-note" role="status">{failed ? 'Não foi possível carregar o padrão.' : 'Carregando padrão…'}</p>}
      {settings && (
        <>
          <SignatureFields settings={settings} value={value} disabled={saving} onChange={setValue} />
          <Button isDisabled={saving} onClick={() => onRequest({
            ...(value.signerSubject ? { signerSubject: value.signerSubject } : {}),
            ...(value.systemName.trim() ? { systemName: value.systemName.trim() } : {}),
          })}>{REQUEST_SIGNATURE_SUBMIT_LABEL}</Button>
        </>
      )}
    </fieldset>
  );
}

export type TaskDetailPanelProps = {
  spaceId: string;
  task: LawTaskListRow;
  stages: Stages;
  /** Used to name who changed a stage; null when the user cannot list people. */
  members: readonly LawUnitMember[] | null;
  canChange: boolean;
  canReadProcess: boolean;
  onChanged: () => void;
  onClose: () => void;
};

export function TaskDetailPanel({ spaceId, task, stages, members, canChange, canReadProcess, onChanged, onClose }: TaskDetailPanelProps) {
  // The values the panel opened with: a reload of the list must not turn them into pending edits.
  const [opened] = useState(task);
  const openedDay = opened.dueAt ? dayInBahia.format(new Date(opened.dueAt)) : '';
  const [title, setTitle] = useState(opened.title);
  const [day, setDay] = useState(openedDay);
  const { saving, error, apply } = useChange(onChanged, onClose);
  const process = useProcess(opened.cnj, canReadProcess);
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
  const canRequestSignature = editable && task.nextStages.some((stage) => stage.code === LAW_SIGNATURE_STAGE);
  const header = detailHeaderModel(opened, { editable, canRequestSignature });
  const progress = stageProgressModel(stages, task);
  const deadline = deadlineDetailModel(deadlineKindFromExpedition(opened.expeditionId), {
    dueAt: opened.dueAt,
    dueStatus: opened.dueStatus,
    daysUntilDue: opened.daysUntilDue,
  });
  const signatureDetail = signatureDetailModel({
    stageCode: task.stage.code,
    stageCategory: task.stage.category,
    canComplete: canChange,
    // Frontend-first: optional demo fields may arrive on the list row later.
    systemName: (opened as SignatureDemoRow).signatureSystemName ?? null,
    requestedBy: (opened as SignatureDemoRow).signatureRequestedBy ?? null,
    requestedAt: (opened as SignatureDemoRow).signatureRequestedAt ?? opened.updatedAt,
    closedAt: (opened as SignatureDemoRow).signatureClosedAt ?? null,
    closedBy: (opened as SignatureDemoRow).signatureClosedBy ?? null,
    isDesignatedSigner: (opened as SignatureDemoRow).signatureIsDesignatedSigner,
  });

  return (
    <Panel title="Detalhes da tarefa" saving={saving} onClose={onClose} onSubmit={save}>
      <DetailHeader
        model={header}
        processClass={process.status === 'found' ? process.process.className : null}
      />
      <StageProgress model={progress} />
      <ModelStagePanel base={base} canChange={editable} />
      <ProcessBlock state={process} />
      {process.status === 'found' && <CourtConsultationsBlock cnj={opened.cnj} />}
      {closed && <p className="panel-note" role="status">Tarefa encerrada: os dados não podem mais ser alterados.</p>}
      <label>Título
        <input value={title} maxLength={500} disabled={!editable} aria-invalid={!title.trim() || undefined}
          onChange={(event) => setTitle(event.target.value)} />
      </label>
      {!title.trim() && <span className="panel-error">Informe o título.</span>}
      <label>{deadline.fieldLabel}
        <input type="date" value={day} disabled={!editable} aria-describedby="task-deadline-help"
          onChange={(event) => setDay(event.target.value)} />
      </label>
      <div id="task-deadline-help" className="panel-deadline" role="status">
        <p className="panel-note">{deadline.nature}</p>
        <p className="panel-note">{deadline.origin}</p>
        <p className="panel-note">{deadline.status}</p>
        <p className="panel-note">{deadline.adjustmentNote}</p>
        <p className="panel-note">{deadline.disclaimer}</p>
      </div>
      {error && <p className="panel-error" role="alert">{error}</p>}
      <div className="panel-actions">
        <Button appearance="subtle" onClick={onClose} isDisabled={saving}>Fechar</Button>
        {editable && <Button type="submit" appearance="primary" isDisabled={saving || !dirty || !title.trim()}>Salvar alterações</Button>}
      </div>
      {signatureDetail && <SignatureStagePanel model={signatureDetail} />}
      {canRequestSignature && (
        <SignatureRequest spaceBase={`/workspaces/${encodeURIComponent(spaceId)}`} saving={saving}
          onRequest={(signature) => void apply(() => lawSend('PATCH', `/workspaces/${encodeURIComponent(spaceId)}/work-items/${encodeURIComponent(opened.id)}/stage`,
            { stage: LAW_SIGNATURE_STAGE, signature }))} />
      )}
      {editable && (
        <Cancellation label="Cancelar tarefa" saving={saving}
          warning="A tarefa é encerrada e continua no histórico. Não há como reabrir."
          onConfirm={() => void apply(() => lawSend('POST', `${base}/cancellation`, { reason: '' }))} />
      )}
      <PanelHistory
        historyPath={`${base}/stage-history`}
        stages={stages}
        members={members}
        expeditionPath={opened.expeditionId
          ? `/workspaces/${encodeURIComponent(spaceId)}/expeditions/${encodeURIComponent(opened.expeditionId)}`
          : null}
      />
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
  /** Absent when the user cannot create tasks; `members` is null when they cannot name the assignee. */
  adding?: { members: readonly AssignmentCandidate[] | null };
  onChanged: () => void;
  onClose: () => void;
};

function NewTaskOfExpedition({ path, adding, onAdded }: {
  path: string; adding: NonNullable<ExpeditionPanelProps['adding']>; onAdded: () => void;
}) {
  const empty = { title: '', days: '', allocation: { mode: 'automatic', assignee: '', allowSelfClaimWhenAllocated: false } as AllocationChoice };
  const [fields, setFields] = useState(empty);
  const [problem, setProblem] = useState('');
  const [saving, setSaving] = useState(false);
  const now = useNow();
  const forecast = forecastLabel(now, fields.days);
  const days = parseDays(fields.days);
  const example = days === null ? null : deadlineExampleLine(now, days);

  async function add() {
    const parsedDays = parseDays(fields.days);
    const { mode, assignee } = fields.allocation;
    if (!fields.title.trim() || parsedDays === null || (mode === 'manual' && !assignee)) {
      setProblem('Informe o título, o prazo em dias corridos e, se for o caso, a pessoa da alocação manual.');
      return;
    }
    const body: LawExpeditionTaskAddition = {
      title: fields.title.trim(), dueInDays: parsedDays,
      ...(mode === 'manual' ? { assigneeSubject: assignee } : {}),
    };
    setSaving(true);
    setProblem('');
    try {
      await lawSend('POST', `${path}/tasks`, body);
      setFields(empty);
      onAdded();
    } catch (failure) {
      setProblem(failureMessage(failure));
    } finally {
      setSaving(false);
    }
  }

  return (
    <fieldset className="panel-allocation">
      <legend>Adicionar tarefa</legend>
      <label>Título da nova tarefa
        <input value={fields.title} maxLength={500} onChange={(event) => setFields({ ...fields, title: event.target.value })} />
      </label>
      <label>Prazo em dias corridos
        <input value={fields.days} inputMode="numeric" maxLength={4} aria-describedby="added-task-deadline-help"
          onChange={(event) => setFields({ ...fields, days: event.target.value })} />
      </label>
      <div id="added-task-deadline-help" className="panel-deadline" role="status">
        <p className="panel-note">{deadlineCreationHint('expedition')}</p>
        {forecast && <p className="panel-note">Conclusão prevista a partir da criação: {forecast}</p>}
        {example && <p className="panel-note"><GlyphText text={example} /></p>}
        <p className="panel-note">{DEADLINE_DISCLAIMER}</p>
      </div>
      <AllocationFields name="added-task-allocation" legend="Alocação" value={fields.allocation} members={adding.members}
        onChange={(allocation) => setFields({ ...fields, allocation })} />
      {problem && <p className="panel-error" role="alert">{problem}</p>}
      <Button isDisabled={saving} onClick={() => void add()}>Adicionar tarefa</Button>
    </fieldset>
  );
}

export function ExpeditionPanel({ spaceId, expeditionId, stages, canChange, canCancel, adding, onChanged, onClose }: ExpeditionPanelProps) {
  const [version, setVersion] = useState(0);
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
        // Reading again after adding a task must not discard what is being typed.
        if (version === 0) setFields({ determinationTitle: result.determination.title, origin: result.origin, priority: result.priority });
      },
      (failure) => { if (active) setFailed(failureMessage(failure)); },
    );
    return () => { active = false; };
  }, [path, version]);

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
          {expedition.document && (
            <section aria-label="Documento emitido" className="panel-history">
              <h3>Documento</h3>
              <dl className="expedition-document-data">
                <dt>Tipo</dt><dd>{expedition.document.type}{expedition.document.number ? ` ${expedition.document.number}` : ''}</dd>
                {expedition.document.recipient && <><dt>Destinatário</dt><dd>{expedition.document.recipient}</dd></>}
                {expedition.document.fulfillmentSector && <><dt>Setor de cumprimento</dt><dd>{expedition.document.fulfillmentSector}</dd></>}
                {expedition.document.plannedSendDate && <><dt>Envio previsto</dt><dd>{expedition.document.plannedSendDate.split('-').reverse().join('/')}</dd></>}
              </dl>
            </section>
          )}
          <label>Título da expedição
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
          {!complete && <span className="panel-error">O título e a origem são obrigatórios.</span>}
        </>
      )}
      {error && <p className="panel-error" role="alert">{error}</p>}
      <div className="panel-actions">
        <Button appearance="subtle" onClick={onClose} isDisabled={saving}>Fechar</Button>
        {editable && <Button type="submit" appearance="primary" isDisabled={saving || !dirty || !complete}>Salvar alterações</Button>}
      </div>
      {expedition && (
        <section aria-label="Tarefas da expedição" className="panel-history">
          <h3>Tarefas da expedição</h3>
          <ol>
            {expedition.tasks.map((item) => (
              <li key={item.id}>{shortTaskTitle(item.title)}<span className="panel-note"> · {stages.find((stage) => stage.code === item.stage)?.name ?? item.stage}</span></li>
            ))}
          </ol>
        </section>
      )}
      {expedition && <CompliancePanel path={path} canChange={canChange && !closed} />}
      {expedition && !closed && adding && (
        <NewTaskOfExpedition path={path} adding={adding} onAdded={() => { setVersion((current) => current + 1); onChanged(); }} />
      )}
      {editable && canCancel && (
        <Cancellation label="Cancelar expedição" saving={saving}
          warning="As tarefas ainda abertas são canceladas junto. As concluídas são preservadas. Não há como reabrir."
          onConfirm={() => void apply(() => lawSend('POST', `${root}/work-items/${encodeURIComponent(expeditionId)}/cancellation`, { reason: '' }))} />
      )}
      <PanelHistory
        historyPath={`${root}/work-items/${encodeURIComponent(expeditionId)}/stage-history`}
        stages={stages}
        members={adding?.members ?? null}
        expeditionPath={path}
      />
    </Panel>
  );
}
