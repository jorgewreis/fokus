'use client';

import type { AssignmentCandidate } from './assignment-candidate';

import { Button, Dialog, fieldErrors, useConfirm, Icon } from '@fokus/ui';
import {
  EXPEDITION_PRIORITIES,
  evaluateTemplateConditions,
  templateSteps,
  type ExpeditionPriority,
  type LawExpeditionFromTemplate,
  type LawTaskDeadlineRule,
  type LawExpeditionTemplate,
  type LawExpeditionCondition,
  type LawTemplateQuestion,
  type LawTaskModel,
  type LawActMovement,
  type LawActMovements,
} from '@fokus/contracts';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import { LawApiError, lawSend } from '../../lib/law-api';
import { lawQuery } from '../../lib/law-query';
import { DEADLINE_DISCLAIMER } from './deadline-presentation-model';
import { useActs } from './act-catalog';
import { plural, priorityLabels } from './format';
import './new-task-panel.css';
import { confirmDiscardEdits, focusFirstInvalid, listedErrors } from './panel-form';
import { ProcessBlock, useProcess } from './process-block';
import { daysLabel } from '../templates/template-versions';
import { useDueForecasts, type DueTerm } from './due-forecast';
import { parseDays } from './schedule';
import { MOVEMENT_OPTION, movementLabel, movementsNote, movementWhen } from './origin-movements';
import './new-expedition-panel.css';

/** Somente leitura: prazo, pontuação, prioridade mínima e regra vêm do modelo; a criação não altera nada disso. */
type Line = { title: string; days: string; taskModelId?: string; deadlineRule?: LawTaskDeadlineRule; defenseTerm?: boolean; publicTerm?: boolean; position: number; entry: 'always' | 'optional' | 'conditional'; question?: number;
  conditions?: readonly LawExpeditionCondition[]; step: number };

/** Condições da linha: as do modelo ou, nas versões antigas, a pergunta única com resposta sim. */
const conditionsOfLine = (line: Line) => line.conditions ?? (line.question !== undefined ? [{ question: line.question, option: 1 }] : []);

/** Sempre entra; opcional entra se quem cria marcou; condicional entra conforme a resposta. */
const enters = (line: Line, included: readonly number[], answers: readonly (number | null)[]): boolean =>
  line.entry === 'always' || (line.entry === 'optional' && included.includes(line.position))
  || (line.entry === 'conditional' && evaluateTemplateConditions(conditionsOfLine(line), answers) === true);

type Step = 'document' | 'tasks';

type Fields = {
  cnj: string;
  origin: string;
  /** Chave da movimentação escolhida como origem; vazia quando o ato foi escolhido direto. */
  movement: string;
  /** Identificador da movimentação no sistema do tribunal, digitado por quem cria. */
  courtId: string;
  priority: ExpeditionPriority;
  templateId: string;
  lines: Line[];
  /** Posições (de 1) das tarefas opcionais marcadas em Incluir. */
  included: number[];
  /** Opção escolhida (de 1) em cada pergunta do modelo: null enquanto não respondida. */
  answers: (number | null)[];
};

type Errors = Partial<Record<'cnj' | 'origin' | 'courtId' | 'templateId' | 'tasks' | 'form', string>>;

