'use client';

import Button from '@atlaskit/button/default/button';
import {
  LAW_SIGNATURE_STAGE,
  type LawAllocationCreationMode,
  type LawStandaloneTaskRegistration,
  type LawUnitMember,
} from '@fokus/contracts';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { LawApiError, lawSend } from '../../lib/law-api';
import { AllocationFields, type AllocationChoice } from './allocation-fields';
import { ProcessBlock, useProcess } from './process-block';
import { forecastLabel, parseDays } from './schedule';
import { useNow } from './use-now';

export type NewTaskCatalog = {
  workflow: null | { stages: { code: string; name: string; terminal: boolean }[] };
  taskTypes: { id: string; name: string }[];
};

type Fields = {
  cnj: string;
  title: string;
  taskTypeId: string;
  stage: string;
  days: string;
  allocation: AllocationChoice;
};

type Errors = Partial<Record<'cnj' | 'title' | 'taskTypeId' | 'stage' | 'days' | 'allocation' | 'form', string>>;

const failures: Record<string, readonly [keyof Errors, string]> = {
  process_not_found: ['cnj', 'Não há processo cadastrado com este número, ou ele está fora do seu acesso.'],
  invalid_assignee: ['allocation', 'Ninguém pôde ser indicado desta forma. Escolha outra forma de alocação.'],
  invalid_standalone_task: ['form', 'A API recusou os dados informados. Revise os campos.'],
  expedition_catalog_unavailable: ['form', 'O catálogo de tarefas deste espaço não está disponível.'],
  permission_denied: ['form', 'Seu perfil não permite criar a tarefa desta forma.'],
};

const initialFields = (catalog: NewTaskCatalog): Fields => ({
  cnj: '',
  title: '',
  taskTypeId: catalog.taskTypes[0]?.id ?? '',
  stage: catalog.workflow?.stages.find((stage) => !stage.terminal)?.code ?? '',
  days: '',
  allocation: { mode: 'rule', assignee: '' },
});

function validate(fields: Fields): Errors {
  const errors: Errors = {};
  if (!fields.cnj.trim()) errors.cnj = 'Informe o número do processo.';
  if (!fields.title.trim()) errors.title = 'Informe o título.';
  if (!fields.taskTypeId) errors.taskTypeId = 'Escolha o tipo.';
  if (!fields.stage) errors.stage = 'Escolha a etapa inicial.';
  if (parseDays(fields.days) === null) errors.days = 'Informe os dias corridos: um número inteiro, zero ou maior.';
  if (fields.allocation.mode === 'manual' && !fields.allocation.assignee) errors.allocation = 'Escolha a pessoa responsável.';
  return errors;
}

export type NewTaskPanelProps = {
  spaceId: string;
  catalog: NewTaskCatalog;
  /** Null when the user cannot name the assignee. */
  members: readonly LawUnitMember[] | null;
  canReadProcess: boolean;
  onCreated: () => void;
  onClose: () => void;
};

