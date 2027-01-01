'use client';

import { Button, Icon, useConfirm } from '@fokus/ui';
import { LAW_TASK_DEADLINE_RULE_LABELS, LAW_TASK_DEADLINE_RULES, LAW_TEMPLATE_SUGGESTIONS, YES_NO_OPTIONS, type LawDeadlineRule, type LawTaskDeadlineRule, type LawExpeditionTemplate, type LawExpeditionTemplateDraft, type LawExpeditionTemplateDraftContent,
  type LawTaskModel, type LawTaskPriority, type LawTemplateQuestion, type LawTemplateSuggestion } from '@fokus/contracts';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { courtDay, daysBetween, formatCourtDate } from '../../lib/dates';
import { lawSend } from '../../lib/law-api';
import { invalidateLaw } from '../../lib/law-query';
import { useDebouncedValue } from '../../lib/use-debounced-value';
import { saveActs, useActs, withSuggestion } from '../tasks/act-catalog';
import { plural } from '../tasks/format';
import { ControlListField } from './control-list-field';
import { NumberTypeField } from './number-type-field';
import { TermOwnerField } from './term-owner-field';
import { PerformerField, usePerformers } from './performer-field';
import { noPerformer, performerInput, performerOf, performerProblem, PRIORITIES, PRIORITY_NAMES, termOwnerOf } from './task-model-form';
import { draftsPath, messageFor, templatesPath } from './template-messages';
import { daysLabel, draftFromVersion, ENTRY_NAMES, entryText, firstUnjoined, MAX_CONDITIONS, MAX_OPTIONS, MAX_QUESTIONS, MAX_TEMPLATE_TASKS, movedTask, stepsOf, tasksPayload, validateDraft,
  withFirstAlone, withoutOption, withoutQuestion, type DraftCondition, type DraftTask, type TaskEntry } from './template-versions';
import './template-builder.css';

type Draft = { name: string; act: string; minimumPriority: LawTaskPriority; overdueDaysPerLevel: number; tasks: DraftTask[]; questions: LawTemplateQuestion[]; suggestion?: string };
const OVERDUE_CHOICES = [1, 2, 3, 5, 7, 10, 15, 30];
const NEW_TASK = 'new';

const contentOf = (draft: Draft): LawExpeditionTemplateDraftContent => ({ name: draft.name, ...(draft.act ? { act: draft.act } : {}), minimumPriority: draft.minimumPriority,
  overdueDaysPerLevel: draft.overdueDaysPerLevel, tasks: tasksPayload(draft.tasks), questions: draft.questions, ...(draft.suggestion ? { suggestion: draft.suggestion } : {}) });

/** Prazo e contagem são os que o modelo de tarefa tem agora; o rascunho guarda só qual é ele. */
function withModelTerms(task: DraftTask, models: readonly LawTaskModel[]): DraftTask {
  const model = models.find((item) => (task.taskModelId ? item.id === task.taskModelId : item.name === task.title));
  const current = model?.versions.find((version) => version.number === model.currentVersion);
  return current ? { ...task, dueInDays: current.maximumDays, deadlineRule: current.deadlineRule } : task;
}

function initialDraft(base: LawExpeditionTemplate | null, saved: LawExpeditionTemplateDraft | null, suggestion: LawTemplateSuggestion | null, act: string, models: readonly LawTaskModel[]): Draft {
  const content: LawExpeditionTemplateDraftContent | undefined = saved?.content ?? (suggestion ? { name: suggestion.name, tasks: suggestion.tasks, questions: suggestion.questions, suggestion: suggestion.key } : undefined);
  const version = base?.versions.find((item) => item.number === base.currentVersion);
  return {
    name: content?.name ?? base?.name ?? '', act: content ? content.act ?? '' : act,
    minimumPriority: (content ?? version)?.minimumPriority ?? 'low', overdueDaysPerLevel: (content ?? version)?.overdueDaysPerLevel ?? 5,
    tasks: draftFromVersion((content ?? version)?.tasks ?? []).map((task) => withModelTerms(task, models)), questions: [...((content ?? version)?.questions ?? [])],
    ...(content?.suggestion ? { suggestion: content.suggestion } : {}),
  };
}

