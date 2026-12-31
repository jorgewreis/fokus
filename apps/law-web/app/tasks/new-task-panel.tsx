'use client';

import type { AssignmentCandidate } from './assignment-candidate';

import { Button, Dialog, fieldErrors, useConfirm } from '@fokus/ui';
import {
  type LawStandaloneTaskRegistration,
  type LawTaskModel,
} from '@fokus/contracts';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { LawApiError, lawSend } from '../../lib/law-api';
import { lawQuery } from '../../lib/law-query';
import './new-task-panel.css';
import { DEADLINE_DISCLAIMER } from './deadline-presentation-model';
import { confirmDiscardEdits, focusFirstInvalid, listedErrors } from './panel-form';
import { ProcessBlock, useProcess } from './process-block';
import { DOUBLED_TERM, useDueForecasts } from './due-forecast';
import { countingLabel } from '../templates/template-versions';

type Fields = {
  cnj: string;
  /** Modelo de tarefa escolhido. Nome, prazo, pontuação, prioridade e alocação vêm dele; o código do nome é gerado no servidor. */
  taskModelId: string;
};

type Errors = Partial<Record<string, string>>;

const failures: Record<string, readonly [string, string]> = {
  process_not_found: ['cnj', 'Este processo já existe, mas está fora do seu acesso.'],
  invalid_assignee: ['form', 'Ninguém pôde ser indicado desta forma. Escolha outra forma de alocação.'],
  assignee_required: ['form', 'Este tipo de tarefa exige um responsável. Escolha uma pessoa ou outra forma de alocação que indique alguém.'],
  invalid_standalone_task: ['form', 'A API recusou os dados informados. Revise os campos.'],
  expedition_catalog_unavailable: ['form', 'O catálogo de tarefas deste espaço não está disponível.'],
  permission_denied: ['form', 'Seu perfil não permite criar a tarefa desta forma.'],
};

const initialFields = (): Fields => ({
  cnj: '',
  taskModelId: '',
});

function validate(fields: Fields): Errors {
  const errors: Errors = {};
  if (!fields.cnj.trim()) errors.cnj = 'Informe o número do processo.';
  if (!fields.taskModelId) errors.taskModelId = 'Escolha o modelo da tarefa.';
  return errors;
}

export type NewTaskPanelProps = {
  spaceId: string;
  /** Null when the user cannot name the assignee. */
  members: readonly AssignmentCandidate[] | null;
  canReadProcess: boolean;
  onCreated: () => void;
  onClose: () => void;
};

