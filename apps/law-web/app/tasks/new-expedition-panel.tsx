'use client';

import type { AssignmentCandidate } from './assignment-candidate';

import Button from '../action-button';
import {
  EXPEDITION_PRIORITIES,
  evaluateTemplateConditions,
  type ExpeditionPriority,
  type LawExpeditionFromTemplate,
  type LawExpeditionTemplate,
  type LawTaskModel,
} from '@fokus/contracts';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { LawApiError, lawGet, lawSend } from '../../lib/law-api';
import { DEADLINE_DISCLAIMER } from './deadline-presentation-model';
import { useExpeditionOptionCatalog } from './expedition-option-catalog';
import { plural, priorityLabels } from './format';
import './new-task-panel.css';
import { confirmDiscardEdits, focusFirstInvalid, listedErrors } from './panel-form';
import { ProcessBlock, useProcess } from './process-block';
import { forecastLabel, parseDays } from './schedule';
import { useNow } from './use-now';
import { StreamIcon } from '../stream-icon';

/** Somente leitura: prazo, pontuação, prioridade mínima e regra vêm do modelo; a criação não altera nada disso. */
type Line = { title: string; days: string; position: number; entry: 'always' | 'optional' | 'conditional'; question?: number;
  conditions?: readonly { question: number; answer: 'yes' | 'no'; join?: 'and' | 'or' }[] };

/** Condições da linha: as do modelo ou, nas versões antigas, a pergunta única com resposta sim. */
const conditionsOfLine = (line: Line) => line.conditions ?? (line.question !== undefined ? [{ question: line.question, answer: 'yes' as const }] : []);

/** Sempre entra; opcional entra se quem cria marcou; condicional entra se a resposta da pergunta foi sim. */
const enters = (line: Line, included: readonly number[], answers: readonly (boolean | null)[]): boolean =>
  line.entry === 'always' || (line.entry === 'optional' && included.includes(line.position))
  || (line.entry === 'conditional' && evaluateTemplateConditions(conditionsOfLine(line), answers) === true);

type Step = 'document' | 'tasks';

type Fields = {
  cnj: string;
  origin: string;
  priority: ExpeditionPriority;
  templateId: string;
  lines: Line[];
  /** Posições (de 1) das tarefas opcionais marcadas em Incluir. */
  included: number[];
  /** Resposta a cada pergunta do modelo: null enquanto não respondida. */
  answers: (boolean | null)[];
};

type Errors = Partial<Record<'cnj' | 'origin' | 'templateId' | 'tasks' | 'form', string>>;

const failures: Record<string, readonly [keyof Errors, string]> = {
  process_not_found: ['cnj', 'Não há processo cadastrado com este número, ou ele está fora do seu acesso.'],
  invalid_assignee: ['form', 'Nenhuma pessoa da unidade pôde receber uma das tarefas: não há regra de alocação que sirva nem servidor elegível para ler este processo. Revise as regras do modelo de tarefa ou a lotação da unidade.'],
  expedition_template_not_found: ['templateId', 'O modelo não está mais disponível.'],
  template_changed: ['templateId', 'O modelo ganhou uma nova versão. Feche o painel e abra novamente.'],
  invalid_expedition: ['form', 'A API recusou os dados informados. Revise os campos.'],
  permission_denied: ['form', 'Seu perfil não permite criar a expedição desta forma.'],
};

/** Diz a causa quando a API recusa por um motivo que a tela não conhece, em vez de só pedir que tente de novo. */
function unexpectedFailure(error: unknown): string {
  if (!(error instanceof LawApiError)) return 'Não foi possível criar a expedição por um erro inesperado nesta tela. Recarregue a página e tente de novo.';
  if (error.code === 'api_unreachable' || error.status === 0) return 'Não foi possível criar a expedição: a API não respondeu. Verifique a conexão e tente de novo.';
  if (error.status >= 500) return `Não foi possível criar a expedição: erro interno do servidor (${error.status}, ${error.code}). Nada foi gravado; informe o suporte com este código.`;
  return `Não foi possível criar a expedição: a API recusou o pedido (${error.status}, ${error.code}).`;
}

const currentTasks = (template: LawExpeditionTemplate | undefined) =>
  template?.versions.find((version) => version.number === template.currentVersion)?.tasks ?? [];

const linesOf = (template: LawExpeditionTemplate | undefined): Line[] =>
  currentTasks(template).map((task) => ({
    title: task.title, days: String(task.dueInDays), position: task.position, entry: task.entry ?? 'always',
    ...(task.question !== undefined ? { question: task.question } : {}),
    ...(task.conditions ? { conditions: task.conditions } : {}),
  }));