/** Monta um modelo de expedição: tarefas em sequência, perguntas e a previsão de datas. Grava o rascunho sozinho; só vale depois de publicado. */
export function TemplateBuilder(props: {
  spaceId: string; base: LawExpeditionTemplate | null; draft: LawExpeditionTemplateDraft | null; suggestion?: LawTemplateSuggestion | null; taskModels: readonly LawTaskModel[] | null; onClose: (message?: string) => void;
}) {
  const acts = useActs();
  // O ato que sugere o modelo faz parte do ponto de partida: o formulário espera por ele.
  if (!props.taskModels || (!acts.data && !acts.isError)) return <p className="panel-note" role="status">Abrindo o modelo…</p>;
  return <Builder {...props} taskModels={props.taskModels} suggestedBy={acts.data?.acts.find((item) => item.templateId === props.base?.id && props.base)?.act ?? ''} />;
}

function Builder({ spaceId, base, draft: saved, suggestion = null, taskModels, suggestedBy, onClose }: {
  spaceId: string; base: LawExpeditionTemplate | null; draft: LawExpeditionTemplateDraft | null; suggestion?: LawTemplateSuggestion | null; taskModels: readonly LawTaskModel[]; suggestedBy: string; onClose: (message?: string) => void;
}) {
  const confirm = useConfirm();
  const acts = useActs().data?.acts ?? [];
  const [draftId] = useState(() => saved?.id ?? crypto.randomUUID());
  const [draft, setDraft] = useState<Draft>(() => initialDraft(base, saved, suggestion, suggestedBy, taskModels));
  const [editing, setEditing] = useState<number | null>(null);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState<'idle' | 'saving' | 'saved' | 'failed'>(saved ? 'saved' : 'idle');
  const models = taskModels.filter((model) => model.status === 'active');
  const modelOf = (task: DraftTask) => taskModels.find((model) => (task.taskModelId ? model.id === task.taskModelId : model.name === task.title));
  const { nameOf } = usePerformers(spaceId);
  const versionOf = (task: DraftTask) => { const model = modelOf(task); return model?.versions.find((version) => version.number === model.currentVersion); };

  // O rascunho é gravado um instante depois da última mudança, uma gravação de cada vez, e uma última ao sair.
  const draftPath = `${draftsPath(spaceId)}/${encodeURIComponent(draftId)}`;
  const content = JSON.stringify(contentOf(draft));
  const stored = useRef(content);
  const queue = useRef<Promise<boolean>>(Promise.resolve(true));
  function store(): Promise<boolean> {
    if (stored.current === content) return queue.current;
    stored.current = content;
    setSaving('saving');
    queue.current = queue.current.then(async () => {
      try { await lawSend('PUT', draftPath, { templateId: base?.id ?? null, content: JSON.parse(content) }); setSaving('saved'); return true; }
      catch (error) { stored.current = ''; setSaving('failed'); setProblem(messageFor(error)); return false; }
    });
    return queue.current;
  }
  const storeLatest = useRef(store);
  useEffect(() => { storeLatest.current = store; });
  useEffect(() => {
    if (stored.current === content) return undefined;
    const timer = window.setTimeout(() => void storeLatest.current(), 900);
    return () => window.clearTimeout(timer);
  }, [content]);

  const change = (patch: Partial<Draft>) => setDraft((current) => ({ ...current, ...patch }));
  const setTasks = (update: (tasks: DraftTask[]) => DraftTask[]) => setDraft((current) => ({ ...current, tasks: withFirstAlone(update(current.tasks)) }));
  const setTask = (index: number, patch: Partial<DraftTask>) => setTasks((tasks) => tasks.map((task, position) => (position === index ? { ...task, ...patch } : task)));
  const setQuestion = (index: number, patch: Partial<LawTemplateQuestion>) => change({ questions: draft.questions.map((question, position) => (position === index ? { ...question, ...patch } : question)) });

  const touched = () => saving !== 'idle' || stored.current !== content;
  async function leave() {
    const keeps = touched();
    setBusy(true);
    // Sem conseguir gravar, a pessoa fica na tela com o que montou.
    if (await store()) onClose(keeps ? 'Rascunho guardado.' : undefined); else setBusy(false);
  }
  async function discard() {
    const kept = touched();
    if (kept && !await confirm({ title: 'Descartar o rascunho?', message: base ? `A versão ${base.currentVersion} continua valendo.` : 'O que foi montado se perde.', confirmLabel: 'Descartar', tone: 'danger' })) return;
    setBusy(true);
    try {
      // Nada mais a gravar: a última mudança também é descartada.
      stored.current = content;
      await queue.current;
      if (kept) await lawSend('DELETE', draftPath);
      onClose(kept ? 'Rascunho descartado.' : undefined);
    } catch (error) { setProblem(messageFor(error)); setBusy(false); }
  }
  async function publish() {
    const invalid = validateDraft(draft.name, draft.tasks, draft.questions) ?? (draft.tasks.some((task) => !modelOf(task)) ? 'Há tarefa fora do cadastro. Escolha uma da lista ou crie-a.' : null);
    if (invalid) { setProblem(invalid); return; }
    setBusy(true); setProblem('');
    try {
      // A publicação leva tudo: gravar o rascunho agora só o faria voltar depois.
      stored.current = content;
      await queue.current;
      const body = { name: draft.name.trim(), tasks: tasksPayload(draft.tasks), questions: draft.questions.map((question) => ({ text: question.text.trim(), options: question.options.map((option) => option.trim()) })),
        minimumPriority: draft.minimumPriority, overdueDaysPerLevel: draft.overdueDaysPerLevel, draftId, ...(!base && draft.suggestion ? { suggestion: draft.suggestion } : {}) };
      const response = await lawSend('POST', base ? `${templatesPath(spaceId)}/${encodeURIComponent(base.id)}/versions` : templatesPath(spaceId), body);
      const published = await response.json() as LawExpeditionTemplate;
      void invalidateLaw(templatesPath(spaceId));
      let message = `Modelo ${published.name} publicado, versão ${published.currentVersion}.`;
      if (draft.act !== suggestedBy) {
        // A sugestão mora no ato. Se ela falhar, o modelo já está publicado: o aviso diz o que falta.
        try { await suggest(published.id); } catch { message += ' O ato que o sugere não foi salvo: escolha o modelo na tela Atos.'; }
      }
      onClose(message);
    } catch (error) { stored.current = ''; setProblem(messageFor(error)); setBusy(false); }
  }
  async function suggest(templateId: string) {
    await saveActs(withSuggestion(acts, templateId, suggestedBy, draft.act));
  }

  const steps = stepsOf(draft.tasks);
  const note = LAW_TEMPLATE_SUGGESTIONS.find((item) => item.key === draft.suggestion)?.note;
  return (
    <div className="builder">
      <header className="tasks-heading templates-heading">
        <div>
          <h1>{draft.name.trim() || 'Novo modelo'}</h1>
          <p>{base ? `Rascunho da versão ${base.currentVersion + 1}. A versão ${base.currentVersion} continua valendo até você publicar.` : 'Rascunho. O modelo só aparece na criação de expedições depois de publicado.'}{' '}
            <span role="status">{saving === 'saving' ? 'Salvando…' : saving === 'saved' ? 'Rascunho salvo.' : saving === 'failed' ? 'Rascunho não salvo.' : ''}</span></p>
        </div>
        <span className="templates-buttons">
          <Button action="back" onClick={() => void leave()} isDisabled={busy}>Voltar</Button>
          <Button action="cancel" onClick={() => void discard()} isDisabled={busy}>Descartar</Button>
          <Button action="confirm" onClick={() => void publish()} isDisabled={busy}>Publicar</Button>
        </span>
      </header>
      {problem && <p className="tasks-alert" role="alert">{problem}</p>}
      {note && <p className="panel-note">{note} Confira as tarefas e os prazos antes de publicar. A tarefa marcada como fora do cadastro precisa ser criada ou trocada por uma da unidade.</p>}

      <section className="builder-card builder-basics" aria-label="Dados do modelo">
        <label>Nome<input value={draft.name} maxLength={160} onChange={(event) => change({ name: event.target.value })} /></label>
        <label>Ato que sugere
          <select value={draft.act} onChange={(event) => change({ act: event.target.value })}>
            <option value="">Nenhum</option>
            {acts.map((item) => <option key={item.act} value={item.act}>{item.act}</option>)}
          </select>
        </label>
        <label>Prioridade mínima
          <select value={draft.minimumPriority} onChange={(event) => change({ minimumPriority: event.target.value as LawTaskPriority })}>
            {PRIORITIES.map((priority) => <option key={priority} value={priority}>{PRIORITY_NAMES[priority]}</option>)}
          </select>
        </label>
        <label>Atraso sobe a cada
          <select value={draft.overdueDaysPerLevel} onChange={(event) => change({ overdueDaysPerLevel: Number(event.target.value) })}>
            {[...new Set([...OVERDUE_CHOICES, draft.overdueDaysPerLevel])].sort((one, other) => one - other).map((days) => <option key={days} value={days}>{plural(days, 'dia', 'dias')}</option>)}
          </select>
        </label>
      </section>

      <div className="builder-columns">
        <section className="builder-card" aria-label="Tarefas do modelo">
          <h2>Tarefas, na ordem em que serão feitas</h2>
          {draft.tasks.length === 0 && <p className="panel-note">Comece pela primeira tarefa. As próximas são liberadas quando a anterior termina.</p>}
          <ol className="builder-steps">
            {steps.map((group) => (
              <li key={group.step}>
                <span className="builder-steps__n" aria-hidden="true">{group.step}</span>
                {group.tasks.length > 1 && <p className="builder-steps__together"><Icon name="layers" /> Feitas ao mesmo tempo</p>}
                {group.tasks.map(({ task, index }) => (
                  <TaskCard key={index} index={index} task={task} total={draft.tasks.length} models={models} known={Boolean(modelOf(task))} version={versionOf(task)} questions={draft.questions}
                    withNext={Boolean(draft.tasks[index + 1]?.startsWithPrevious)} open={editing === index} spaceId={spaceId}
                    onOpen={(next) => setEditing(next ? index : null)} onChange={(patch) => setTask(index, patch)}
                    onWithNext={(value) => setTask(index + 1, { startsWithPrevious: value })}
                    onMove={(delta) => { setTasks((tasks) => movedTask(tasks, index, delta)); setEditing(null); }}
                    onRemove={() => { setTasks((tasks) => tasks.filter((_, position) => position !== index)); setEditing(null); }} />
                ))}
              </li>
            ))}
          </ol>
          <Button action="add" isDisabled={draft.tasks.length >= MAX_TEMPLATE_TASKS}
            onClick={() => { setTasks((tasks) => [...tasks, { title: '', dueInDays: 1 }]); setEditing(draft.tasks.length); }}>Adicionar tarefa</Button>

          <section className="builder-questions" aria-label="Perguntas do modelo">
            <h2>Perguntas a quem cria a expedição</h2>
            <p className="panel-note">A resposta define quais tarefas entram. Ela pode mudar até a sequência chegar à primeira tarefa que depende dela.</p>
            {draft.questions.map((question, index) => (
              <QuestionEditor key={index} index={index} question={question} onChange={(patch) => setQuestion(index, patch)}
                onRemoveOption={(option) => setDraft((current) => ({ ...current, tasks: withoutOption(current.tasks, index, option + 1),
                  questions: current.questions.map((item, position) => (position === index ? { ...item, options: item.options.filter((_, at) => at !== option) } : item)) }))}
                onRemove={() => setDraft((current) => ({ ...current, tasks: withoutQuestion(current.tasks, index), questions: current.questions.filter((_, position) => position !== index) }))} />
            ))}
            <Button action="add" isDisabled={draft.questions.length >= MAX_QUESTIONS} onClick={() => change({ questions: [...draft.questions, { text: '', options: [...YES_NO_OPTIONS] }] })}>Adicionar pergunta</Button>
          </section>
        </section>
        <Forecast spaceId={spaceId} tasks={draft.tasks} pointsOf={(task) => versionOf(task)?.points ?? 0} doerOf={(task) => { const performer = performerOf(versionOf(task) ?? { rules: [] }); return performer ? nameOf(performer) : null; }} questions={draft.questions} />
      </div>
    </div>
  );
}