const failures: Record<string, readonly [keyof Errors, string]> = {
  process_not_found: ['cnj', 'Este processo já existe, mas está fora do seu acesso.'],
  origin_movement_unavailable: ['origin', 'A movimentação escolhida mudou na última consulta ao DataJud. Escolha a origem de novo.'],
  invalid_assignee: ['form', 'Nenhuma pessoa da unidade pôde receber uma das tarefas: não há regra de alocação que sirva nem servidor elegível para ler este processo. Revise as regras do modelo de tarefa ou a lotação da unidade.'],
  expedition_template_not_found: ['templateId', 'O modelo não está mais disponível.'],
  template_changed: ['templateId', 'O modelo ganhou uma nova versão. Feche o painel e abra novamente.'],
  invalid_expedition: ['form', 'A API recusou os dados informados. Revise os campos.'],
  permission_denied: ['form', 'Seu perfil não permite criar a expedição desta forma.'],
  expedition_catalog_conflict: ['form', 'O catálogo de tipos e fluxos desta unidade está inconsistente e a criação foi recusada. Nada foi gravado; informe o suporte com o código ao final.'],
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

const linesOf = (template: LawExpeditionTemplate | undefined): Line[] => {
  const steps = templateSteps(currentTasks(template));
  return currentTasks(template).map((task, index) => ({
    step: steps[index]!,
    title: task.title, days: String(task.dueInDays), position: task.position, entry: task.entry ?? 'always',
    ...(task.taskModelId ? { taskModelId: task.taskModelId } : {}), ...(task.deadlineRule ? { deadlineRule: task.deadlineRule } : {}), ...(task.defenseTerm ? { defenseTerm: true } : {}), ...(task.publicTerm ? { publicTerm: true } : {}),
    ...(task.question !== undefined ? { question: task.question } : {}),
    ...(task.conditions ? { conditions: task.conditions } : {}),
  }));
};

const questionsOf = (template: LawExpeditionTemplate | undefined): readonly LawTemplateQuestion[] =>
  template?.versions.find((version) => version.number === template.currentVersion)?.questions ?? [];

function withTemplate(templates: readonly LawExpeditionTemplate[], templateId: string): Pick<Fields, 'templateId' | 'lines' | 'included' | 'answers'> {
  const chosen = templates.find((item) => item.id === templateId);
  return { templateId, lines: linesOf(chosen), included: [], answers: questionsOf(chosen).map(() => null) };
}

/** A task of an expedition takes at least one day, as in the template. */
const taskDays = (value: string): number | null => parseDays(value) || null;
const termOf = (line: Line, cnj: string): DueTerm | null => { const days = taskDays(line.days); return days ? { days, rule: line.deadlineRule, defense: line.defenseTerm, publicTerm: line.publicTerm, cnj } : null; };

function validateDocumentStep(fields: Fields): Errors {
  const errors: Errors = {};
  if (!fields.cnj.trim()) errors.cnj = 'Informe o número do processo.';
  if (!fields.origin) errors.origin = 'Escolha o ato de origem.';
  if (fields.movement && !/^\d{0,20}$/.test(fields.courtId.trim())) errors.courtId = 'O id da movimentação só tem números, até 20.';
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

const modelOf = (models: readonly LawTaskModel[], line: Line): LawTaskModel | undefined =>
  models.find((model) => model.status === 'active' && (line.taskModelId ? model.id === line.taskModelId : model.name === line.title));

/** Primeira regra do modelo em frase curta; sem modelo, vale a regra da tarefa e, na falta dela, o sorteio. */
function allocationOfModel(model: LawTaskModel | undefined): string {
  const version = model?.versions.find((item) => item.number === model.currentVersion);
  if (version?.sectorId) return 'setor da tarefa';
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
  /** Processo já preenchido, para quem chega da ficha do processo. */
  initialCnj?: string;
  onCreated: () => void;
  onClose: () => void;
};

const noTaskModels: LawTaskModel[] = [];

export function NewExpeditionPanel({ spaceId, canReadProcess, initialCnj = '', onCreated, onClose }: NewExpeditionPanelProps) {
  const base = `/workspaces/${encodeURIComponent(spaceId)}`;
  const dialog = useRef<HTMLDialogElement>(null);
  const confirm = useConfirm();
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  const cnjInput = useRef<HTMLInputElement>(null);
  const errorSummary = useRef<HTMLDivElement>(null);
  const [fields, setFields] = useState<Fields>(() => ({
    cnj: initialCnj.slice(0, 25), origin: '', movement: '', courtId: '', priority: 'medium', templateId: '', lines: [], included: [], answers: [],
  }));
  const [errors, setErrors] = useState<Errors>({});
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [step, setStep] = useState<Step>('document');
  // The server counts the days from the submission, so an open panel must not keep yesterday as base.
  const process = useProcess(fields.cnj, canReadProcess);
  // A falha aqui não impede a criação: o ato continua podendo ser escolhido na lista.
  const movementsQuery = useQuery({ ...lawQuery<LawActMovements>(`/processes/${encodeURIComponent(fields.cnj.trim())}/act-movements`), enabled: process.status === 'found', retry: false, staleTime: 0 });
  const movements: readonly LawActMovement[] = process.status === 'found' ? movementsQuery.data?.movements ?? [] : [];
  const movement = movements.find((item) => item.key === fields.movement);
  const actsQuery = useActs();
  const acts = actsQuery.data?.acts ?? [];
  const summary = listedErrors(errors);

  const templatesQuery = useQuery({
    ...lawQuery<LawExpeditionTemplate[]>(`${base}/expedition-templates`),
    select: (list) => list.filter((template) => template.status === 'active'),
  });
  const templates = templatesQuery.data ?? null;
  // O ato sugere o modelo, mesmo que os modelos cheguem depois da escolha. A sugestão troca com o ato e nunca passa por cima de um modelo escolhido à mão.
  const [picked, setPicked] = useState(false);
  const suggestion = templates?.find((item) => item.id === acts.find((entry) => entry.act === fields.origin)?.templateId)?.id ?? '';
  if (templates && !picked && fields.templateId !== suggestion) setFields((value) => ({ ...value, ...withTemplate(templates, suggestion) }));
  const loadFailed = templatesQuery.isError && !templatesQuery.data;
  // Os dados do modelo de tarefa só ilustram a tela; se faltarem, a criação segue com o que o modelo de expedição define.
  const taskModels = useQuery({ ...lawQuery<LawTaskModel[]>(`${base}/task-models`), retry: false }).data ?? noTaskModels;

  useEffect(() => {
    if (reviewing) reviewHeading.current?.focus();
  }, [reviewing]);

  const template = templates?.find((item) => item.id === fields.templateId);
  const questions = questionsOf(template);
  const activeLines = fields.lines.filter((line) => enters(line, fields.included, fields.answers));
  const firstStep = Math.min(...activeLines.map((line) => line.step));
  // Só o primeiro passo começa agora; a data vem do servidor, que conhece a Agenda da unidade.
  const forecast = useDueForecasts(spaceId, reviewing ? fields.lines.filter((line) => line.step <= firstStep).flatMap((line) => termOf(line, fields.cnj) ?? []) : []);

  async function requestClose() {
    if (saving) return;
    if (!(await confirmDiscardEdits(dirty, confirm))) return;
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
      ...(fields.movement ? { originMovement: { key: fields.movement, ...(fields.courtId.trim() ? { courtId: fields.courtId.trim() } : {}) } } : {}),
      priority: fields.priority,
      templateId: template.id,
      templateVersion: template.currentVersion,
      ...(fields.included.length ? { includedPositions: fields.included } : {}),
      ...(questions.length ? { answers: fields.answers.map((answer) => answer ?? 0) } : {}),
      // Prazo, pontuação e regra de alocação pertencem ao modelo; o servidor aplica a regra da tarefa e sorteia na falta dela.
    };
    setSaving(true);
    try {
      await lawSend('POST', `${base}/expeditions/from-template`, body);
      onCreated();
      onClose();
    } catch (error) {
      const known = error instanceof LawApiError ? failures[error.code] : undefined;
      const [field, text] = known
        ? [known[0], error instanceof LawApiError && error.detail ? `${known[1]} (${error.detail})` : known[1]] as const
        : ['form', unexpectedFailure(error)] as const;
      setReviewing(false);
      // O campo recusado pode estar na primeira etapa, que fica escondida durante a conferência.
      if (field === 'cnj' || field === 'origin') setStep('document');
      if (error instanceof LawApiError && error.code === 'origin_movement_unavailable') {
        setFields((value) => ({ ...value, origin: '', movement: '', courtId: '' }));
        void movementsQuery.refetch();
      }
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

  const { described, message } = fieldErrors('new-expedition', errors);

  return (
    <Dialog ref={dialog} className="task-panel law-panel" aria-labelledby="new-expedition-title" onDismiss={onClose}
      canDismiss={() => !saving && confirmDiscardEdits(dirty, confirm)}>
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
              onChange={(event) => change({ cnj: event.target.value, ...(fields.movement ? { origin: '', movement: '', courtId: '' } : {}) })} />
          </label>
          {message('cnj')}
          <ProcessBlock state={process} />

          <label>Ato de origem
            <select value={fields.movement ? MOVEMENT_OPTION + fields.movement : fields.origin} required {...described('origin')} onChange={(event) => {
              const chosen = movements.find((item) => MOVEMENT_OPTION + item.key === event.target.value);
              change({ origin: chosen?.act ?? event.target.value, movement: chosen?.key ?? '', courtId: '' });
            }}>
              <option value="">Escolher ato…</option>
              {movements.length > 0 && (
                <optgroup label="Movimentações do processo (DataJud)">
                  {movements.map((item) => <option key={item.key} value={MOVEMENT_OPTION + item.key}>{movementLabel(item)}</option>)}
                </optgroup>
              )}
              {movements.length > 0
                ? <optgroup label="Todos os atos">{acts.map((item) => <option key={item.act} value={item.act}>{item.act}</option>)}</optgroup>
                : acts.map((item) => <option key={item.act} value={item.act}>{item.act}</option>)}
            </select>
          </label>
          {message('origin')}
          {process.status === 'found' && !movement && <p className="panel-note" role="status">{movementsNote(movementsQuery)}</p>}
          {movement && movement.expeditions > 0 && (
            <p className="panel-note" role="status"><b>Atenção:</b> esta movimentação já gerou {plural(movement.expeditions, 'expedição', 'expedições')}. Confira antes de criar outra.</p>
          )}
          {movement && (
            <>
              <label>Id da movimentação no sistema do tribunal (opcional)
                <input value={fields.courtId} inputMode="numeric" maxLength={20} autoComplete="off" {...described('courtId')}
                  onChange={(event) => change({ courtId: event.target.value })} />
              </label>
              {message('courtId')}
            </>
          )}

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
                setPicked(true);
                change(withTemplate(templates ?? [], event.target.value));
              }}>
              <option value="">{templates ? 'Escolher modelo…' : 'Carregando modelos…'}</option>
              {templates?.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>
          {message('templateId')}
          {loadFailed && <p className="panel-error" role="alert">Não foi possível carregar os modelos.</p>}
          {actsQuery.isError && !actsQuery.data && <p className="panel-error" role="alert">Não foi possível carregar os atos.</p>}
          {templates?.length === 0 && <p className="panel-note">Não há modelos ativos neste espaço.</p>}
          {questions.length > 0 && (
            <fieldset className="panel-questions">
              <legend>Perguntas do modelo</legend>
              {questions.map(({ text, options }, index) => (
                <div key={index} className="panel-question" role="radiogroup" aria-label={text} style={{ '--option': Math.max(...options.map((label) => label.length)) } as CSSProperties}>
                  <span>{text}</span>
                  {options.map((label, at) => (
                    <label key={label}>
                      <input type="radio" name={`new-expedition-question-${index}`} checked={fields.answers[index] === at + 1}
                        onChange={() => change({ answers: fields.answers.map((answer, position) => (position === index ? at + 1 : answer)) })} />
                      {label}
                    </label>
                  ))}
                </div>
              ))}
            </fieldset>
          )}

          {message('tasks')}

          {errors.form && <p className="panel-error" role="alert">{errors.form}</p>}
          <p className="panel-note" role="status">
            {fields.lines.length ? 'As tarefas que serão criadas aparecem na conferência, antes da criação.' : 'Escolha um modelo para continuar.'}
          </p>
          </div>
        </div>

        {reviewing && template && (
          <section className="new-task-review" aria-labelledby="new-expedition-review-title">
            <h3 id="new-expedition-review-title" ref={reviewHeading} tabIndex={-1}>Conferir expedição</h3>
            <p>As tarefas seguem esta ordem. As do primeiro passo começam agora; as outras são liberadas quando o passo anterior termina.</p>
            <dl>
              <dt>Processo</dt><dd>{fields.cnj.trim()}</dd>
              <dt>Origem</dt><dd>{fields.origin.trim()}</dd>
              {movement && <><dt>Movimentação</dt><dd>{movement.title}, {movementWhen(movement.at)}{fields.courtId.trim() && ` (id ${fields.courtId.trim()})`}</dd></>}
              <dt>Prioridade</dt><dd>{priorityLabels[fields.priority]}</dd>
              <dt>Modelo</dt><dd>{template.name}</dd>
              <dt>Versão do modelo</dt><dd>{template.currentVersion}</dd>
              <dt>Origem do prazo</dt>
              <dd>Liberação de cada tarefa, com a contagem do modelo dela</dd>
            </dl>
            <ul className="panel-task-list" aria-label="Tarefas da sequência">
              {fields.lines.filter((line) => line.entry === 'optional' || enters(line, fields.included, fields.answers)).map((line) => {
                const days = taskDays(line.days);
                const term = termOf(line, fields.cnj);
                const model = modelOf(taskModels, line);
                const current = model?.versions.find((item) => item.number === model.currentVersion);
                const stages = stagesOfModel(model);
                const enter = enters(line, fields.included, fields.answers);
                const allocation = `Alocação: ${allocationOfModel(model)}`;
                return (
                  <li key={line.position} className={enter ? undefined : 'is-excluded'}>
                    <span className="panel-task-title"><b className="panel-task-step" title={`Passo ${line.step}`}>{line.step}</b> {line.title}</span>
                    <span className="panel-task-meta">
                      {line.entry === 'optional' && (
                        <label>
                          <input type="checkbox" aria-label={`Incluir ${line.title}`} checked={fields.included.includes(line.position)} disabled={saving}
                            onChange={(event) => change({ included: event.target.checked ? [...fields.included, line.position] : fields.included.filter((value) => value !== line.position) })} />
                          Incluir
                        </label>
                      )}
                      {current && <span>{plural(current.points, 'pt', 'pts')} · {priorityOfModel[current.minimumPriority]}</span>}
                      <span role="img" aria-label={allocation} data-tip={allocation}><Icon name="info" /></span>
                    </span>
                    <span className="panel-task-due">{line.step > firstStep ? `Prazo de ${daysLabel(days ?? 0, line.deadlineRule)}, a partir da liberação`
                      : term ? forecast(term).text : 'Sem previsão'}</span>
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
            <p className="panel-note" role="status">
              {plural(activeLines.length, 'tarefa', 'tarefas')} na sequência, {plural(activeLines.filter((line) => line.step === firstStep).length, 'começa', 'começam')} agora. {DEADLINE_DISCLAIMER}
            </p>
          </section>
        )}

        <div className="panel-actions">
          <Button action="cancel" onClick={() => void requestClose()} isDisabled={saving}>Cancelar</Button>
          {reviewing ? (
            <>
              <Button action="back" onClick={() => { setReviewing(false); window.requestAnimationFrame(() => (step === 'document' ? cnjInput.current : dialog.current?.querySelector<HTMLElement>('select[data-after-review]'))?.focus()); }} isDisabled={saving}>Voltar e editar</Button>
              <Button action="confirm" type="submit" isDisabled={saving}>{saving ? 'Criando…' : 'Confirmar criação'}</Button>
            </>
          ) : step === 'document' ? (
            <Button action="advance" type="submit">Avançar: diligências</Button>
          ) : (
            <>
              <Button action="back" onClick={() => setStep('document')}>Voltar ao processo</Button>
              <Button action="advance" type="submit" isDisabled={saving || !template}>Revisar e criar</Button>
            </>
          )}
        </div>
      </form>
    </Dialog>
  );
}