const questionsOf = (template: LawExpeditionTemplate | undefined): readonly string[] =>
  template?.versions.find((version) => version.number === template.currentVersion)?.questions ?? [];

/** A task of an expedition takes at least one day, as in the template. */
const taskDays = (value: string): number | null => parseDays(value) || null;

function validateDocumentStep(fields: Fields): Errors {
  const errors: Errors = {};
  if (!fields.cnj.trim()) errors.cnj = 'Informe o número do processo.';
  if (!fields.origin) errors.origin = 'Escolha a origem.';
  return errors;
}

function validate(fields: Fields): Errors {
  const errors: Errors = validateDocumentStep(fields);
  if (!fields.templateId) errors.templateId = 'Escolha o modelo.';
  else if (fields.answers.some((answer) => answer === null)) errors.tasks = 'Responda às perguntas do modelo.';
  return errors;
}

const priorityOfModel: Record<string, string> = { low: 'Baixa', medium: 'Média', high: 'Alta', urgent: 'Urgente', critical: 'Crítica' };

/** Etapas do fluxo próprio da tarefa, na versão atual do modelo (vindas do cadastro, nunca de uma lista fixa). */
const stagesOfModel = (model: LawTaskModel | undefined) =>
  model?.versions.find((item) => item.number === model.currentVersion)?.stages ?? [];

const modelOf = (models: readonly LawTaskModel[], title: string): LawTaskModel | undefined =>
  models.find((model) => model.status === 'active' && model.name === title);

/** Primeira regra do modelo em frase curta; sem modelo, vale a regra da tarefa e, na falta dela, o sorteio. */
function allocationOfModel(model: LawTaskModel | undefined): string {
  const version = model?.versions.find((item) => item.number === model.currentVersion);
  const rule = version?.rules[0];
  if (!rule) return 'Regra da tarefa, senão sorteio';
  const who = rule.criterion === 'user' ? 'servidor definido'
    : rule.criterion === 'role' ? (rule.role === 'lead' ? 'chefia' : 'servidores') : 'menor carga aberta';
  return `${who}${version.rules.length > 1 ? ` (+${version.rules.length - 1} regra${version.rules.length > 2 ? 's' : ''})` : ''}`;
}

export type NewExpeditionPanelProps = {
  spaceId: string;
  /** Null when the user cannot name assignees. */
  members: readonly AssignmentCandidate[] | null;
  canReadProcess: boolean;
  onCreated: () => void;
  onClose: () => void;
};

