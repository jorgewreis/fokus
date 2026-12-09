'use client';

import type { AssignmentCandidate } from './assignment-candidate';

import Button from '@atlaskit/button/default/button';
import {
  type LawStandaloneTaskRegistration,
  type LawTaskModel,
  evaluateFieldCondition,
  type LawTaskCustomField,
} from '@fokus/contracts';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { LawApiError, lawGet, lawSend } from '../../lib/law-api';
import './new-task-panel.css';
import { DEADLINE_DISCLAIMER } from './deadline-presentation-model';
import { confirmDiscardEdits, focusFirstInvalid, listedErrors } from './panel-form';
import { ProcessBlock, useProcess } from './process-block';
import { forecastLabel } from './schedule';
import { useNow } from './use-now';

export type NewTaskCatalog = {
  workflow: null | { stages: { code: string; name: string; terminal: boolean }[] };
  taskTypes: { id: string; name: string; customFields?: readonly LawTaskCustomField[] }[];
};

/** Valor digitado de um campo personalizado: texto, lista de opções ou 'sim'/'nao' para campos de sim ou não. */
export type CustomValue = string | string[] | undefined;

type Fields = {
  cnj: string;
  taskTypeId: string;
  /** Modelo de tarefa escolhido. Nome, prazo, pontuação, prioridade e alocação vêm dele; o código do nome é gerado no servidor. */
  taskModelId: string;
  customValues: Record<string, CustomValue>;
};

type Errors = Partial<Record<string, string>>;

const failures: Record<string, readonly [string, string]> = {
  process_not_found: ['cnj', 'Não há processo cadastrado com este número, ou ele está fora do seu acesso.'],
  invalid_assignee: ['form', 'Ninguém pôde ser indicado desta forma. Escolha outra forma de alocação.'],
  assignee_required: ['form', 'Este tipo de tarefa exige um responsável. Escolha uma pessoa ou outra forma de alocação que indique alguém.'],
  invalid_custom_field: ['form', 'Um dos campos personalizados foi recusado. Revise os valores informados.'],
  invalid_standalone_task: ['form', 'A API recusou os dados informados. Revise os campos.'],
  expedition_catalog_unavailable: ['form', 'O catálogo de tarefas deste espaço não está disponível.'],
  permission_denied: ['form', 'Seu perfil não permite criar a tarefa desta forma.'],
};

const initialFields = (catalog: NewTaskCatalog): Fields => ({
  cnj: '',
  taskTypeId: catalog.taskTypes[0]?.id ?? '',
  taskModelId: '',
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
  if (!fields.taskModelId) errors.taskModelId = 'Escolha o modelo da tarefa.';
  if (!fields.taskTypeId) errors.taskTypeId = 'Escolha o tipo.';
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

export function NewTaskPanel({ spaceId, catalog, canReadProcess, onCreated, onClose }: NewTaskPanelProps) {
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
  const modelSelect = useRef<HTMLSelectElement>(null);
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
    const body: LawStandaloneTaskRegistration = {
      processCnj: fields.cnj.trim(),
      taskTypeId: fields.taskTypeId,
      // O servidor gera o nome (código sequencial e modelo), aplica prazo máximo, pontuação, piso de prioridade e alocação; a tarefa nasce pendente.
      taskModelId: fields.taskModelId,
      ...(customFieldValues.length ? { customFieldValues } : {}),
    };
    setSaving(true);
    try {
      await lawSend('POST', `/workspaces/${encodeURIComponent(spaceId)}/standalone-tasks`, body);
      onCreated();
      if (!another) { onClose(); return; }
      // The process stays, so a series of tasks of the same case is quick to register.
      setFields({ ...initialFields(catalog), cnj: fields.cnj, taskTypeId: fields.taskTypeId });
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
  const described = (key: string) => errors[key]
    ? { 'aria-invalid': true, 'aria-describedby': `new-task-${key.replace(':', '-')}-error` } as const
    : {};
  const message = (key: string) => errors[key]
    ? <span className="panel-error" id={`new-task-${key.replace(':', '-')}-error`}>{errors[key]}</span>
    : null;
  const forecast = selectedModelVersion ? forecastLabel(now, String(selectedModelVersion.maximumDays)) : null;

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

        {customFields.map((field) => (
          <CustomFieldInput key={field.id} field={field} value={fields.customValues[field.id]}
            describedBy={described(customKey(field))} error={message(customKey(field))}
            onChange={(raw) => changeCustom(field, raw)} />
        ))}

        <p className="panel-note" id="new-task-deadline-help" role="status">
          {forecast ? `Conclusão prevista para ${forecast}` : 'A conclusão prevista aparece ao escolher o modelo.'}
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
              <dt>Conclusão prevista</dt><dd>{forecast}</dd>
              <dt>Origem do prazo</dt><dd>Criação desta tarefa avulsa · dias corridos a partir desse instante</dd>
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
              <Button onClick={() => { setReviewing(false); window.requestAnimationFrame(() => modelSelect.current?.focus()); }} isDisabled={saving}>Voltar e editar</Button>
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