function TaskCard({ index, task, total, models, known, version, questions, withNext, open, spaceId, onOpen, onChange, onWithNext, onMove, onRemove }: {
  index: number; task: DraftTask; total: number; models: readonly LawTaskModel[]; known: boolean; version: LawTaskModel['versions'][number] | undefined; questions: readonly LawTemplateQuestion[];
  withNext: boolean; open: boolean; spaceId: string; onOpen: (open: boolean) => void; onChange: (patch: Partial<DraftTask>) => void; onWithNext: (value: boolean) => void;
  onMove: (delta: number) => void; onRemove: () => void;
}) {
  const name = task.title || `Tarefa ${index + 1}`;
  const entry = task.entry ?? 'always';
  const [creating, setCreating] = useState(false);
  const { nameOf } = usePerformers(spaceId);
  const performer = version && performerOf(version);
  const choose = (model: LawTaskModel) => {
    const current = model.versions.find((item) => item.number === model.currentVersion);
    onChange({ title: model.name, taskModelId: model.id, dueInDays: current?.maximumDays ?? 1, deadlineRule: current?.deadlineRule });
  };
  return (
    <article className="builder-task" data-open={open || undefined} aria-label={name}>
      <div className="builder-task__top">
        <h3>{task.title || 'Tarefa a escolher'}</h3>
        <button type="button" className="builder-task__move" aria-label={`Subir ${name}`} disabled={index === 0} onClick={() => onMove(-1)}><Icon name="arrow-up" /></button>
        <button type="button" className="builder-task__move" aria-label={`Descer ${name}`} disabled={index === total - 1} onClick={() => onMove(1)}><Icon name="arrow-down" /></button>
        {!open && <button type="button" className="fs-btn act-edit act-sm act-only" title="Editar" aria-label={`Editar ${name}`} onClick={() => onOpen(true)} />}
        <button type="button" className="fs-btn act-delete act-sm act-only" title="Remover" aria-label={`Remover ${name}`} onClick={onRemove} />
      </div>
      {task.title && (
        <p className="builder-task__meta">
          <span><Icon name="calendar-clock" /> {daysLabel(version?.maximumDays ?? task.dueInDays, version?.deadlineRule ?? task.deadlineRule)}</span>
          {version && <span><Icon name="trending-up" /> {plural(version.points, 'ponto', 'pontos')}</span>}
          {performer && <span><Icon name="users" /> {nameOf(performer)}</span>}
          {version?.defenseTerm && <span className="template-tag template-tag--draft">Prazo da defesa</span>}
          {version?.publicTerm && <span className="template-tag template-tag--draft">Prazo do ente público ou do MP</span>}
          {version?.isSignature && <span className="template-tag template-tag--draft">É assinatura</span>}
          {version?.numberTypeId && <span className="template-tag template-tag--draft">Gera número</span>}
          {version?.controlListId && <span className="template-tag template-tag--draft">Inclui em lista</span>}
          {!known && <span className="template-tag template-tag--draft">Fora do cadastro</span>}
        </p>
      )}
      {!open && entry !== 'always' && <p><span className="template-tag template-tag--draft">{entry === 'optional' ? 'Opcional: entra se quem cria marcar'
        : entryText({ entry, conditions: task.conditions?.map((condition) => ({ ...condition, question: condition.question + 1 })) }, questions)}</span></p>}
      {open && (
        <div className="builder-task__form">
          <label>Tarefa
            <select autoFocus={!task.title} value={creating ? NEW_TASK : models.find((model) => (task.taskModelId ? model.id === task.taskModelId : model.name === task.title))?.id ?? ''}
              onChange={(event) => { const { value } = event.target; setCreating(value === NEW_TASK); const model = models.find((item) => item.id === value); if (model) choose(model); }}>
              <option value="" disabled>Escolha uma tarefa</option>
              <option value={NEW_TASK}>Nova tarefa…</option>
              {models.map((model) => <option key={model.id} value={model.id}>{model.name}</option>)}
            </select>
          </label>
          {creating && <NewTask spaceId={spaceId} from={known ? null : task} onCancel={() => setCreating(false)} onCreated={(model) => { setCreating(false); choose(model); }} />}
          <fieldset className="builder-choice">
            <legend>Quando entra</legend>
            {(Object.keys(ENTRY_NAMES) as TaskEntry[]).map((value) => (
              <label key={value}><input type="radio" name={`entry-${index}`} checked={entry === value}
                onChange={() => onChange({ entry: value, conditions: value === 'conditional' ? (questions.length ? [{ question: 0, option: 1 }] : []) : undefined })} /><span>{ENTRY_NAMES[value]}</span></label>
            ))}
          </fieldset>
          {entry === 'conditional' && (questions.length === 0 ? <p className="panel-note">Adicione uma pergunta abaixo para esta tarefa depender dela.</p>
            : <Conditions conditions={task.conditions ?? []} questions={questions} onChange={(conditions) => onChange({ conditions })} />)}
          {index < total - 1 && <label className="builder-check"><input type="checkbox" checked={withNext} onChange={(event) => onWithNext(event.target.checked)} /> Fazer junto com a próxima</label>}
          <p className="panel-note">Prazo, pontos e quem faz vêm da aba Tarefas e valem para todos os modelos que usam esta tarefa.</p>
          <div className="builder-task__buttons"><Button action="confirm" onClick={() => onOpen(false)}>Pronto</Button></div>
        </div>
      )}
    </article>
  );
}