export function NewExpeditionPanel({ spaceId, canReadProcess, onCreated, onClose }: NewExpeditionPanelProps) {
  const base = `/workspaces/${encodeURIComponent(spaceId)}`;
  const dialog = useRef<HTMLDialogElement>(null);
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  const cnjInput = useRef<HTMLInputElement>(null);
  const errorSummary = useRef<HTMLDivElement>(null);
  const [templates, setTemplates] = useState<LawExpeditionTemplate[] | null>(null);
  const [taskModels, setTaskModels] = useState<LawTaskModel[]>([]);
  const [loadFailed, setLoadFailed] = useState(false);
  const [fields, setFields] = useState<Fields>(() => ({
    cnj: '', origin: '', priority: 'medium', templateId: '', lines: [], included: [], answers: [],
  }));
  const [errors, setErrors] = useState<Errors>({});
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [step, setStep] = useState<Step>('document');
  // The server counts the days from the submission, so an open panel must not keep yesterday as base.
  const now = useNow();
  const process = useProcess(fields.cnj, canReadProcess);
  const optionState = useExpeditionOptionCatalog(spaceId);
  const options = optionState.catalog;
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
    let active = true;
    // Os dados do modelo de tarefa só ilustram a tela; se faltarem, a criação segue com o que o modelo de expedição define.
    lawGet<LawTaskModel[]>(`${base}/task-models`).then((result) => { if (active) setTaskModels(result); }, () => undefined);
    return () => { active = false; };
  }, [base]);

  useEffect(() => {
    if (reviewing) reviewHeading.current?.focus();
  }, [reviewing]);

  const template = templates?.find((item) => item.id === fields.templateId);
  const questions = questionsOf(template);
  const activeLines = fields.lines.filter((line) => enters(line, fields.included, fields.answers));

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
        if (key === 'lines' || key === 'answers') delete rest.tasks;
        else delete rest[key as keyof Errors];
      }
      delete rest.form;
      return rest;
    });
  }

  function advance() {
    const found = validateDocumentStep(fields);
    setErrors(found);
    if (Object.keys(found).length) { focusErrors(); return; }
    setStep('tasks');
  }

  function beginReview() {
    const found = validate(fields);
    setErrors(found);
    if (Object.keys(found).length || !template) {
      // An error of the first step takes the person back to it; the summary then points at the field.
      if (Object.keys(validateDocumentStep(fields)).length) setStep('document');
      focusErrors();
      return;
    }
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
      templateId: template.id,
      templateVersion: template.currentVersion,
      ...(fields.included.length ? { includedPositions: fields.included } : {}),
      ...(questions.length ? { answers: fields.answers.map((answer) => answer === true) } : {}),
      // Prazo, pontuação e regra de alocação pertencem ao modelo; o servidor aplica a regra da tarefa e sorteia na falta dela.
    };
    setSaving(true);
    try {
      await lawSend('POST', `${base}/expeditions/from-template`, body);
      onCreated();
      onClose();
    } catch (error) {
      const [field, text] = (error instanceof LawApiError ? failures[error.code] : undefined) ?? ['form', unexpectedFailure(error)] as const;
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
    else if (step === 'document') advance();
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

        {!reviewing && (
          <ol className="expedition-steps" aria-label="Etapas da criação">
            <li aria-current={step === 'document' ? 'step' : undefined} className={step === 'document' ? 'is-current' : undefined}><b>1</b> Processo</li>
            <li aria-current={step === 'tasks' ? 'step' : undefined} className={step === 'tasks' ? 'is-current' : undefined}><b>2</b> Diligências</li>
          </ol>
        )}

        <div className="new-task-fields" hidden={reviewing}>
          <div className="expedition-step" hidden={step !== 'document'}>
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

          <label>Prioridade da expedição
            <select value={fields.priority} onChange={(event) => change({ priority: event.target.value as ExpeditionPriority })}>
              {EXPEDITION_PRIORITIES.map((priority) => <option key={priority} value={priority}>{priorityLabels[priority]}</option>)}
            </select>
          </label>
          </div>

          <div className="expedition-step" hidden={step !== 'tasks'}>

          <label>Modelo
            <select data-after-review value={fields.templateId} required disabled={!templates} {...described('templateId')}
              title={template ? `Versão vigente do modelo: ${template.currentVersion}. Esta criação usa essa versão; o modelo permanece inalterado.` : undefined}
              onChange={(event) => {
                const chosen = templates?.find((item) => item.id === event.target.value);
                change({ templateId: event.target.value, lines: linesOf(chosen), included: [], answers: questionsOf(chosen).map(() => null) });
              }}>
              <option value="">{templates ? 'Escolher modelo…' : 'Carregando modelos…'}</option>
              {templates?.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>
          {message('templateId')}
          {loadFailed && <p className="panel-error" role="alert">Não foi possível carregar os modelos.</p>}
          {optionState.status === 'failed' && <p className="panel-error" role="alert">Não foi possível carregar as opções de origem e determinação.</p>}
          {templates?.length === 0 && <p className="panel-note">Não há modelos ativos neste espaço.</p>}
          {questions.length > 0 && (
            <fieldset className="panel-questions">
              <legend>Perguntas do modelo</legend>
              {questions.map((text, index) => (
                <div key={index} className="panel-question" role="radiogroup" aria-label={text}>
                  <span>{text}</span>
                  {([['Sim', true], ['Não', false]] as const).map(([label, value]) => (
                    <label key={label}>
                      <input type="radio" name={`new-expedition-question-${index}`} checked={fields.answers[index] === value}
                        onChange={() => change({ answers: fields.answers.map((answer, position) => (position === index ? value : answer)) })} />
                      {label}
                    </label>
                  ))}
                </div>
              ))}
            </fieldset>
          )}

          {fields.lines.length > 0 && (
            <ul className="panel-task-list" aria-label="Tarefas do modelo">
              {fields.lines.map((line, index) => {
                const days = taskDays(line.days);
                const forecast = days ? forecastLabel(now, line.days)?.slice(0, 5) : null;
                const model = modelOf(taskModels, line.title);
                const current = model?.versions.find((item) => item.number === model.currentVersion);
                const stages = stagesOfModel(model);
                const enter = enters(line, fields.included, fields.answers);
                const answered = evaluateTemplateConditions(conditionsOfLine(line), fields.answers);
                const allocation = `Alocação: ${allocationOfModel(model)}`;
                return (
                  <li key={index} className={enter ? undefined : 'is-excluded'}>
                    <span className="panel-task-title">{line.title}</span>
                    <span className="panel-task-meta">
                      {line.entry === 'optional' && (
                        <label>
                          <input type="checkbox" aria-label={`Incluir ${line.title}`} checked={fields.included.includes(line.position)}
                            onChange={(event) => change({ included: event.target.checked ? [...fields.included, line.position] : fields.included.filter((value) => value !== line.position) })} />
                          Incluir
                        </label>
                      )}
                      {line.entry === 'conditional' && (
                        <span className={`panel-task-state ${answered === undefined ? 'is-waiting' : enter ? 'is-in' : 'is-out'}`}
                          title={conditionsOfLine(line).map((condition, position) => `${position > 0 ? (condition.join === 'or' ? ' ou ' : ' e ') : 'Entra se '}${questions[condition.question - 1] ?? ''}: ${condition.answer === 'yes' ? 'sim' : 'não'}`).join('')}>
                          {answered === undefined ? 'Aguarda resposta' : enter ? 'Entra' : 'Não entra'}
                        </span>
                      )}
                      {current && <span>{plural(current.points, 'pt', 'pts')} · {priorityOfModel[current.minimumPriority]}</span>}
                      <span role="img" aria-label={allocation} title={allocation}><StreamIcon name="Information-Circle--Streamline-Ultimate.png" /></span>
                    </span>
                    <span className="panel-task-due">{forecast ? `Conclusão prevista para ${forecast}` : 'Sem previsão'}</span>
                    {stages.length > 0 && (
                      <ol className="panel-task-stages" aria-label={`Etapas de ${line.title}`}>
                        {stages.map((stage) => (
                          <li key={stage.position}><span>{stage.position}. {stage.name}</span></li>
                        ))}
                      </ol>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          {message('tasks')}

          {errors.form && <p className="panel-error" role="alert">{errors.form}</p>}
          <p className="panel-note" role="status">
            {fields.lines.length ? `${plural(activeLines.length, 'tarefa será criada', 'tarefas serão criadas')}.` : 'Escolha um modelo para ver as tarefas.'}
          </p>
          </div>
        </div>

        {reviewing && template && (
          <section className="new-task-review" aria-labelledby="new-expedition-review-title">
            <h3 id="new-expedition-review-title" ref={reviewHeading} tabIndex={-1}>Conferir expedição</h3>
            <p>Confira o que será criado. A versão do modelo não muda com esta operação.</p>
            <dl>
              <dt>Processo</dt><dd>{fields.cnj.trim()}</dd>
              <dt>Origem</dt><dd>{fields.origin.trim()}</dd>
              <dt>Prioridade</dt><dd>{priorityLabels[fields.priority]}</dd>
              <dt>Modelo</dt><dd>{template.name}</dd>
              <dt>Versão do modelo</dt><dd>{template.currentVersion}</dd>
              <dt>Origem do prazo</dt>
              <dd>Data inicial da expedição conjunta (criação deste conjunto) · dias corridos a partir desse instante</dd>
            </dl>
            <ol className="panel-tasks" aria-label="Prévia das tarefas">
              {activeLines.map((line, index) => {
                const days = taskDays(line.days);
                const forecast = days ? forecastLabel(now, line.days) : null;
                const stages = stagesOfModel(modelOf(taskModels, line.title));
                return (
                  <li key={index}>
                    <strong>{line.title}</strong>
                    <span className="panel-note">{days} dias · alocação pela regra do modelo</span>
                    <span className="panel-note">{forecast ? `Conclusão prevista a partir da criação: ${forecast}` : 'Sem previsão'}</span>
                    {stages.length > 0 && (
                      <ol className="panel-task-stages" aria-label={`Etapas de ${line.title}`}>
                        {stages.map((stage) => (
                          <li key={stage.position}><span>{stage.position}. {stage.name}</span></li>
                        ))}
                      </ol>
                    )}
                  </li>
                );
              })}
            </ol>
            <p className="panel-note" role="status">
              {plural(activeLines.length, 'tarefa será criada', 'tarefas serão criadas')}. {DEADLINE_DISCLAIMER}
            </p>
          </section>
        )}

        <div className="panel-actions">
          <Button appearance="subtle" onClick={requestClose} isDisabled={saving}>Cancelar</Button>
          {reviewing ? (
            <>
              <Button onClick={() => { setReviewing(false); window.requestAnimationFrame(() => (step === 'document' ? cnjInput.current : dialog.current?.querySelector<HTMLElement>('select[data-after-review]'))?.focus()); }} isDisabled={saving}>Voltar e editar</Button>
              <Button type="submit" appearance="primary" isDisabled={saving}>{saving ? 'Criando…' : 'Confirmar criação'}</Button>
            </>
          ) : step === 'document' ? (
            <Button type="submit" appearance="primary">Avançar: diligências</Button>
          ) : (
            <>
              <Button onClick={() => setStep('document')}>Voltar ao processo</Button>
              <Button type="submit" appearance="primary" isDisabled={saving || !template}>Revisar e criar</Button>
            </>
          )}
        </div>
      </form>
    </dialog>
  );
}
