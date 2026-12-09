'use client';

import type { AssignmentCandidate } from './assignment-candidate';

import Button from '@atlaskit/button/default/button';
import {
  LAW_SIGNATURE_STAGE,
  type LawStandaloneTaskRegistration,
  type LawTaskModel,
  evaluateFieldCondition,
  type LawTaskCustomField,
} from '@fokus/contracts';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { LawApiError, lawGet, lawSend } from '../../lib/law-api';
import {
  AllocationFields,
  allocationPayload,
  allocationSummary,
  type AllocationChoice,
} from './allocation-fields';
import './new-task-panel.css';
import {
  DEADLINE_DISCLAIMER,
  deadlineCreationHint,
  deadlineExampleLine,
} from './deadline-presentation-model';
import { confirmDiscardEdits, focusFirstInvalid, listedErrors } from './panel-form';
import { ProcessBlock, useProcess } from './process-block';
import { forecastLabel, parseDays } from './schedule';
import { parseTaskPoints, writeSyntheticTaskPoints } from './task-production-score';
import { useNow } from './use-now';
import { GlyphText, StreamIcon } from '../stream-icon';

export type NewTaskCatalog = {
  workflow: null | { stages: { code: string; name: string; terminal: boolean }[] };
  taskTypes: { id: string; name: string; customFields?: readonly LawTaskCustomField[] }[];
};

/** Valor digitado de um campo personalizado: texto, lista de opções ou 'sim'/'nao' para campos de sim ou não. */
export type CustomValue = string | string[] | undefined;

type Fields = {
  cnj: string;
  title: string;
  taskTypeId: string;
  /** Modelo de tarefa escolhido; vazio = sem modelo. Com modelo, prazo e pontuação vêm dele. */
  taskModelId: string;
  stage: string;
  days: string;
  /** Pontuação sintética da tarefa (1–5); não enviada à API nesta etapa. */
  taskPoints: string;
  allocation: AllocationChoice;
  customValues: Record<string, CustomValue>;
};

type Errors = Partial<Record<string, string>>;

const failures: Record<string, readonly [string, string]> = {
  process_not_found: ['cnj', 'Não há processo cadastrado com este número, ou ele está fora do seu acesso.'],
  invalid_assignee: ['allocation', 'Ninguém pôde ser indicado desta forma. Escolha outra forma de alocação.'],
  assignee_required: ['allocation', 'Este tipo de tarefa exige um responsável. Escolha uma pessoa ou outra forma de alocação que indique alguém.'],
  invalid_custom_field: ['form', 'Um dos campos personalizados foi recusado. Revise os valores informados.'],
  invalid_standalone_task: ['form', 'A API recusou os dados informados. Revise os campos.'],
  expedition_catalog_unavailable: ['form', 'O catálogo de tarefas deste espaço não está disponível.'],
  permission_denied: ['form', 'Seu perfil não permite criar a tarefa desta forma.'],
};

const initialFields = (catalog: NewTaskCatalog): Fields => ({
  cnj: '',
  title: '',
  taskTypeId: catalog.taskTypes[0]?.id ?? '',
  taskModelId: '',
  stage: catalog.workflow?.stages.find((stage) => !stage.terminal && stage.code !== LAW_SIGNATURE_STAGE)?.code ?? '',
  days: '',
  taskPoints: '1',
  allocation: { mode: 'automatic', assignee: '', allowSelfClaimWhenAllocated: false },
  customValues: {},
});

export const customKey = (field: LawTaskCustomField) => `custom:${field.id}`;

/** Converte o valor digitado no formato que a API aceita; undefined quando o campo ficou sem valor. */
export function customPayload(field: LawTaskCustomField, raw: CustomValue): unknown {
  if (raw === undefined || raw === '' || (Array.isArray(raw) && raw.length === 0)) return undefined;
  switch (field.fieldType) {
    case 'integer': return /^-?\d+$/.test(String(raw).trim()) ? Number(String(raw).trim()) : undefined;
    case 'decimal': {
      const number = Number(String(raw).trim().replace(',', '.'));
      return String(raw).trim() !== '' && Number.isFinite(number) ? number : undefined;
    }
    case 'boolean': return raw === 'sim' ? true : raw === 'nao' ? false : undefined;
    case 'multi_select': return Array.isArray(raw) ? raw : undefined;
    default: return typeof raw === 'string' ? raw.trim() || undefined : undefined;
  }
}

