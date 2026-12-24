'use client';

import { Button, DataTable, EmptyState, LoadingState, PageShell, StateCard, Icon } from '@fokus/ui';
import type { LawExpeditionTemplate, LawOpenTemplateExpedition, LawTaskModel, LawWorkSpaceSummary } from '@fokus/contracts';
import { useQuery } from '@tanstack/react-query';
import { useCallback, useState, type FormEvent } from 'react';
import { LawApiError, lawSend } from '../../lib/law-api';
import { lawQuery, useRefetchWhenChanged, useWorkspaces } from '../../lib/law-query';
import { useLawSession } from '../session-context';
import { Count, stagger } from '../analytics/chart-basics';
import { TaskModelsPanel } from './task-models-panel';
import { FloatingMenu } from '../floating-menu';
import {
  ENTRY_NAMES, daysLabel, MAX_CONDITIONS, MAX_QUESTIONS, compareVersions, draftFromVersion, summarizeChanges, tasksPayload, validateDraft, type DraftCondition, type DraftTask, type TaskChange, type TaskEntry,
} from './template-versions';
import { describeMigration, migrationChangesAnything, previewMigration } from './migration-preview';
import './templates-workspace.css';
import { formatInCourt } from '../../lib/dates';

type Data = { space: LawWorkSpaceSummary; templates: LawExpeditionTemplate[] };
type Mode = { kind: 'view' } | { kind: 'create' } | { kind: 'version' };
type Version = LawExpeditionTemplate['versions'][number];

const statusNames: Record<LawExpeditionTemplate['status'], string> = { active: 'Ativo', archived: 'Arquivado' };

const failureMessages: Record<string, string> = {
  permission_denied: 'Seu perfil não permite alterar modelos de expedição.',
  expedition_template_not_found: 'O modelo não existe mais ou já está arquivado.',
  invalid_expedition_template: 'Há dados inválidos no modelo. Revise nomes, títulos e prazos.',
  workspace_not_found: 'O espaço de Gestão de Expedições não está ativo.',
  template_archived_in_use: 'O modelo já foi usado em expedições, então foi arquivado em vez de excluído.',
  work_item_closed: 'A expedição já foi encerrada e não aceita migração.',
  work_item_not_found: 'A expedição não existe mais ou o seu perfil não a enxerga.',
  expedition_catalog_unavailable: 'O catálogo de tarefas do espaço está incompleto. Reabra a configuração do espaço e tente de novo.',
  hierarchy_rule_limit: 'A migração passaria do limite de tarefas permitido pela hierarquia.',
  invalid_assignee: 'Nenhuma regra de alocação resolveu um responsável para a tarefa nova.',
};

const messageFor = (error: unknown): string =>
  (error instanceof LawApiError ? failureMessages[error.code] : undefined) ?? 'Não foi possível concluir. Tente novamente.';

const describeChange = (change: TaskChange): string | null => {
  switch (change.kind) {
    case 'added': return `Incluída: ${change.title}, em ${change.to} dias`;
    case 'removed': return `Removida: ${change.title}, que tinha ${change.from} dias`;
    case 'changed': return `Prazo alterado: ${change.title}, de ${change.from} para ${change.to} dias`;
    case 'unchanged': return null;
  }
};

/** Quando a tarefa entra, em frase: "Sempre", "Se quem cria marcar" ou a condição com as perguntas do modelo. */
function entryText(task: Version['tasks'][number], questions: readonly string[]): string {
  if ((task.entry ?? 'always') === 'always') return 'Sempre';
  if (task.entry === 'optional') return 'Se quem cria marcar';
  const conditions = task.conditions ?? (task.question ? [{ question: task.question, answer: 'yes' as const }] : []);
  return conditions.map((item, index) => `${index > 0 ? (item as { join?: string }).join === 'or' ? 'ou ' : 'e ' : 'Se '}“${questions[item.question - 1] ?? 'pergunta removida'}” for ${item.answer === 'yes' ? 'sim' : 'não'}`).join(', ');
}

const noModels: LawTaskModel[] = [];

const templatesPath = (spaceId: string) => `/workspaces/${encodeURIComponent(spaceId)}/expedition-templates`;

type Tab = 'tasks' | 'expeditions';
const TABS: readonly { id: Tab; label: string }[] = [
  { id: 'tasks', label: 'Modelos de tarefa' },
  { id: 'expeditions', label: 'Modelos de expedição' },
];