function Conditions({ conditions, questions, onChange }: { conditions: readonly DraftCondition[]; questions: readonly LawTemplateQuestion[]; onChange: (next: DraftCondition[]) => void }) {
  const set = (index: number, patch: Partial<DraftCondition>) => onChange(conditions.map((condition, position) => (position === index ? { ...condition, ...patch } : condition)));
  return (
    <div className="builder-conditions" role="group" aria-label="Condições">
      {conditions.map((condition, index) => (
        <div key={index} className="builder-condition">
          {index === 0 ? <span>Se</span> : (
            <select aria-label={`Ligação da condição ${index + 1}`} value={condition.join ?? 'and'} onChange={(event) => set(index, { join: event.target.value as 'and' | 'or' })}>
              <option value="and">e</option><option value="or">ou</option>
            </select>
          )}
          <select aria-label={`Pergunta da condição ${index + 1}`} value={condition.question} onChange={(event) => set(index, { question: Number(event.target.value), option: 1 })}>
            {questions.map((question, at) => <option key={at} value={at}>{question.text.trim() || `Pergunta ${at + 1}`}</option>)}
          </select>
          <span>for</span>
          <select aria-label={`Resposta da condição ${index + 1}`} value={condition.option} onChange={(event) => set(index, { option: Number(event.target.value) })}>
            {(questions[condition.question]?.options ?? []).map((option, at) => <option key={at} value={at + 1}>{option.trim() || `Opção ${at + 1}`}</option>)}
          </select>
          {conditions.length > 1 && <button type="button" className="fs-btn act-delete act-sm act-only" aria-label={`Remover condição ${index + 1}`} title="Remover"
            onClick={() => onChange(firstUnjoined(conditions.filter((_, position) => position !== index)))} />}
        </div>
      ))}
      {conditions.length < MAX_CONDITIONS && <Button action="add" small onClick={() => onChange(firstUnjoined([...conditions, { question: 0, option: 1, join: 'or' }]))}>Adicionar condição</Button>}
    </div>
  );
}