export function customError(field: LawTaskCustomField, raw: CustomValue): string | undefined {
  const value = customPayload(field, raw);
  if (value === undefined) return field.isRequired ? 'Campo obrigatório.' : undefined;
  if (field.fieldType === 'integer' && !Number.isSafeInteger(value)) return 'Informe um número inteiro.';
  if (field.fieldType === 'decimal' && typeof value !== 'number') return 'Informe um número.';
  if (field.fieldType === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(String(raw))) return 'Informe uma data válida.';
  return undefined;
}

function validate(fields: Fields, customFields: readonly LawTaskCustomField[]): Errors {
  const errors: Errors = {};
  if (!fields.cnj.trim()) errors.cnj = 'Informe o número do processo.';
  if (!fields.title.trim()) errors.title = 'Informe o título.';
  if (!fields.taskTypeId) errors.taskTypeId = 'Escolha o tipo.';
  if (!fields.stage) errors.stage = 'Escolha a etapa inicial.';
  if (parseDays(fields.days) === null) errors.days = 'Informe os dias corridos: um número inteiro, zero ou maior.';
  if (parseTaskPoints(fields.taskPoints) === null) errors.taskPoints = 'Informe a pontuação da tarefa: inteiro de 1 a 5.';
  if (fields.allocation.mode === 'manual' && !fields.allocation.assignee) {
    errors.allocation = 'Escolha a pessoa responsável para a alocação manual.';
  }
  for (const field of customFields) {
    const message = customError(field, fields.customValues[field.id]);
    if (message) errors[customKey(field)] = message;
  }
  return errors;
}

export type NewTaskPanelProps = {
  spaceId: string;
  catalog: NewTaskCatalog;
  /** Null when the user cannot name the assignee. */
  members: readonly AssignmentCandidate[] | null;
  canReadProcess: boolean;
  onCreated: () => void;
  onClose: () => void;
};

