'use client';

import type { AssignmentCandidate } from './assignment-candidate';

import Button from '@atlaskit/button/default/button';
import {
  EXPEDITION_PRIORITIES,
  type ExpeditionPriority,
  type LawAllocationCreationMode,
  type LawExpeditionFromTemplate,
  type LawExpeditionTemplate,
} from '@fokus/contracts';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { LawApiError, lawGet, lawSend } from '../../lib/law-api';
import { allocationLabels } from './allocation-fields';
import { personName, plural, priorityLabels } from './format';
import { confirmDiscardEdits, focusFirstInvalid, listedErrors } from './panel-form';
import { ProcessBlock, useProcess } from './process-block';
import { forecastLabel, parseDays } from './schedule';

type Line = { title: string; days: string; allocation: string };

type Fields = {
  cnj: string;
  origin: string;
  priority: ExpeditionPriority;
  determinationTitle: string;
  templateId: string;
  lines: Line[];
};

type Errors = Partial<Record<'cnj' | 'origin' | 'determinationTitle' | 'templateId' | 'tasks' | 'form', string>>;

const PERSON = 'person:';

const failures: Record<string, readonly [keyof Errors, string]> = {
  process_not_found: ['cnj', 'Não há processo cadastrado com este número, ou ele está fora do seu acesso.'],
  invalid_assignee: ['tasks', 'Alguma tarefa não pôde ter responsável indicado. Revise a alocação das tarefas.'],
  expedition_template_not_found: ['templateId', 'O modelo não está mais disponível.'],
  template_changed: ['templateId', 'O modelo ganhou uma nova versão. Feche o painel e abra novamente.'],
  invalid_expedition: ['form', 'A API recusou os dados informados. Revise os campos.'],
  permission_denied: ['form', 'Seu perfil não permite criar a expedição desta forma.'],
};

const currentTasks = (template: LawExpeditionTemplate | undefined) =>
  template?.versions.find((version) => version.number === template.currentVersion)?.tasks ?? [];

const linesOf = (template: LawExpeditionTemplate | undefined): Line[] =>
  currentTasks(template).map((task) => ({ title: task.title, days: String(task.dueInDays), allocation: 'rule' }));

/** A task of an expedition takes at least one day, as in the template. */
const taskDays = (value: string): number | null => parseDays(value) || null;

function validate(fields: Fields): Errors {
  const errors: Errors = {};
  if (!fields.cnj.trim()) errors.cnj = 'Informe o número do processo.';
  if (!fields.origin.trim()) errors.origin = 'Informe a origem.';
  if (!fields.determinationTitle.trim()) errors.determinationTitle = 'Informe a determinação.';
  if (!fields.templateId) errors.templateId = 'Escolha o modelo.';
  if (fields.lines.some((line) => taskDays(line.days) === null)) errors.tasks = 'Os dias de cada tarefa são um número inteiro, um ou maior.';
  return errors;
}

export type NewExpeditionPanelProps = {
  spaceId: string;
  /** Null when the user cannot name assignees. */
  members: readonly AssignmentCandidate[] | null;
  canReadProcess: boolean;
  onCreated: () => void;
  onClose: () => void;
};

