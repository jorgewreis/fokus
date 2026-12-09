'use client';

import type { AssignmentCandidate } from './assignment-candidate';

import Button from '@atlaskit/button/default/button';
import {
  EXPEDITION_PRIORITIES,
  type ExpeditionPriority,
  type LawExpeditionFromTemplate,
  type LawExpeditionTemplate,
} from '@fokus/contracts';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { LawApiError, lawGet, lawSend } from '../../lib/law-api';
import {
  findRichModelForApiTemplate,
  tasksOfModel,
  useRichTemplateCatalog,
} from '../templates/rich-template-catalog';
import { allocationLabels } from './allocation-fields';
import {
  DEADLINE_DISCLAIMER,
  deadlineCreationHint,
  deadlineExampleLine,
} from './deadline-presentation-model';
import { useExpeditionOptionCatalog } from './expedition-option-catalog';
import { personName, plural, priorityLabels } from './format';
import './new-task-panel.css';
import { confirmDiscardEdits, focusFirstInvalid, listedErrors } from './panel-form';
import { ProcessBlock, useProcess } from './process-block';
import { forecastLabel, parseDays } from './schedule';
import { useNow } from './use-now';

/** assignee vazio = automática (regra, senão sorteio); preenchido = manual da chefia/admin. */
type Line = { title: string; days: string; assignee: string };

type Fields = {
  cnj: string;
  origin: string;
  priority: ExpeditionPriority;
  determinationTitle: string;
  templateId: string;
  lines: Line[];
};

type Errors = Partial<Record<'cnj' | 'origin' | 'determinationTitle' | 'templateId' | 'tasks' | 'form', string>>;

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
  currentTasks(template).map((task) => ({ title: task.title, days: String(task.dueInDays), assignee: '' }));

/** A task of an expedition takes at least one day, as in the template. */
const taskDays = (value: string): number | null => parseDays(value) || null;

function validate(fields: Fields): Errors {
  const errors: Errors = {};
  if (!fields.cnj.trim()) errors.cnj = 'Informe o número do processo.';
  if (!fields.origin) errors.origin = 'Escolha a origem.';
  if (!fields.determinationTitle) errors.determinationTitle = 'Escolha a determinação.';
  if (!fields.templateId) errors.templateId = 'Escolha o modelo.';
  if (fields.lines.some((line) => taskDays(line.days) === null)) errors.tasks = 'Os dias de cada tarefa são um número inteiro, um ou maior.';
  return errors;
}