export function NewTaskPanel({ spaceId, catalog, members, canReadProcess, onCreated, onClose }: NewTaskPanelProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [fields, setFields] = useState<Fields>(() => initialFields(catalog));
  const [taskModels, setTaskModels] = useState<LawTaskModel[]>([]);
  const [modelsFailed, setModelsFailed] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [created, setCreated] = useState<string | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const [createAnother, setCreateAnother] = useState(false);
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  const titleInput = useRef<HTMLInputElement>(null);
  const errorSummary = useRef<HTMLDivElement>(null);
  // The server counts the days from the submission, so an open panel must not keep yesterday as base.
  const now = useNow();
  const process = useProcess(fields.cnj, canReadProcess);
  useEffect(() => {
    let active = true;
    lawGet<LawTaskModel[]>(`/workspaces/${encodeURIComponent(spaceId)}/task-models`).then(
      (result) => { if (active) setTaskModels(result.filter((model) => model.status === 'active')); },
      () => { if (active) setModelsFailed(true); },
    );
    return () => { active = false; };
  }, [spaceId]);
  const selectedModel = taskModels.find((model) => model.id === fields.taskModelId);
  const selectedModelVersion = selectedModel?.versions.find((version) => version.number === selectedModel.currentVersion);
  const selectedType = catalog.taskTypes.find((type) => type.id === fields.taskTypeId);
  // Só os campos pedidos na criação, e só os que a condição e/ou deixa aparecer diante do que já foi preenchido.
  const creationFields = (selectedType?.customFields ?? []).filter((field) => (field.moment ?? 'create') === 'create');
  const answered = Object.fromEntries(creationFields.map((field) => [field.id, customPayload(field, fields.customValues[field.id])]));
  const customFields = creationFields.filter((field) => evaluateFieldCondition(field.visibleWhen, answered));
  const summary = listedErrors(errors);

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
  }, []);

  useEffect(() => {
    if (reviewing) reviewHeading.current?.focus();
  }, [reviewing]);

  function focusErrors() {
    focusFirstInvalid(dialog.current, errorSummary.current);
  }

  function requestClose() {
    if (saving) return;
    if (!confirmDiscardEdits(dirty)) return;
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

  function changeCustom(field: LawTaskCustomField, raw: CustomValue) {
    setDirty(true);
    setFields((value) => ({ ...value, customValues: { ...value.customValues, [field.id]: raw } }));
    setErrors((value) => {
      const rest = { ...value };
      delete rest[customKey(field)];
      delete rest.form;
      return rest;
    });
  }

  function beginReview(another: boolean) {
    const found = validate(fields, customFields);
    setErrors(found);
    setCreated(null);
    if (Object.keys(found).length) { focusErrors(); return; }
    setCreateAnother(another);
    setReviewing(true);
  }

  async function create(another: boolean) {
    const found = validate(fields, customFields);
    setErrors(found);
    setCreated(null);
    if (Object.keys(found).length) { setReviewing(false); focusErrors(); return; }
    const customFieldValues = customFields.flatMap((field) => {
      const value = customPayload(field, fields.customValues[field.id]);
      return value === undefined ? [] : [{ fieldId: field.id, value }];
    });
    const taskPoints = parseTaskPoints(fields.taskPoints)!;
    const body: LawStandaloneTaskRegistration = {
      processCnj: fields.cnj.trim(),
      title: fields.title.trim(),
      taskTypeId: fields.taskTypeId,
      stage: fields.stage,
      // Com modelo, o servidor aplica prazo máximo, pontuação, piso de prioridade e regra de alocação.
      ...(selectedModel ? { taskModelId: selectedModel.id } : { dueInDays: parseDays(fields.days)!, taskPoints }),
      ...(customFieldValues.length ? { customFieldValues } : {}),
      ...allocationPayload(fields.allocation),
    };
    setSaving(true);
    try {
      await lawSend('POST', `/workspaces/${encodeURIComponent(spaceId)}/standalone-tasks`, body);
      // Ponte local só para a prévia sintética; a fonte de verdade é a API (REI-672).
      writeSyntheticTaskPoints(taskPoints);
      onCreated();
      if (!another) { onClose(); return; }
      // The process stays, so a series of tasks of the same case is quick to register.
      setFields({ ...initialFields(catalog), cnj: fields.cnj, taskTypeId: fields.taskTypeId });
      setDirty(Boolean(fields.cnj.trim()));
      setReviewing(false);
      setCreated(body.title);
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
  const described = (key: string) => errors[key]
    ? { 'aria-invalid': true, 'aria-describedby': `new-task-${key.replace(':', '-')}-error` } as const
    : {};
  const message = (key: string) => errors[key]
    ? <span className="panel-error" id={`new-task-${key.replace(':', '-')}-error`}>{errors[key]}</span>
    : null;
  const forecast = forecastLabel(now, fields.days);

  return (
    <dialog ref={dialog} className="task-panel" aria-labelledby="new-task-title" onClose={onClose}
      onCancel={(event) => { if (saving || !confirmDiscardEdits(dirty)) event.preventDefault(); }}>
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
          <select value={fields.taskModelId} aria-describedby="new-task-model-help" onChange={(event) => {
            const model = taskModels.find((item) => item.id === event.target.value);
            const version = model?.versions.find((item) => item.number === model.currentVersion);
            const previous = selectedModel?.name;
            change({
              taskModelId: event.target.value,
              ...(model && version ? {
                days: String(version.maximumDays), taskPoints: String(version.points),
                ...(!fields.title.trim() || fields.title === previous ? { title: model.name } : {}),
              } : {}),
            });
          }}>
            <option value="">Sem modelo</option>
            {taskModels.map((model) => <option key={model.id} value={model.id}>{model.name}</option>)}
          </select>
        </label>
        <p className="panel-note" id="new-task-model-help">
          {modelsFailed ? 'Não foi possível carregar os modelos de tarefa.'
            : selectedModelVersion ? `Prazo máximo, pontuação, prioridade mínima e regra de alocação vêm do modelo: ${selectedModelVersion.maximumDays} dias, ${selectedModelVersion.points} ponto(s).`
              : 'Escolha um modelo cadastrado para herdar prazo, pontuação, prioridade e alocação.'}
        </p>

        <label>Título
          <input ref={titleInput} value={fields.title} maxLength={500} required {...described('title')} onChange={(event) => change({ title: event.target.value })} />
        </label>
        {message('title')}

        <label>Tipo
          <select value={fields.taskTypeId} required {...described('taskTypeId')}
            onChange={(event) => change({ taskTypeId: event.target.value, customValues: {} })}>
            {catalog.taskTypes.map((type) => <option key={type.id} value={type.id}>{type.name}</option>)}
          </select>
        </label>
        {message('taskTypeId')}

        {customFields.map((field) => (
          <CustomFieldInput key={field.id} field={field} value={fields.customValues[field.id]}
            describedBy={described(customKey(field))} error={message(customKey(field))}
            onChange={(raw) => changeCustom(field, raw)} />
        ))}

        <label>Etapa inicial
          <select value={fields.stage} required {...described('stage')} onChange={(event) => change({ stage: event.target.value })}>
            {catalog.workflow?.stages.filter((stage) => !stage.terminal && stage.code !== LAW_SIGNATURE_STAGE).map((stage) => <option key={stage.code} value={stage.code}>{stage.name}</option>)}
          </select>
        </label>
        {message('stage')}

        <label>Prazo de cumprimento (dias corridos)
          <input
            value={fields.days}
            inputMode="numeric"
            maxLength={4}
            required
            readOnly={Boolean(selectedModel)}
            aria-invalid={errors.days ? true : undefined}
            aria-describedby={['new-task-deadline-help', errors.days ? 'new-task-days-error' : null].filter(Boolean).join(' ')}
            onChange={(event) => change({ days: event.target.value })}
          />
        </label>
        {message('days')}
        <div id="new-task-deadline-help" className="panel-deadline" role="status">
          <p className="panel-note">{deadlineCreationHint('standalone')}</p>
          <p className="panel-note">{forecast ? `Conclusão prevista: ${forecast}` : 'A conclusão prevista aparece ao informar os dias.'}</p>
          {parseDays(fields.days) !== null && (
            <p className="panel-note"><GlyphText text={deadlineExampleLine(now, parseDays(fields.days)!)} /></p>
          )}
        </div>

        <label>Pontuação da tarefa
          <input value={fields.taskPoints} inputMode="numeric" maxLength={1} required readOnly={Boolean(selectedModel)} {...described('taskPoints')}
            aria-describedby="new-task-taskPoints-help" onChange={(event) => change({ taskPoints: event.target.value })} />
        </label>
        {message('taskPoints')}
        <p className="panel-note" id="new-task-taskPoints-help">
          <StreamIcon name="Question-Circle--Streamline-Ultimate.png" /> Valor inteiro de 1 a 5, gravado no servidor. A distribuição ponderada operacional ainda não está ativa.
        </p>

        <AllocationFields name="new-task-allocation" legend="Alocação" value={fields.allocation} members={members}
          showSelfClaimPolicy error={errors.allocation} onChange={(allocation) => change({ allocation })} />

        {errors.form && <p className="panel-error">{errors.form}</p>}
        {created && <p className="panel-note" role="status">Tarefa “{created}” criada.</p>}

        </div>
        {reviewing && (
          <section className="new-task-review" aria-labelledby="new-task-review-title">
            <h3 id="new-task-review-title" ref={reviewHeading} tabIndex={-1}>Conferir tarefa</h3>
            <p>Confira os dados antes de criar a tarefa.</p>
            <dl>
              <dt>Processo</dt><dd>{fields.cnj.trim()}</dd>
              <dt>Título</dt><dd>{fields.title.trim()}</dd>
              <dt>Tipo</dt><dd>{selectedType?.name}</dd>
              <dt>Etapa inicial</dt><dd>{catalog.workflow?.stages.find((stage) => stage.code === fields.stage)?.name}</dd>
              <dt>Prazo gerencial</dt><dd>{fields.days.trim()} dias corridos · conclusão prevista {forecast}</dd>
              <dt>Origem do prazo</dt><dd>Criação desta tarefa avulsa · dias corridos a partir desse instante</dd>
              <dt>Pontuação da tarefa</dt><dd>{fields.taskPoints.trim()}</dd>
              <dt>Alocação</dt><dd>{allocationSummary(fields.allocation, members)}</dd>
              <dt>Autoalocação com responsável</dt>
              <dd>{fields.allocation.allowSelfClaimWhenAllocated
                ? 'Permitida mesmo se outro usuário já estiver alocado'
                : 'Impedida enquanto outro usuário estiver alocado'}</dd>
              {customFields.map((field) => {
                const raw = fields.customValues[field.id];
                if (customPayload(field, raw) === undefined) return null;
                const options = field.options ?? [];
                const label = (value: string) => options.find((option) => option.code === value)?.label ?? (value === 'sim' ? 'Sim' : value === 'nao' ? 'Não' : value);
                const display = Array.isArray(raw) ? raw.map(label).join(', ') : label(String(raw));
                return <div className="new-task-review-field" key={field.id}><dt>{field.name}</dt><dd>{display}</dd></div>;
              })}
            </dl>
            <p className="panel-note">{DEADLINE_DISCLAIMER}</p>
          </section>
        )}
        <div className="panel-actions">
          <Button appearance="subtle" onClick={requestClose} isDisabled={saving}>Cancelar</Button>
          {reviewing ? (
            <>
              <Button onClick={() => { setReviewing(false); window.requestAnimationFrame(() => titleInput.current?.focus()); }} isDisabled={saving}>Voltar e editar</Button>
              <Button type="submit" appearance="primary" isDisabled={saving}>{saving ? 'Criando…' : 'Confirmar criação'}</Button>
            </>
          ) : (
            <>
              <Button onClick={() => beginReview(true)} isDisabled={saving}>Criar e adicionar outra</Button>
              <Button type="submit" appearance="primary" isDisabled={saving}>Criar</Button>
            </>
          )}
        </div>
      </form>
    </dialog>
  );
}

export type CustomFieldInputProps = {
  field: LawTaskCustomField;
  value: CustomValue;
  describedBy: Record<string, unknown>;
  error: ReactNode;
  onChange: (value: CustomValue) => void;
};

/** Campo personalizado do cadastro, no tipo escolhido. Campos obrigatórios trazem o marcador no rótulo. */
export function CustomFieldInput({ field, value, describedBy, error, onChange }: CustomFieldInputProps) {
  const label = `${field.name}${field.isRequired ? ' *' : ''}`;
  const text = typeof value === 'string' ? value : '';
  if (field.fieldType === 'multi_select') {
    const selected = Array.isArray(value) ? value : [];
    return (
      <fieldset className="custom-field">
        <legend>{label}</legend>
        {field.options.map((option) => (
          <label key={option.code} className="custom-field-option">
            <input type="checkbox" checked={selected.includes(option.code)}
              onChange={(event) => onChange(event.target.checked
                ? [...selected, option.code] : selected.filter((code) => code !== option.code))} />
            {option.label}
          </label>
        ))}
        {error}
      </fieldset>
    );
  }
  if (field.fieldType === 'boolean' || field.fieldType === 'single_select') {
    const options = field.fieldType === 'boolean'
      ? [{ code: 'sim', label: 'Sim' }, { code: 'nao', label: 'Não' }]
      : field.options;
    return (
      <>
        <label>{label}
          <select value={text} required={field.isRequired} {...describedBy} onChange={(event) => onChange(event.target.value)}>
            <option value="">Não informado</option>
            {options.map((option) => <option key={option.code} value={option.code}>{option.label}</option>)}
          </select>
        </label>
        {error}
      </>
    );
  }
  const inputType = field.fieldType === 'date' ? 'date' : 'text';
  const inputMode = field.fieldType === 'integer' ? 'numeric' : field.fieldType === 'decimal' ? 'decimal' : undefined;
  return (
    <>
      <label>{label}
        <input type={inputType} inputMode={inputMode} value={text} required={field.isRequired} {...describedBy}
          onChange={(event) => onChange(event.target.value)} />
      </label>
      {error}
    </>
  );
}