export function TemplatesWorkspace() {
  const { authorization } = useLawSession();
  const [tab, setTab] = useState<Tab>('tasks');
  const allowed = Boolean(authorization?.moduleEnabled && authorization.permissions.includes('work.catalog.manage'));
  return (
    <PageShell className="tasks templates">
      <header className="tasks-heading">
        <h1>Modelos de expedição</h1>
        <p>
          Cadastre primeiro os modelos de tarefa (pontuação, prazo, prioridade mínima e regras de alocação) e depois os modelos de expedição, que agrupam tarefas.
          Cada aba mostra um cadastro. As versões publicadas são imutáveis: qualquer correção cria nova versão.
        </p>
      </header>
      {allowed ? (
        <>
          <div className="templates-tabs" role="tablist" aria-label="Cadastros de modelos">
            {TABS.map((item) => (
              <button key={item.id} type="button" role="tab" id={`templates-tab-${item.id}`} aria-selected={tab === item.id}
                aria-controls="templates-tabpanel" onClick={() => setTab(item.id)}>{item.label}</button>
            ))}
          </div>
          <div id="templates-tabpanel" role="tabpanel" aria-labelledby={`templates-tab-${tab}`}>
            {tab === 'tasks' ? <TaskModelsPanel /> : <Templates />}
          </div>
        </>
      ) : (
        <StateCard title="Sem permissão para ver os modelos">
          <p>Somente a chefia e o administrador criam e alteram modelos de expedição.</p>
        </StateCard>
      )}
    </PageShell>
  );
}

const currentOf = (template: LawExpeditionTemplate): Version | undefined =>
  template.versions.find((version) => version.number === template.currentVersion);

function Summary({ templates }: { templates: LawExpeditionTemplate[] }) {
  const active = templates.filter((template) => template.status === 'active');
  const archived = templates.length - active.length;
  const published = templates.reduce((sum, template) => sum + template.versions.length, 0);
  const shapes = active.map((template) => ({ template, tasks: currentOf(template)?.tasks ?? [] }));
  const allTasks = shapes.flatMap((shape) => shape.tasks);
  const meanDays = allTasks.length ? Math.round(allTasks.reduce((sum, task) => sum + task.dueInDays, 0) / allTasks.length) : 0;
  const largest = shapes.reduce<(typeof shapes)[number] | null>((top, shape) => (shape.tasks.length > (top?.tasks.length ?? 0) ? shape : top), null);
  const cards = [
    { title: 'Modelos ativos', value: active.length, unit: active.length === 1 ? 'modelo' : 'modelos', hint: `${archived} arquivado${archived === 1 ? '' : 's'}` },
    { title: 'Versões publicadas', value: published, unit: published === 1 ? 'versão' : 'versões', hint: 'nenhuma é editada depois de publicada' },
    { title: 'Tarefas nos modelos', value: allTasks.length, unit: allTasks.length === 1 ? 'tarefa' : 'tarefas', hint: 'nas versões atuais dos modelos ativos' },
    { title: 'Prazo médio', value: meanDays, unit: 'dias', hint: 'por tarefa, nas versões atuais' },
  ];
  return (
    <section className="templates-summary" aria-label="Resumo dos modelos">
      <div className="templates-summary__kpis">
        {cards.map((card, index) => (
          <article key={card.title} className="templates-kpi law-glass" style={stagger(index)}>
            <h2>{card.title}</h2>
            <p className="templates-kpi__num"><Count value={card.value} /><span className="templates-kpi__unit">{card.unit}</span></p>
            <p className="templates-kpi__hint">{card.hint}</p>
          </article>
        ))}
      </div>
      <p className="analytics__insight" style={stagger(4)}>
        {largest && largest.tasks.length > 0
          ? `O modelo “${largest.template.name}” é o mais extenso, com ${largest.tasks.length} ${largest.tasks.length === 1 ? 'tarefa' : 'tarefas'} na versão ${largest.template.currentVersion}. Corrigir um modelo cria uma nova versão e não altera expedições já criadas.`
          : 'Ainda não há modelos ativos. Crie um para padronizar as tarefas e os prazos das expedições.'}
      </p>
    </section>
  );
}