function lineAllocationSummary(line: Line, members: readonly AssignmentCandidate[] | null): string {
  if (!line.assignee) return allocationLabels.automatic;
  const member = members?.find((item) => item.subject === line.assignee);
  return `${allocationLabels.manual} · ${personName(member ?? { displayName: null })}`;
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
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  const cnjInput = useRef<HTMLInputElement>(null);
  const errorSummary = useRef<HTMLDivElement>(null);
  const [templates, setTemplates] = useState<LawExpeditionTemplate[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [fields, setFields] = useState<Fields>(() => ({
    cnj: '', origin: '', priority: 'medium', determinationTitle: '', templateId: '', lines: [],
  }));
  const [errors, setErrors] = useState<Errors>({});
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  // The server counts the days from the submission, so an open panel must not keep yesterday as base.
  const now = useNow();
  const process = useProcess(fields.cnj, canReadProcess);
  const options = useExpeditionOptionCatalog();
  const richCatalog = useRichTemplateCatalog();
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

  useEffect(() => {
    if (reviewing) reviewHeading.current?.focus();
  }, [reviewing]);

  const template = templates?.find((item) => item.id === fields.templateId);
  const richModel = template ? findRichModelForApiTemplate(template.id) : undefined;
  const richTasks = richModel ? tasksOfModel(richModel, richCatalog.tasks) : [];

  function requestClose() {
    if (saving) return;
    if (!confirmDiscardEdits(dirty)) return;
    onClose();
  }

  function focusErrors() {
    focusFirstInvalid(dialog.current, errorSummary.current);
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

  function beginReview() {
    const found = validate(fields);
    setErrors(found);
    if (Object.keys(found).length || !template) { focusErrors(); return; }
    setReviewing(true);
  }

  async function create() {
    const found = validate(fields);
    setErrors(found);
    if (Object.keys(found).length || !template) { setReviewing(false); focusErrors(); return; }
    const body: LawExpeditionFromTemplate = {
      processCnj: fields.cnj.trim(),
      origin: fields.origin.trim(),
      priority: fields.priority,
      determinationTitle: fields.determinationTitle.trim(),
      templateId: template.id,
      templateVersion: template.currentVersion,
      dueInDays: fields.lines.map((line) => taskDays(line.days)!),
      // Sem modo explícito: o servidor aplica a regra da tarefa; o fluxo operacional sorteia na falta dela.
      assigneeSubjects: fields.lines.map((line) => line.assignee || null),
    };
    setSaving(true);
    try {
      await lawSend('POST', `${base}/expeditions/from-template`, body);
      onCreated();
      onClose();
    } catch (error) {
      const [field, text] = (error instanceof LawApiError ? failures[error.code] : undefined)
        ?? ['form', 'Não foi possível criar a expedição. Tente novamente.'] as const;
      setReviewing(false);
      setErrors({ [field]: text });
      focusErrors();
    } finally {
      setSaving(false);
    }
  }

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (reviewing) void create();
    else beginReview();
  };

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
        <p className="panel-note">Escolha o modelo, ajuste as etapas e revise o que será criado antes de confirmar. A versão do modelo não é alterada.</p>
        {!reviewing && summary.length > 0 && (
          <div ref={errorSummary} className="panel-error-summary" role="alert" tabIndex={-1}>
            <p className="panel-error">Revise os campos destacados antes de continuar.</p>
            <ul>{summary.map((text) => <li key={text}>{text}</li>)}</ul>
          </div>
        )}

        <div className="new-task-fields" hidden={reviewing}>
          <label>Número do processo (CNJ)
            <input ref={cnjInput} value={fields.cnj} maxLength={25} autoComplete="off" required {...described('cnj')}
              onChange={(event) => change({ cnj: event.target.value })} />
          </label>
          {message('cnj')}
          <ProcessBlock state={process} />

          <label>Origem
            <select value={fields.origin} required {...described('origin')} onChange={(event) => change({ origin: event.target.value })}>
              <option value="">Escolher origem…</option>
              {options.origins.map((origin) => <option key={origin} value={origin}>{origin}</option>)}
            </select>
          </label>
          {message('origin')}

          <label>Determinação
            <select value={fields.determinationTitle} required {...described('determinationTitle')}
              onChange={(event) => change({ determinationTitle: event.target.value })}>
              <option value="">Escolher determinação…</option>
              {options.determinations.map((determination) => <option key={determination} value={determination}>{determination}</option>)}
            </select>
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
          {template && (
            <p className="panel-note" role="status">
              Versão vigente do modelo: {template.currentVersion}. Esta criação usa essa versão; o modelo permanece inalterado.
            </p>
          )}

          <p className="panel-note" role="status">
            {deadlineCreationHint('expedition')}
          </p>
          <p className="panel-note" role="status">
            Alocação automática: regra da tarefa, se houver; senão sorteio. Quem executar a tarefa pode autoalocar-se.
            {members ? ' Chefia ou administrador pode direcionar manualmente abaixo.' : ' A alocação manual direcionada fica restrita à chefia e ao administrador.'}
          </p>

          {fields.lines.length > 0 && (
            <ol className="panel-tasks" aria-label="Tarefas do modelo">
              {fields.lines.map((line, index) => {
                const days = taskDays(line.days);
                const forecast = days ? forecastLabel(now, line.days) : null;
                const example = days === null ? null : deadlineExampleLine(now, days);
                const richTask = richTasks.find((task) => task.title === line.title);
                return (
                  <li key={index}>
                    <strong>{line.title}</strong>
                    <label>Dias
                      <input value={line.days} inputMode="numeric" maxLength={4} aria-label={`Dias de ${line.title}`}
                        aria-invalid={taskDays(line.days) === null} onChange={(event) => changeLine(index, { days: event.target.value })} />
                    </label>
                    {members ? (
                      <label>Direcionar manualmente
                        <select value={line.assignee} aria-label={`Direcionar ${line.title}`}
                          onChange={(event) => changeLine(index, { assignee: event.target.value })}>
                          <option value="">Automática (regra, senão sorteio)</option>
                          {members.map((member) => <option key={member.subject} value={member.subject}>{personName(member)}</option>)}
                        </select>
                      </label>
                    ) : (
                      <span className="panel-note">Alocação: {allocationLabels.automatic}</span>
                    )}
                    <span className="panel-note">{forecast ? `Conclusão prevista a partir da criação: ${forecast}` : 'Sem previsão'}</span>
                    {example && <span className="panel-note">{example}</span>}
                    {richTask && (
                      <ol className="panel-task-stages" aria-label={`Etapas de ${line.title}`}>
                        {richTask.stages.map((stage) => (
                          <li key={stage.id}>
                            <span>{stage.order}. {stage.name}</span>
                            <span className="panel-note">{stage.does}</span>
                          </li>
                        ))}
                      </ol>
                    )}
                  </li>
                );
              })}
            </ol>
          )}
          {message('tasks')}

          {errors.form && <p className="panel-error" role="alert">{errors.form}</p>}
          <p className="panel-note" role="status">
            {fields.lines.length ? `${plural(fields.lines.length, 'tarefa será criada', 'tarefas serão criadas')}.` : 'Escolha um modelo para ver as tarefas.'}
          </p>
        </div>

        {reviewing && template && (
          <section className="new-task-review" aria-labelledby="new-expedition-review-title">
            <h3 id="new-expedition-review-title" ref={reviewHeading} tabIndex={-1}>Conferir expedição</h3>
            <p>Confira o que será criado. A versão do modelo não muda com esta operação.</p>
            <dl>
              <dt>Processo</dt><dd>{fields.cnj.trim()}</dd>
              <dt>Origem</dt><dd>{fields.origin.trim()}</dd>
              <dt>Determinação</dt><dd>{fields.determinationTitle.trim()}</dd>
              <dt>Prioridade</dt><dd>{priorityLabels[fields.priority]}</dd>
              <dt>Modelo</dt><dd>{template.name}</dd>
              <dt>Versão do modelo</dt><dd>{template.currentVersion}</dd>
              <dt>Origem do prazo</dt>
              <dd>Data inicial da expedição conjunta (criação deste conjunto) · dias corridos a partir desse instante</dd>
            </dl>
            <ol className="panel-tasks" aria-label="Prévia das tarefas">
              {fields.lines.map((line, index) => {
                const days = taskDays(line.days);
                const forecast = days ? forecastLabel(now, line.days) : null;
                const richTask = richTasks.find((task) => task.title === line.title);
                return (
                  <li key={index}>
                    <strong>{line.title}</strong>
                    <span className="panel-note">{days} dias · {lineAllocationSummary(line, members)}</span>
                    <span className="panel-note">{forecast ? `Conclusão prevista a partir da criação: ${forecast}` : 'Sem previsão'}</span>
                    {richTask && (
                      <ol className="panel-task-stages" aria-label={`Etapas de ${line.title}`}>
                        {richTask.stages.map((stage) => (
                          <li key={stage.id}>
                            <span>{stage.order}. {stage.name}</span>
                            <span className="panel-note">{stage.does}</span>
                          </li>
                        ))}
                      </ol>
                    )}
                  </li>
                );
              })}
            </ol>
            <p className="panel-note" role="status">
              {plural(fields.lines.length, 'tarefa será criada', 'tarefas serão criadas')}. {DEADLINE_DISCLAIMER}
            </p>
          </section>
        )}

        <div className="panel-actions">
          <Button appearance="subtle" onClick={requestClose} isDisabled={saving}>Cancelar</Button>
          {reviewing ? (
            <>
              <Button onClick={() => { setReviewing(false); window.requestAnimationFrame(() => cnjInput.current?.focus()); }} isDisabled={saving}>Voltar e editar</Button>
              <Button type="submit" appearance="primary" isDisabled={saving}>{saving ? 'Criando…' : 'Confirmar criação'}</Button>
            </>
          ) : (
            <Button type="submit" appearance="primary" isDisabled={saving || !template}>Revisar e criar</Button>
          )}
        </div>
      </form>
    </dialog>
  );
}