/** `from` é a tarefa que o modelo já traz e a unidade ainda não cadastrou: o nome e o prazo dela são o ponto de partida. */
function NewTask({ spaceId, from, onCancel, onCreated }: { spaceId: string; from: DraftTask | null; onCancel: () => void; onCreated: (model: LawTaskModel) => void }) {
  const [fields, setFields] = useState({ name: from?.title ?? '', days: from?.title ? String(from.dueInDays) : '5', rule: 'COMPETENCE' as LawTaskDeadlineRule, points: 1, numberTypeId: undefined as string | undefined, controlListId: undefined as string | undefined, performer: noPerformer, isSignature: false, ...termOwnerOf(from?.title ?? '') });
  const [problem, setProblem] = useState('');
  const [saving, setSaving] = useState(false);
  const path = `/workspaces/${encodeURIComponent(spaceId)}/task-models`;
  async function create() {
    const maximumDays = Number(fields.days);
    if (!fields.name.trim() || !Number.isInteger(maximumDays) || maximumDays < 1) { setProblem('Informe o nome e o prazo em dias.'); return; }
    const missing = performerProblem(fields.performer);
    if (missing) { setProblem(missing); return; }
    setSaving(true); setProblem('');
    try {
      const response = await lawSend('POST', path, { name: fields.name.trim(), points: fields.points, minimumPriority: 'low', maximumDays, deadlineRule: fields.rule, isSignature: fields.isSignature, defenseTerm: fields.defenseTerm, publicTerm: fields.publicTerm, ...performerInput(fields.performer), ...(fields.numberTypeId ? { numberTypeId: fields.numberTypeId } : {}), ...(fields.controlListId ? { controlListId: fields.controlListId } : {}) });
      const model = await response.json() as LawTaskModel;
      await invalidateLaw(path);
      onCreated(model);
    } catch (error) { setProblem(messageFor(error)); setSaving(false); }
  }
  return (
    <div className="builder-new" role="group" aria-label="Nova tarefa">
      <label>Nome da tarefa<input value={fields.name} maxLength={160} autoFocus onChange={(event) => setFields({ ...fields, name: event.target.value })} /></label>
      <div className="builder-new__row">
        <label>Prazo em dias<input value={fields.days} inputMode="numeric" maxLength={4} onChange={(event) => setFields({ ...fields, days: event.target.value.replace(/\D/g, '') })} /></label>
        <label>Contagem<select value={fields.rule} onChange={(event) => setFields({ ...fields, rule: event.target.value as LawTaskDeadlineRule })}>
          {LAW_TASK_DEADLINE_RULES.map((rule) => <option key={rule} value={rule}>{LAW_TASK_DEADLINE_RULE_LABELS[rule]}</option>)}</select></label>
      </div>
      <TermOwnerField value={fields} onChange={(owner) => setFields({ ...fields, ...owner })} />
      <fieldset className="builder-choice"><legend>Pontos</legend>
        {[1, 2, 3, 4, 5].map((points) => <label key={points}><input type="radio" name="new-task-points" checked={fields.points === points} onChange={() => setFields({ ...fields, points })} /><span>{points}</span></label>)}
      </fieldset>
      <PerformerField spaceId={spaceId} name="new-task" value={fields.performer} isSignature={fields.isSignature} onChange={(performer) => setFields({ ...fields, performer })} onSignature={(isSignature) => setFields({ ...fields, isSignature })} />
      <NumberTypeField spaceId={spaceId} value={fields.numberTypeId} onChange={(numberTypeId) => setFields({ ...fields, numberTypeId })} />
      <ControlListField value={fields.controlListId} onChange={(controlListId) => setFields({ ...fields, controlListId })} />
      {problem && <p className="panel-error" role="alert">{problem}</p>}
      <div className="builder-task__buttons"><Button action="cancel" onClick={onCancel} isDisabled={saving}>Cancelar</Button><Button action="create" onClick={() => void create()} isDisabled={saving}>Criar tarefa</Button></div>
    </div>
  );
}