export function NewTaskPanel({ spaceId, canReadProcess, onCreated, onClose }: NewTaskPanelProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const confirm = useConfirm();
  const [fields, setFields] = useState<Fields>(initialFields);
  const modelsQuery = useQuery(lawQuery<LawTaskModel[]>(`/workspaces/${encodeURIComponent(spaceId)}/task-models`));
  const taskModels = useMemo(() => (modelsQuery.data ?? []).filter((model) => model.status === 'active'), [modelsQuery.data]);
  const modelsFailed = modelsQuery.isError;
  const [errors, setErrors] = useState<Errors>({});
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [created, setCreated] = useState<string | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const [createAnother, setCreateAnother] = useState(false);
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  const modelSelect = useRef<HTMLSelectElement>(null);
  const errorSummary = useRef<HTMLDivElement>(null);
  const process = useProcess(fields.cnj, canReadProcess);
  const selectedModel = taskModels.find((model) => model.id === fields.taskModelId);
  const selectedModelVersion = selectedModel?.versions.find((version) => version.number === selectedModel.currentVersion);
  // Feriados, recesso e regra do prazo vêm da Agenda da unidade: a data é contada pelo servidor, como na criação (REI-717, REI-841).
  const term = selectedModelVersion && { days: selectedModelVersion.maximumDays, rule: selectedModelVersion.deadlineRule, defense: selectedModelVersion.defenseTerm, publicTerm: selectedModelVersion.publicTerm, cnj: fields.cnj };
  const forecast = useDueForecasts(spaceId, term ? [term] : []);
  const summary = listedErrors(errors);

  useEffect(() => {
    if (reviewing) reviewHeading.current?.focus();
  }, [reviewing]);

  function focusErrors() {
    focusFirstInvalid(dialog.current, errorSummary.current);
  }

  async function requestClose() {
    if (saving) return;
    if (!(await confirmDiscardEdits(dirty, confirm))) return;
    onClose();
  }

  function change(next: Partial<Fields>) {
    setDirty(true);
    setFields((value) => ({ ...value, ...next }));
    setErrors((value) => {
      const rest = { ...value };
      for (const key of Object.keys(next)) delete rest[key];
      delete rest.form;
      return rest;
    });
  }

  function beginReview(another: boolean) {
    const found = validate(fields);
    setErrors(found);
    setCreated(null);
    if (Object.keys(found).length) { focusErrors(); return; }
    setCreateAnother(another);
    setReviewing(true);
  }

  async function create(another: boolean) {
    const found = validate(fields);
    setErrors(found);
    setCreated(null);
    if (Object.keys(found).length) { setReviewing(false); focusErrors(); return; }
    const body: LawStandaloneTaskRegistration = {
      processCnj: fields.cnj.trim(),
      // O servidor gera o nome (código sequencial e modelo), aplica prazo máximo, pontuação, piso de prioridade e alocação; a tarefa nasce pendente.
      taskModelId: fields.taskModelId,
    };
    setSaving(true);
    try {
      await lawSend('POST', `/workspaces/${encodeURIComponent(spaceId)}/standalone-tasks`, body);
      onCreated();
      if (!another) { onClose(); return; }
      // The process stays, so a series of tasks of the same case is quick to register.
      setFields({ ...initialFields(), cnj: fields.cnj });
      setDirty(Boolean(fields.cnj.trim()));
      setReviewing(false);
      setCreated(selectedModel?.name ?? '');
    } catch (error) {
      const [field, message] = (error instanceof LawApiError ? failures[error.code] : undefined)
        ?? ['form', 'Não foi possível criar a tarefa. Tente novamente.'] as const;
      setReviewing(false);
      setErrors({ [field]: message });
      focusErrors();
    } finally {
      setSaving(false);
    }
  }

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (reviewing) void create(createAnother);
    else beginReview(false);
  };
  const { described, message } = fieldErrors('new-task', errors);
  const due = term ? forecast(term) : null;

  return (
    <Dialog ref={dialog} className="task-panel law-panel" aria-labelledby="new-task-title" onDismiss={onClose}
      canDismiss={() => !saving && confirmDiscardEdits(dirty, confirm)}>
      <form onSubmit={submit} noValidate>
        <h2 id="new-task-title">Nova tarefa avulsa</h2>
        <p className="panel-note">Associe a tarefa a um processo e revise os dados antes de confirmar.</p>
        {!reviewing && summary.length > 0 && (
          <div ref={errorSummary} className="panel-error-summary" role="alert" tabIndex={-1}>
            <p className="panel-error">Revise os campos destacados antes de continuar.</p>
            <ul>{summary.map((text) => <li key={text}>{text}</li>)}</ul>
          </div>
        )}
        <div className="new-task-fields" hidden={reviewing}>
        <label>Número do processo (CNJ)
          <input value={fields.cnj} maxLength={25} autoComplete="off" required {...described('cnj')}
            onChange={(event) => change({ cnj: event.target.value })} />
        </label>
        {message('cnj')}
        <ProcessBlock state={process} />

        <label>Modelo de tarefa
          <select ref={modelSelect} value={fields.taskModelId} required {...described('taskModelId')} onChange={(event) => change({ taskModelId: event.target.value })}>
            <option value="">Escolha o modelo</option>
            {taskModels.map((model) => <option key={model.id} value={model.id}>{model.name}</option>)}
          </select>
        </label>
        {message('taskModelId')}
        {modelsFailed && <p className="panel-error" role="alert">Não foi possível carregar os modelos de tarefa.</p>}

        <label>Nome da tarefa
          <input value={selectedModel ? `Código automático - ${selectedModel.name}` : ''} readOnly disabled placeholder="Gerado a partir do modelo" />
        </label>

        <p className="panel-note" id="new-task-deadline-help" role="status">
          {due?.text ?? 'A conclusão prevista aparece ao escolher o modelo.'}
        </p>

        {errors.form && <p className="panel-error">{errors.form}</p>}
        {created && <p className="panel-note" role="status">Tarefa “{created}” criada.</p>}

        </div>
        {reviewing && (
          <section className="new-task-review" aria-labelledby="new-task-review-title">
            <h3 id="new-task-review-title" ref={reviewHeading} tabIndex={-1}>Conferir tarefa</h3>
            <p>Confira os dados antes de criar a tarefa.</p>
            <dl>
              <dt>Processo</dt><dd>{fields.cnj.trim()}</dd>
              <dt>Nome da tarefa</dt><dd>Código automático - {selectedModel?.name}</dd>
              <dt>Conclusão prevista</dt><dd>{due?.date ?? due?.text}</dd>
              <dt>Origem do prazo</dt><dd>Criação desta tarefa, em {countingLabel(due?.rule ?? selectedModelVersion?.deadlineRule)}{selectedModelVersion?.deadlineRule === 'COMPETENCE' && due?.rule ? ', pela competência do processo' : ''}{due?.doubled ? `, ${DOUBLED_TERM[due.doubled]}` : ''}</dd>
            </dl>
            <p className="panel-note">{DEADLINE_DISCLAIMER}</p>
          </section>
        )}
        <div className="panel-actions">
          <Button action="cancel" onClick={() => void requestClose()} isDisabled={saving}>Cancelar</Button>
          {reviewing ? (
            <>
              <Button action="back" onClick={() => { setReviewing(false); window.requestAnimationFrame(() => modelSelect.current?.focus()); }} isDisabled={saving}>Voltar e editar</Button>
              <Button action="confirm" type="submit" isDisabled={saving}>{saving ? 'Criando…' : 'Confirmar criação'}</Button>
            </>
          ) : (
            <>
              <Button action="add" onClick={() => beginReview(true)} isDisabled={saving}>Criar e adicionar outra</Button>
              <Button action="create" type="submit" isDisabled={saving}>Criar</Button>
            </>
          )}
        </div>
      </form>
    </Dialog>
  );
}