export function NewExpeditionPanel({ spaceId, members, canReadProcess, onCreated, onClose }: NewExpeditionPanelProps) {
  const base = `/workspaces/${encodeURIComponent(spaceId)}`;
  const dialog = useRef<HTMLDialogElement>(null);
  const [templates, setTemplates] = useState<LawExpeditionTemplate[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [fields, setFields] = useState<Fields>(() => ({
    cnj: '', origin: '', priority: 'medium', determinationTitle: '', templateId: '', lines: [],
  }));
  const [errors, setErrors] = useState<Errors>({});
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const errorSummary = useRef<HTMLDivElement>(null);
  const process = useProcess(fields.cnj, canReadProcess);
  const summary = listedErrors(errors);

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
  }, []);

  useEffect(() => {
    let active = true;
    lawGet<LawExpeditionTemplate[]>(`${base}/expedition-templates`).then(
      (result) => { if (active) setTemplates(result.filter((template) => template.status === 'active')); },
      () => { if (active) setLoadFailed(true); },
    );
    return () => { active = false; };
  }, [base]);

  const template = templates?.find((item) => item.id === fields.templateId);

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
      for (const key of Object.keys(next)) {
        if (key === 'lines') delete rest.tasks;
        else delete rest[key as keyof Errors];
      }
      delete rest.form;
      return rest;
    });
  }

  const changeLine = (index: number, next: Partial<Line>) =>
    change({ lines: fields.lines.map((line, position) => (position === index ? { ...line, ...next } : line)) });

  function focusErrors() {
    focusFirstInvalid(dialog.current, errorSummary.current);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const found = validate(fields);
    setErrors(found);
    if (Object.keys(found).length || !template) { focusErrors(); return; }
    const body: LawExpeditionFromTemplate = {
      processCnj: fields.cnj.trim(),
      origin: fields.origin.trim(),
      priority: fields.priority,
      determinationTitle: fields.determinationTitle.trim(),
      templateId: template.id,
      templateVersion: template.currentVersion,
      dueInDays: fields.lines.map((line) => taskDays(line.days)!),
      assigneeSubjects: fields.lines.map((line) => (line.allocation.startsWith(PERSON) ? line.allocation.slice(PERSON.length) : null)),
      allocationModes: fields.lines.map((line) => (line.allocation.startsWith(PERSON) ? null : line.allocation as LawAllocationCreationMode)),
    };
    setSaving(true);
    try {
      await lawSend('POST', `${base}/expeditions/from-template`, body);
      onCreated();
      onClose();
    } catch (error) {
      const [field, text] = (error instanceof LawApiError ? failures[error.code] : undefined)
        ?? ['form', 'Não foi possível criar a expedição. Tente novamente.'] as const;
      setErrors({ [field]: text });
      focusErrors();
    } finally {
      setSaving(false);
    }
  }

  const described = (key: keyof Errors) => errors[key]
    ? { 'aria-invalid': true, 'aria-describedby': `new-expedition-${key}-error` } as const
    : {};
  const message = (key: keyof Errors) => errors[key]
    ? <span className="panel-error" id={`new-expedition-${key}-error`}>{errors[key]}</span>
    : null;

  return (
    <dialog ref={dialog} className="task-panel" aria-labelledby="new-expedition-title" onClose={onClose}
      onCancel={(event) => { if (saving || !confirmDiscardEdits(dirty)) event.preventDefault(); }}>
      <form onSubmit={submit} noValidate>
        <h2 id="new-expedition-title">Nova expedição</h2>
        {summary.length > 0 && (
          <div ref={errorSummary} className="panel-error-summary" role="alert" tabIndex={-1}>
            <p className="panel-error">Revise os campos destacados antes de continuar.</p>
            <ul>{summary.map((text) => <li key={text}>{text}</li>)}</ul>
          </div>
        )}

        <label>Número do processo (CNJ)
          <input value={fields.cnj} maxLength={25} autoComplete="off" required {...described('cnj')}
            onChange={(event) => change({ cnj: event.target.value })} />
        </label>
        {message('cnj')}
        <ProcessBlock state={process} />

        <label>Origem
          <input value={fields.origin} maxLength={120} required {...described('origin')} onChange={(event) => change({ origin: event.target.value })} />
        </label>
        {message('origin')}

        <label>Determinação
          <input value={fields.determinationTitle} maxLength={500} required {...described('determinationTitle')}
            onChange={(event) => change({ determinationTitle: event.target.value })} />
        </label>
        {message('determinationTitle')}

        <label>Prioridade da expedição
          <select value={fields.priority} onChange={(event) => change({ priority: event.target.value as ExpeditionPriority })}>
            {EXPEDITION_PRIORITIES.map((priority) => <option key={priority} value={priority}>{priorityLabels[priority]}</option>)}
          </select>
        </label>

        <label>Modelo
          <select value={fields.templateId} required disabled={!templates} {...described('templateId')}
            onChange={(event) => change({ templateId: event.target.value, lines: linesOf(templates?.find((item) => item.id === event.target.value)) })}>
            <option value="">{templates ? 'Escolher modelo…' : 'Carregando modelos…'}</option>
            {templates?.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
        {message('templateId')}
        {loadFailed && <p className="panel-error" role="alert">Não foi possível carregar os modelos.</p>}
        {templates?.length === 0 && <p className="panel-note">Não há modelos ativos neste espaço.</p>}

        <p className="panel-note">Os prazos contam a partir da criação da expedição.</p>

        {fields.lines.length > 0 && (
          <ol className="panel-tasks" aria-label="Tarefas do modelo">
            {fields.lines.map((line, index) => {
              const forecast = taskDays(line.days) ? forecastLabel(new Date(), line.days) : null;
              const daysInvalid = Boolean(errors.tasks) && taskDays(line.days) === null;
              return (
                <li key={index}>
                  <strong>{line.title}</strong>
                  <label>Dias
                    <input value={line.days} inputMode="numeric" maxLength={4} aria-label={`Dias de ${line.title}`}
                      aria-invalid={daysInvalid || undefined} onChange={(event) => changeLine(index, { days: event.target.value })} />
                  </label>
                  <label>Alocação
                    <select value={line.allocation} aria-label={`Alocação de ${line.title}`} onChange={(event) => changeLine(index, { allocation: event.target.value })}>
                      {(['rule', 'lottery', 'self_claim'] as const).map((mode) => <option key={mode} value={mode}>{allocationLabels[mode]}</option>)}
                      {members && (
                        <optgroup label={allocationLabels.manual}>
                          {members.map((member) => <option key={member.subject} value={`${PERSON}${member.subject}`}>{personName(member)}</option>)}
                        </optgroup>
                      )}
                    </select>
                  </label>
                  <span className="panel-note">{forecast ? `Conclusão prevista: ${forecast}` : 'Sem previsão'}</span>
                </li>
              );
            })}
          </ol>
        )}
        {message('tasks')}

        <p className="panel-note" role="status">
          {fields.lines.length ? `${plural(fields.lines.length, 'tarefa será criada', 'tarefas serão criadas')}.` : 'Escolha um modelo para ver as tarefas.'}
        </p>

        <div className="panel-actions">
          <Button appearance="subtle" onClick={requestClose} isDisabled={saving}>Cancelar</Button>
          <Button type="submit" appearance="primary" isDisabled={saving || !template}>Criar expedição</Button>
        </div>
      </form>
    </dialog>
  );
}