export function NewTaskPanel({ spaceId, catalog, members, canReadProcess, onCreated, onClose }: NewTaskPanelProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [fields, setFields] = useState<Fields>(() => initialFields(catalog));
  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);
  const [created, setCreated] = useState<string | null>(null);
  // The server counts the days from the submission, so an open panel must not keep yesterday as base.
  const now = useNow();
  const process = useProcess(fields.cnj, canReadProcess);

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
  }, []);

  function change(next: Partial<Fields>) {
    setFields((value) => ({ ...value, ...next }));
    setErrors((value) => {
      const rest = { ...value };
      for (const key of Object.keys(next) as (keyof Errors)[]) delete rest[key];
      delete rest.form;
      return rest;
    });
  }

  async function create(another: boolean) {
    const found = validate(fields);
    setErrors(found);
    setCreated(null);
    if (Object.keys(found).length) return;
    const { mode, assignee } = fields.allocation;
    const body: LawStandaloneTaskRegistration = {
      processCnj: fields.cnj.trim(),
      title: fields.title.trim(),
      taskTypeId: fields.taskTypeId,
      stage: fields.stage,
      dueInDays: parseDays(fields.days)!,
      ...(mode === 'manual' ? { assigneeSubject: assignee } : { allocation: mode as LawAllocationCreationMode }),
    };
    setSaving(true);
    try {
      await lawSend('POST', `/workspaces/${encodeURIComponent(spaceId)}/standalone-tasks`, body);
      onCreated();
      if (!another) { onClose(); return; }
      // The process stays, so a series of tasks of the same case is quick to register.
      setFields({ ...initialFields(catalog), cnj: fields.cnj });
      setCreated(body.title);
    } catch (error) {
      const [field, message] = (error instanceof LawApiError ? failures[error.code] : undefined)
        ?? ['form', 'Não foi possível criar a tarefa. Tente novamente.'] as const;
      setErrors({ [field]: message });
    } finally {
      setSaving(false);
    }
  }

  const submit = (event: FormEvent) => { event.preventDefault(); void create(false); };
  const described = (key: keyof Errors) => errors[key]
    ? { 'aria-invalid': true, 'aria-describedby': `new-task-${key}-error` } as const
    : {};
  const message = (key: keyof Errors) => errors[key]
    ? <span className="panel-error" id={`new-task-${key}-error`}>{errors[key]}</span>
    : null;
  const forecast = forecastLabel(now, fields.days);

  return (
    <dialog ref={dialog} className="task-panel" aria-labelledby="new-task-title" onClose={onClose}
      onCancel={(event) => { if (saving) event.preventDefault(); }}>
      <form onSubmit={submit} noValidate>
        <h2 id="new-task-title">Nova tarefa avulsa</h2>

        <label>Número do processo (CNJ)
          <input value={fields.cnj} maxLength={25} autoComplete="off" required {...described('cnj')}
            onChange={(event) => change({ cnj: event.target.value })} />
        </label>
        {message('cnj')}
        <ProcessBlock state={process} />

        <label>Título
          <input value={fields.title} maxLength={500} required {...described('title')} onChange={(event) => change({ title: event.target.value })} />
        </label>
        {message('title')}

        <label>Tipo
          <select value={fields.taskTypeId} required {...described('taskTypeId')} onChange={(event) => change({ taskTypeId: event.target.value })}>
            {catalog.taskTypes.map((type) => <option key={type.id} value={type.id}>{type.name}</option>)}
          </select>
        </label>
        {message('taskTypeId')}

        <label>Etapa inicial
          <select value={fields.stage} required {...described('stage')} onChange={(event) => change({ stage: event.target.value })}>
            {catalog.workflow?.stages.filter((stage) => !stage.terminal && stage.code !== LAW_SIGNATURE_STAGE).map((stage) => <option key={stage.code} value={stage.code}>{stage.name}</option>)}
          </select>
        </label>
        {message('stage')}

        <label>Prazo de cumprimento (dias corridos)
          <input value={fields.days} inputMode="numeric" maxLength={4} required {...described('days')} onChange={(event) => change({ days: event.target.value })} />
        </label>
        {message('days')}
        <p className="panel-note" role="status">{forecast ? `Conclusão prevista: ${forecast}` : 'A conclusão prevista aparece ao informar os dias.'}</p>

        <AllocationFields name="new-task-allocation" legend="Alocação" value={fields.allocation} members={members}
          error={errors.allocation} onChange={(allocation) => change({ allocation })} />

        {errors.form && <p className="panel-error" role="alert">{errors.form}</p>}
        {created && <p className="panel-note" role="status">Tarefa “{created}” criada.</p>}

        <div className="panel-actions">
          <Button appearance="subtle" onClick={onClose} isDisabled={saving}>Cancelar</Button>
          <Button onClick={() => void create(true)} isDisabled={saving}>Criar e adicionar outra</Button>
          <Button type="submit" appearance="primary" isDisabled={saving}>Criar</Button>
        </div>
      </form>
    </dialog>
  );
}