function QuestionEditor({ index, question, onChange, onRemoveOption, onRemove }: {
  index: number; question: LawTemplateQuestion; onChange: (patch: Partial<LawTemplateQuestion>) => void; onRemoveOption: (option: number) => void; onRemove: () => void;
}) {
  const setOption = (at: number, value: string) => onChange({ options: question.options.map((option, position) => (position === at ? value : option)) });
  return (
    <div className="builder-question" role="group" aria-label={`Pergunta ${index + 1}`}>
      <div className="builder-question__text">
        <input aria-label={`Texto da pergunta ${index + 1}`} placeholder="Ex.: Como o ofício será enviado?" maxLength={200} value={question.text} onChange={(event) => onChange({ text: event.target.value })} />
        <button type="button" className="fs-btn act-delete act-sm act-only" aria-label={`Remover pergunta ${index + 1}`} title="Remover" onClick={onRemove} />
      </div>
      <ul aria-label={`Opções da pergunta ${index + 1}`}>
        {question.options.map((option, at) => (
          <li key={at}>
            <input aria-label={`Opção ${at + 1} da pergunta ${index + 1}`} maxLength={80} value={option} onChange={(event) => setOption(at, event.target.value)} />
            {question.options.length > 2 && <button type="button" aria-label={`Remover opção ${at + 1} da pergunta ${index + 1}`} onClick={() => onRemoveOption(at)}><Icon name="x" /></button>}
          </li>
        ))}
        {question.options.length < MAX_OPTIONS && <li><Button action="add" small onClick={() => onChange({ options: [...question.options, ''] })}>Opção</Button></li>}
      </ul>
    </div>
  );
}