function Templates() {
  const spaces = useWorkspaces();
  const space = spaces.data?.[0];
  // Sempre do servidor ao abrir, como antes; a resposta atualiza o cache que a nova expedição lê.
  const templatesQuery = useQuery({ ...lawQuery<LawExpeditionTemplate[]>(templatesPath(space?.id ?? '')), enabled: Boolean(space), staleTime: 0 });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>({ kind: 'view' });
  const { refetch: refetchSpaces } = spaces;
  const { refetch: refetchTemplates } = templatesQuery;
  const reload = useCallback(() => { void refetchSpaces(); if (space) void refetchTemplates(); }, [refetchSpaces, refetchTemplates, space]);
  const failed = (spaces.isError && !spaces.data) || (templatesQuery.isError && !templatesQuery.data);
  const data: Data | null | undefined = !spaces.data ? undefined : !space ? null
    : templatesQuery.data ? { space, templates: templatesQuery.data } : undefined;

  if (failed) {
    return (
      <StateCard tone="alert" title="Não foi possível carregar os modelos">
        <Button action="retry" onClick={reload}>Tentar novamente</Button>
      </StateCard>
    );
  }
  if (data === undefined) return <LoadingState variant="cards" label="Carregando modelos…" />;
  if (data === null) {
    return <EmptyState illustration="workspace" title="Nenhum espaço de trabalho ativo"><p>A unidade ainda não tem um espaço de Gestão de Expedições ativo.</p></EmptyState>;
  }

  const selected = data.templates.find((template) => template.id === selectedId) ?? data.templates[0] ?? null;
  const select = (templateId: string) => { setSelectedId(templateId); setMode({ kind: 'view' }); };

  return (
    <>
    <h2 className="templates-published-title">Modelos de expedição publicados</h2>
    <Summary templates={data.templates} />
    <div className="templates-layout">
      <nav className="templates-list" aria-label="Modelos cadastrados">
        <Button action="create" onClick={() => setMode({ kind: 'create' })}>Novo modelo</Button>
        {data.templates.length === 0 ? <p className="templates-note">Nenhum modelo cadastrado.</p> : (
          <ul>
            {data.templates.map((template) => (
              <li key={template.id}>
                <button type="button" className="templates-item" aria-current={selected?.id === template.id ? 'true' : undefined}
                  onClick={() => select(template.id)}>
                  <span className="templates-item__name">{template.name}</span>
                  <span className="templates-meta">{statusNames[template.status]} · versão {template.currentVersion}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </nav>
      <section className="templates-main law-glass" aria-live="polite">
        {mode.kind === 'create' && (
          <TemplateEditor spaceId={data.space.id} base={null} onCancel={() => setMode({ kind: 'view' })}
            onSaved={(templateId) => { setSelectedId(templateId); setMode({ kind: 'view' }); reload(); }} />
        )}
        {mode.kind === 'version' && selected && (
          <TemplateEditor key={selected.currentVersion} spaceId={data.space.id} base={selected} onCancel={() => setMode({ kind: 'view' })}
            onSaved={(templateId) => { setSelectedId(templateId); setMode({ kind: 'view' }); reload(); }} />
        )}
        {mode.kind === 'view' && selected && (
          <TemplateDetail key={selected.id} spaceId={data.space.id} template={selected}
            onNewVersion={() => setMode({ kind: 'version' })} onChanged={reload}
            onRemoved={() => { setSelectedId(null); reload(); }} />
        )}
        {mode.kind === 'view' && !selected && (
          <EmptyState title="Nenhum modelo selecionado"><p>Crie um modelo para começar a publicar expedições a partir dele.</p></EmptyState>
        )}
      </section>
    </div>
    </>
  );
}

function TemplateEditor({ spaceId, base, onCancel, onSaved }: {
  spaceId: string; base: LawExpeditionTemplate | null; onCancel: () => void; onSaved: (templateId: string) => void;
}) {
  const current = base?.versions.find((version) => version.number === base.currentVersion);
  const [name, setName] = useState(base?.name ?? '');
  const [tasks, setTasks] = useState<DraftTask[]>(() => (current ? draftFromVersion(current.tasks) : [{ title: '', dueInDays: 7 }]));
  const [questions, setQuestions] = useState<string[]>(() => [...(current?.questions ?? [])]);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const modelsQuery = useQuery({
    ...lawQuery<LawTaskModel[]>(`/workspaces/${encodeURIComponent(spaceId)}/task-models`),
    select: (list) => list.filter((model) => model.status === 'active'),
  });
  // Sem o cadastro de tarefas, o editor segue com títulos livres, como antes.
  const models = modelsQuery.data ?? (modelsQuery.isError ? noModels : null);
  const choose = (index: number, modelId: string) => {
    const model = models?.find((item) => item.id === modelId);
    const version = model?.versions.find((item) => item.number === model.currentVersion);
    update(index, { title: model?.name ?? '', taskModelId: model?.id, dueInDays: version?.maximumDays ?? 7, deadlineRule: version?.deadlineRule });
  };
  /** O modelo que a tarefa segue: pelo identificador ou, na tarefa antiga, pelo nome. */
  const modelOf = (task: DraftTask) => models?.find((model) => (task.taskModelId ? model.id === task.taskModelId : model.name === task.title));
  const nextVersion = base ? base.currentVersion + 1 : 1;
  const changes = current ? compareVersions(current.tasks, tasks) : null;
  const summary = changes ? summarizeChanges(changes) : null;

  const update = (index: number, patch: Partial<DraftTask>) =>
    setTasks((list) => list.map((task, position) => (position === index ? { ...task, ...patch } : task)));
  const move = (index: number, delta: number) => {
    const target = index + delta;
    if (target < 0 || target >= tasks.length) return;
    setTasks((list) => {
      const next = [...list];
      [next[index], next[target]] = [next[target]!, next[index]!];
      return next;
    });
  };
  const remove = (index: number) => setTasks((list) => list.filter((_, position) => position !== index));
  const removeQuestion = (index: number) => {
    setQuestions((list) => list.filter((_, position) => position !== index));
    // Tarefas que dependiam da pergunta removida voltam a pedir uma pergunta; as seguintes recuam um lugar.
    setTasks((list) => list.map((task) => {
      if (task.entry !== 'conditional' || !task.conditions) return task;
      // Some a condição que usava a pergunta removida (a seguinte passa a ser a primeira, sem ligação) e as demais recuam um lugar.
      const kept = task.conditions.filter((condition) => condition.question !== index)
        .map((condition) => ({ ...condition, question: condition.question > index ? condition.question - 1 : condition.question }))
        .map((condition, position) => position === 0 ? { question: condition.question, answer: condition.answer } : condition);
      return { ...task, conditions: kept.length ? kept : undefined };
    }));
  };

  const setCondition = (taskIndex: number, position: number, change: Partial<DraftCondition>) => update(taskIndex, {
    conditions: (tasks[taskIndex]?.conditions ?? []).map((condition, at) => at === position ? { ...condition, ...change } : condition),
  });
  const addCondition = (taskIndex: number) => update(taskIndex, {
    conditions: [...(tasks[taskIndex]?.conditions ?? []), { question: 0, answer: 'yes', join: 'and' }],
  });
  const removeCondition = (taskIndex: number, position: number) => update(taskIndex, {
    conditions: (tasks[taskIndex]?.conditions ?? []).filter((_, at) => at !== position).map((condition, at) => at === 0 ? { question: condition.question, answer: condition.answer } : condition),
  });
  const renderCondition = (task: DraftTask, taskIndex: number, position: number) => {
    const condition = task.conditions?.[position];
    return (
      <>
        <select aria-label={`Resposta da condição ${position + 1} da tarefa ${taskIndex + 1}`} value={condition?.answer ?? 'yes'}
          onChange={(event) => setCondition(taskIndex, position, { answer: event.target.value as 'yes' | 'no' })}>
          <option value="yes">sim</option><option value="no">não</option>
        </select>
        <span>para</span>
        <select aria-label={`Pergunta da condição ${position + 1} da tarefa ${taskIndex + 1}`} value={condition?.question ?? ''}
          onChange={(event) => setCondition(taskIndex, position, { question: Number(event.target.value) })}>
          {questions.map((text, at) => <option key={at} value={at}>{text.trim() || `Pergunta ${at + 1}`}</option>)}
        </select>
      </>
    );
  };

  async function save(event: FormEvent) {
    event.preventDefault();
    const invalid = validateDraft(base ? base.name : name, tasks, questions);
    if (invalid) { setProblem(invalid); return; }
    const payload = { tasks: tasksPayload(tasks), ...(questions.length ? { questions: questions.map((text) => text.trim()) } : {}) };
    setSaving(true);
    setProblem(null);
    try {
      if (base) {
        await lawSend('POST', `${templatesPath(spaceId)}/${encodeURIComponent(base.id)}/versions`, payload);
        onSaved(base.id);
      } else {
        const created = await (await lawSend('POST', templatesPath(spaceId), { name: name.trim(), ...payload })).json() as LawExpeditionTemplate;
        onSaved(created.id);
      }
    } catch (error) {
      setProblem(messageFor(error));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="templates-editor" onSubmit={save} aria-label={base ? `Nova versão de ${base.name}` : 'Novo modelo'}>
      <h2>{base ? `Nova versão ${nextVersion} de ${base.name}` : 'Novo modelo'}</h2>
      <p className="templates-note">
        {base
          ? `A versão ${base.currentVersion} permanece como foi publicada. As alterações abaixo só entram em vigor quando a versão ${nextVersion} for publicada.`
          : 'Ao criar, o modelo recebe a versão 1, que não poderá ser editada depois de publicada.'}
      </p>
      {!base && (
        <label className="templates-field">Nome do modelo
          <input required maxLength={160} value={name} onChange={(event) => setName(event.target.value)} />
        </label>
      )}
      <ol className="templates-tasks">
        {tasks.map((task, index) => (
          <li key={index} className="templates-task">
            <span className="templates-position" aria-hidden="true">{index + 1}</span>
            <select className="templates-task__title" aria-label={`Tarefa ${index + 1}`} value={modelOf(task)?.id ?? (task.title && 'outside')} disabled={models === null}
              onChange={(event) => choose(index, event.target.value)}>
              <option value="">Escolha uma tarefa cadastrada</option>
              {task.title && !modelOf(task) && <option value="outside">{task.title} (fora do cadastro)</option>}
              {models?.map((model) => <option key={model.id} value={model.id}>{model.name}</option>)}
            </select>
            <span className="templates-task__due" aria-label={`Prazo da tarefa ${index + 1}`}>{daysLabel(task.dueInDays, task.deadlineRule)}</span>
            <span className="templates-actions">
              <button type="button" className="task-chip" aria-label={`Subir tarefa ${index + 1}`} disabled={index === 0} onClick={() => move(index, -1)}><Icon name="arrow-up" /></button>
              <button type="button" className="task-chip" aria-label={`Descer tarefa ${index + 1}`} disabled={index === tasks.length - 1} onClick={() => move(index, 1)}><Icon name="arrow-down" /></button>
              <button type="button" className="fs-btn act-delete act-sm task-chip" aria-label={`Remover tarefa ${index + 1}`} disabled={tasks.length === 1} onClick={() => remove(index)}>Remover</button>
            </span>
            <div className="templates-task__entry">
              <span>Entra:</span>
              <select aria-label={`Entrada da tarefa ${index + 1}`} value={task.entry ?? 'always'}
                onChange={(event) => {
                  const entry = event.target.value as TaskEntry;
                  update(index, entry === 'conditional' ? { entry, conditions: questions.length ? [{ question: 0, answer: 'yes' }] : undefined } : { entry, conditions: undefined });
                }}>
                {(Object.keys(ENTRY_NAMES) as TaskEntry[]).map((entry) => <option key={entry} value={entry}>{ENTRY_NAMES[entry]}</option>)}
              </select>
              {task.entry === 'conditional' && (
                <>
                  <span>se a resposta for</span>
                  {renderCondition(task, index, 0)}
                </>
              )}
            </div>
            {task.entry === 'conditional' && (task.conditions ?? []).slice(1).map((condition, offset) => (
              <div key={offset + 1} className="templates-task__entry templates-task__condition">
                <select aria-label={`Ligação da condição ${offset + 2} da tarefa ${index + 1}`} value={condition.join ?? 'and'}
                  onChange={(event) => setCondition(index, offset + 1, { join: event.target.value as 'and' | 'or' })}>
                  <option value="and">e</option><option value="or">ou</option>
                </select>
                <span>a resposta for</span>
                {renderCondition(task, index, offset + 1)}
                <button type="button" className="fs-btn act-delete act-sm task-chip" aria-label={`Remover condição ${offset + 2} da tarefa ${index + 1}`}
                  onClick={() => removeCondition(index, offset + 1)}>Remover</button>
              </div>
            ))}
            {task.entry === 'conditional' && questions.length > 0 && (task.conditions?.length ?? 0) < MAX_CONDITIONS && (
              <div className="templates-task__entry">
                <button type="button" className="fs-btn act-add act-sm task-chip" onClick={() => addCondition(index)}>Adicionar condição</button>
              </div>
            )}
          </li>
        ))}
      </ol>
      <section className="templates-questions" aria-label="Perguntas do modelo">
        <h3>Perguntas do modelo</h3>
        <p className="templates-note">Quem cria a expedição responde sim ou não; cada tarefa condicional entra conforme a resposta que você indicar nela.</p>
        {questions.map((text, index) => (
          <div key={index} className="templates-question">
            <span className="templates-position" aria-hidden="true">{index + 1}</span>
            <input aria-label={`Pergunta ${index + 1}`} maxLength={200} value={text}
              onChange={(event) => setQuestions((list) => list.map((item, position) => (position === index ? event.target.value : item)))} />
            <button type="button" className="fs-btn act-delete act-sm task-chip" aria-label={`Remover pergunta ${index + 1}`} onClick={() => removeQuestion(index)}>Remover</button>
          </div>
        ))}
        <Button action="add" onClick={() => setQuestions((list) => [...list, ''])} isDisabled={questions.length >= MAX_QUESTIONS}>Adicionar pergunta</Button>
      </section>
      {models && models.length === 0 && (
        <p className="templates-note">Nenhuma tarefa cadastrada. Cadastre as tarefas na aba Modelos de tarefa antes de montar o modelo de expedição.</p>
      )}
      <p className="templates-note">Nome e prazo vêm do modelo de tarefa. Se ele mudar, as próximas expedições já seguem a mudança.</p>
      <Button action="add" onClick={() => setTasks((list) => [...list, { title: '', dueInDays: 7 }])} isDisabled={tasks.length >= 100}>
        Adicionar tarefa
      </Button>
      {summary && (
        <section className="templates-changes" aria-label="Diferenças em relação à versão atual">
          <p>{summary.added} incluída(s), {summary.removed} removida(s), {summary.changed} com prazo alterado.</p>
          <ul>{changes?.map((change) => describeChange(change)).filter(Boolean).map((line) => <li key={line}>{line}</li>)}</ul>
        </section>
      )}
      {problem && <p className="tasks-alert" role="alert">{problem}</p>}
      <div className="templates-buttons">
        <Button action="confirm" type="submit" isDisabled={saving}>{base ? `Publicar versão ${nextVersion}` : 'Criar modelo'}</Button>
        <Button action="cancel" onClick={onCancel} isDisabled={saving}>Cancelar</Button>
      </div>
    </form>
  );
}

function TemplateDetail({ spaceId, template, onNewVersion, onChanged, onRemoved }: {
  spaceId: string; template: LawExpeditionTemplate; onNewVersion: () => void; onChanged: () => void; onRemoved: () => void;
}) {
  const versions = template.versions;
  const [viewNumber, setViewNumber] = useState(template.currentVersion);
  const [fromNumber, setFromNumber] = useState(Math.max(1, template.currentVersion - 1));
  const [toNumber, setToNumber] = useState(template.currentVersion);
  const [confirm, setConfirm] = useState<'archive' | 'delete' | null>(null);
  const [typedName, setTypedName] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const viewed: Version | undefined = versions.find((version) => version.number === viewNumber) ?? versions.at(-1);
  const from = versions.find((version) => version.number === fromNumber);
  const to = versions.find((version) => version.number === toNumber);
  const differences = from && to ? compareVersions(from.tasks, to.tasks).map(describeChange).filter(Boolean) : [];
  const active = template.status === 'active';
  const path = `${templatesPath(spaceId)}/${encodeURIComponent(template.id)}`;

  async function remove(permanent: boolean) {
    setBusy(true);
    setProblem(null);
    setNotice(null);
    try {
      await lawSend('DELETE', path, { permanent });
      if (permanent) { onRemoved(); return; }
      setConfirm(null);
      setNotice('Modelo arquivado. Ele sai da criação de expedições, e as versões e o histórico continuam consultáveis.');
      onChanged();
    } catch (error) {
      if (error instanceof LawApiError && error.code === 'template_archived_in_use') {
        setConfirm(null);
        setNotice(failureMessages.template_archived_in_use ?? null);
        onChanged();
      } else {
        setProblem(messageFor(error));
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className="templates-detail" aria-labelledby="templates-detail-title">
      <header className="templates-detail__heading">
        <h2 id="templates-detail-title">{template.name}</h2>
        <span className={`templates-status templates-status--${template.status}`}>{statusNames[template.status]}</span>
        <span className="templates-meta">Versão atual: {template.currentVersion}</span>
        <span className="templates-buttons">
          {active && <Button action="create" onClick={onNewVersion} isDisabled={busy}>Nova versão</Button>}
          <FloatingMenu label="Mais ações do modelo" triggerClassName="templates-more" triggerContent={<Icon name="ellipsis" />} menuClassName="templates-more__list"
            menuRole="dialog" menuWidth={200} panelLabel="Mais ações do modelo">
            {({ close }) => <>
              {active && <Button action="interrupt" onClick={() => { close(); setConfirm('archive'); setNotice(null); }} isDisabled={busy}>Arquivar</Button>}
              <Button action="delete" onClick={() => { close(); setConfirm('delete'); setTypedName(''); setNotice(null); }} isDisabled={busy}>Excluir definitivamente</Button>
            </>}
          </FloatingMenu>
        </span>
      </header>

      {notice && <p className="templates-notice" role="status">{notice}</p>}
      {problem && <p className="tasks-alert" role="alert">{problem}</p>}

      {confirm === 'archive' && (
        <section className="templates-confirm" aria-label="Confirmar arquivamento">
          <p>O modelo deixa de aparecer na criação de expedições. As versões e o histórico são preservados.</p>
          <Button action="interrupt" onClick={() => void remove(false)} isDisabled={busy}>Confirmar arquivamento</Button>
          <Button action="cancel" onClick={() => setConfirm(null)} isDisabled={busy}>Cancelar</Button>
        </section>
      )}
      {confirm === 'delete' && (
        <section className="templates-confirm templates-confirm--danger" aria-label="Confirmar exclusão definitiva">
          <p>
            A exclusão definitiva apaga o modelo e todas as versões. Ela só é possível se nenhuma expedição usou o modelo;
            caso contrário, o modelo é arquivado. O ato fica registrado na auditoria com seu nome e a data.
          </p>
          <label className="templates-field">Digite <strong>{template.name}</strong> para confirmar
            <input value={typedName} onChange={(event) => setTypedName(event.target.value)} autoComplete="off" />
          </label>
          <Button action="delete-final" onClick={() => void remove(true)} isDisabled={busy || typedName !== template.name}>
            Excluir definitivamente
          </Button>
          <Button action="cancel" onClick={() => setConfirm(null)} isDisabled={busy}>Cancelar</Button>
        </section>
      )}

      {!active && <p className="templates-note">Modelo arquivado: não é possível publicar novas versões nem criar expedições a partir dele.</p>}

      <section className="templates-versions" aria-label="Versões">
        <h3>Versões</h3>
        <div className="templates-version-list">
          {versions.map((version) => (
            <button key={version.number} type="button" className="task-chip" aria-pressed={viewed?.number === version.number}
              onClick={() => setViewNumber(version.number)}>
              Versão {version.number}{version.number === template.currentVersion ? ' (atual)' : ''}
            </button>
          ))}
        </div>
        {viewed && (
          <>
            <p className="templates-meta">Publicada em {formatInCourt(viewed.publishedAt)}</p>
            <DataTable className="task-table task-table--comfortable" aria-label={`Tarefas da versão ${viewed.number}`} rows={viewed.tasks}
              getRowId={(task) => String(task.position)}
              columns={[
                { id: 'position', header: 'Ordem', cell: (task) => task.position },
                { id: 'title', header: 'Tarefa', cell: (task) => task.title },
                { id: 'due', header: 'Prazo', cell: (task) => daysLabel(task.dueInDays, task.deadlineRule) },
                { id: 'entry', header: 'Entra', cell: (task) => entryText(task, viewed.questions ?? []) },
              ]} />
          </>
        )}
      </section>

      <section className="templates-compare" aria-label="Comparar versões">
        <h3>Comparar versões</h3>
        <div className="templates-buttons">
          <label className="templates-field">Versão de origem
            <select value={fromNumber} onChange={(event) => setFromNumber(Number(event.target.value))}>
              {versions.map((version) => <option key={version.number} value={version.number}>Versão {version.number}</option>)}
            </select>
          </label>
          <label className="templates-field">Versão de comparação
            <select value={toNumber} onChange={(event) => setToNumber(Number(event.target.value))}>
              {versions.map((version) => <option key={version.number} value={version.number}>Versão {version.number}</option>)}
            </select>
          </label>
        </div>
        {fromNumber === toNumber
          ? <p className="templates-note">Escolha duas versões diferentes para ver o que mudou.</p>
          : differences.length === 0
            ? <p className="templates-note">Nenhuma diferença de tarefas ou prazos entre as versões.</p>
            : <ul className="templates-differences">{differences.map((line) => <li key={line}>{line}</li>)}</ul>}
      </section>

      {active && template.currentVersion > 1 && <OpenExpeditions spaceId={spaceId} template={template} />}
    </article>
  );
}

/** Expedições abertas em versão anterior: a chefia revisa o efeito e confirma a migração, uma expedição por vez (REI-677). */
function OpenExpeditions({ spaceId, template }: { spaceId: string; template: LawExpeditionTemplate }) {
  const [reviewing, setReviewing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const path = `${templatesPath(spaceId)}/${encodeURIComponent(template.id)}`;
  const current = template.versions.find((version) => version.number === template.currentVersion);
  // Uma versão nova muda quais expedições ficaram para trás: a lista é lida de novo.
  const open = useQuery({ ...lawQuery<LawOpenTemplateExpedition[]>(`${path}/open-expeditions`), staleTime: 0 });
  const items = open.data ?? null;
  const failed = open.isError;
  useRefetchWhenChanged(template.currentVersion, open.refetch);

  async function migrate(item: LawOpenTemplateExpedition) {
    setBusy(true);
    setProblem(null);
    setNotice(null);
    try {
      await lawSend('POST', `/workspaces/${encodeURIComponent(spaceId)}/expeditions/${encodeURIComponent(item.id)}/migrate-template`, { templateId: template.id });
      setReviewing(null);
      setNotice(`A expedição do processo ${item.processCnj} passou para a versão ${template.currentVersion}. A migração ficou registrada na auditoria.`);
      void open.refetch();
    } catch (error) {
      setProblem(messageFor(error));
    } finally {
      setBusy(false);
    }
  }

  if (failed) return <p className="tasks-alert" role="alert">Não foi possível carregar as expedições abertas deste modelo.</p>;
  if (!items) return null;
  const selected = items.find((item) => item.id === reviewing) ?? null;
  const changes = selected && current ? previewMigration(selected, current.tasks) : [];
  return (
    <section className="templates-open" aria-label="Expedições abertas em versão anterior">
      <h3>Expedições abertas em versão anterior</h3>
      <p className="templates-note">Nada muda sozinho: a chefia migra expedição por expedição. Tarefas concluídas e a produção registrada nunca mudam.</p>
      {notice && <p className="templates-notice" role="status">{notice}</p>}
      {problem && <p className="tasks-alert" role="alert">{problem}</p>}
      {items.length === 0
        ? <p className="templates-note">Nenhuma expedição aberta usa uma versão anterior deste modelo.</p>
        : (
          <table className="task-table task-table--comfortable" aria-label="Expedições abertas em versão anterior">
            <thead><tr><th scope="col">Processo</th><th scope="col">Em uso</th><th scope="col">Andamento</th><th scope="col"><span className="sr-only">Ação</span></th></tr></thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.id}>
                  <td className="templates-open__cnj">{item.processCnj}</td>
                  <td><span className="templates-open__tag">Versão {item.version}</span></td>
                  <td>{item.tasks.filter((task) => task.done).length} de {item.tasks.length} tarefas concluídas</td>
                  <td><Button action="open" onClick={() => { setReviewing(item.id); setProblem(null); setNotice(null); }} isDisabled={busy}>Revisar e migrar</Button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      {selected && (
        <section className="templates-open__review" aria-label={`Revisar migração de ${selected.processCnj}`}>
          <p><strong className="templates-open__cnj">{selected.processCnj}</strong> · versão {selected.version} para a versão {template.currentVersion}</p>
          <ul className="templates-open__changes">
            {changes.map((change) => {
              const line = describeMigration(change);
              return <li key={`${change.kind}-${change.position}`} className={`templates-open__change templates-open__change--${change.kind}`}>
                <span className="templates-open__label">{line.label}</span><span>{line.text}</span></li>;
            })}
          </ul>
          {!migrationChangesAnything(changes) && <p className="templates-note">Esta expedição já está como a versão atual: a migração só atualiza a versão registrada.</p>}
          <div className="templates-buttons">
            <Button action="cancel" onClick={() => setReviewing(null)} isDisabled={busy}>Cancelar</Button>
            <Button action="confirm" onClick={() => void migrate(selected)} isDisabled={busy}>Migrar para a versão {template.currentVersion}</Button>
          </div>
        </section>
      )}
    </section>
  );
}