/** Como vai ficar: as datas se a expedição começasse agora e cada tarefa usasse o prazo inteiro, pela Agenda da unidade. */
function Forecast({ spaceId, tasks, pointsOf, doerOf, questions }: { spaceId: string; tasks: readonly DraftTask[]; pointsOf: (task: DraftTask) => number; doerOf: (task: DraftTask) => string | null; questions: readonly LawTemplateQuestion[] }) {
  const chosen = tasks.filter((task) => task.title);
  const wanted = useDebouncedValue(JSON.stringify(tasksPayload(chosen).map((task, index) => ({ dueInDays: Math.max(1, task.dueInDays), ...(chosen[index]!.deadlineRule ? { deadlineRule: chosen[index]!.deadlineRule } : {}),
    ...(task.startsWithPrevious ? { startsWithPrevious: true } : {}) }))), 300);
  const forecast = useQuery({ queryKey: ['template-forecast', spaceId, wanted], enabled: wanted !== '[]', staleTime: 60_000,
    queryFn: async () => (await lawSend('POST', `${templatesPath(spaceId)}/forecast`, { tasks: JSON.parse(wanted) })).json() as Promise<{ start: string; dues: string[]; rules?: LawDeadlineRule[] }> }).data;
  const dues = forecast && forecast.dues.length === chosen.length ? forecast.dues : null;
  // Na contagem pela competência, o servidor responde com a regra que usou: aqui ainda não há processo, e valem as competências da unidade.
  const working = chosen.every((task, index) => (dues && forecast?.rules?.[index] || task.deadlineRule) === 'CPC_219');
  // Só dias úteis: o total é a soma do maior prazo de cada passo. Com dias corridos no meio, vale o intervalo no calendário.
  const total = working ? stepsOf(chosen).reduce((sum, group) => sum + Math.max(...group.tasks.map(({ task }) => task.dueInDays)), 0)
    : dues ? Math.max(...dues.map((due) => daysBetween(courtDay(forecast!.start), courtDay(due)))) : null;
  return (
    <aside className="builder-card builder-forecast" aria-label="Como vai ficar">
      <h2>Como vai ficar</h2>
      {chosen.length === 0 ? <p className="panel-note">As datas aparecem aqui quando houver tarefas.</p> : (
        <>
          <p className="panel-note">Se criada hoje e cada tarefa usar todo o prazo.{chosen.some((task) => task.deadlineRule === 'COMPETENCE') && ' A contagem definitiva depende da competência do processo.'}</p>
          <dl>
            <div><dd>{total ?? '…'}</dd><dt>{working ? 'dias úteis' : 'dias corridos'}</dt></div>
            <div><dd>{chosen.length}</dd><dt>{chosen.length === 1 ? 'tarefa' : 'tarefas'}</dt></div>
            <div><dd>{chosen.reduce((sum, task) => sum + pointsOf(task), 0)}</dd><dt>pontos</dt></div>
          </dl>
          <ol>
            {chosen.map((task, index) => (
              <li key={index}><time dateTime={dues?.[index]}>{dues ? formatCourtDate(dues[index]!).slice(0, 5) : '…'}</time>
                <span>{task.title}{doerOf(task) && <small>{doerOf(task)}</small>}{(task.entry ?? 'always') !== 'always' && <small>{task.entry === 'optional' ? 'Opcional'
                  : entryText({ entry: task.entry, conditions: task.conditions?.map((condition) => ({ ...condition, question: condition.question + 1 })) }, questions)}</small>}</span></li>
            ))}
          </ol>
        </>
      )}
    </aside>
  );
}
