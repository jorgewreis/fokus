'use client';

import { AnimatePresence } from 'motion/react';
import type { AssignmentCandidate } from './assignment-candidate';

import { Button, EmptyState, LoadingState, PageShell, StateCard } from '@fokus/ui';
import { lawShortName,
  EXPEDITION_PRIORITIES,
  LAW_ALL_SPACES,
  LAW_TASK_LIST_DEFAULT_PAGE_SIZE,
  type LawWorkSpaceSummary,
  type LawTaskListGroup,
  type LawTaskListRow,
} from '@fokus/contracts';
import type { RowSelectionState } from '@tanstack/react-table';
import dynamic from 'next/dynamic';
import { useSearchParams } from 'next/navigation';
import { addTransitionType, startTransition, useEffect, useState, ViewTransition, type ReactNode } from 'react';
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { WorkspaceSelect } from './workspace-select';
import { lawQuery, spaceMembersQuery, taskCatalogQuery, useWorkspaces } from '../../lib/law-query';
import { isAllSpaces, mergeByCode, spaceBase } from '../../lib/space-scope';
import { useLawSession } from '../session-context';
import { BulkBar, type BulkReport } from './bulk-bar';
import { ColumnMenu } from './column-menu';
import { ToolMenu } from './tool-menu';
import { ExpeditionPanel, TaskDetailPanel } from './item-panel';
import { ExpeditionsOverview } from './overview-panel';
import { emptyFilters, groupKey, hasFilters, personName, plural, priorityLabels, taskQuery, taskRowKey, type TaskFilters } from './format';
import { TaskTable } from './task-table';
import {
  readTaskDisplayPreferences,
  writeTaskDisplayPreferences,
  type ListWidth,
  type TaskDisplayPreferences,
} from './list-display-preferences';
import { useTaskPreferences } from './use-preferences';
import { useNotifications } from './use-notifications';
import { useSignatures } from './use-signatures';
import { useTaskList } from './use-task-list';

// Quadro, calendário, avisos e assinaturas não abrem com a página: cada visão traz o seu JS e o seu CSS quando é pedida
// (REI-777, CSS inicial abaixo de 150 KB). Logo depois da primeira pintura o navegador já as busca, então a troca de
// visão não espera a rede.
const loadBoard = () => import('./task-board').then((module) => module.TaskBoard);
const loadCalendar = () => import('./task-calendar').then((module) => module.TaskCalendar);
const loadNotices = () => import('./notification-list').then((module) => module.NotificationList);
const loadExpeditions = () => import('./expedition-list').then((module) => module.ExpeditionList);
const loadNewExpedition = () => import('./new-expedition-panel').then((module) => module.NewExpeditionPanel);
const loadNewTask = () => import('./new-task-panel').then((module) => module.NewTaskPanel);
const loadSignatures = () => import('./signature-list').then((module) => module.SignatureList);
const viewLoading = () => <LoadingState variant="list" label="Carregando…" />;
const TaskBoard = dynamic(loadBoard, { loading: viewLoading });
const TaskCalendar = dynamic(loadCalendar, { loading: viewLoading });
const NotificationList = dynamic(loadNotices, { loading: viewLoading });
const ExpeditionList = dynamic(loadExpeditions, { loading: viewLoading });
const NewExpeditionPanel = dynamic(loadNewExpedition);
const NewTaskPanel = dynamic(loadNewTask);
const SignatureList = dynamic(loadSignatures, { loading: viewLoading });
import { useAbsentToday, withAbsence } from './absent-today';
import './task-workspace.css';

type Catalog = {
  workflow: null | { stages: { code: string; name: string; terminal: boolean }[] };
  taskTypes: { id: string; code: string; name: string }[];
};

type Choices = { query: string; selection: RowSelectionState; groups: Record<string, boolean> };

type Allowed = (permission: string) => boolean;

const SEARCH_DELAY_MS = 300;
const BOARD_PAGE_SIZE = 100;

const noChoices = (query: string): Choices => ({ query, selection: {}, groups: {} });

function Notice({ title, children, alert }: { title: string; children?: ReactNode; alert?: boolean }) {
  return <StateCard tone={alert ? 'alert' : 'status'} title={title}>{children}</StateCard>;
}

export function TaskWorkspace() {
  const { session, authorization } = useLawSession();
  const allowed: Allowed = (permission) => Boolean(authorization?.moduleEnabled && authorization.permissions.includes(permission));

  return (
    <PageShell className="tasks">
      <header className="tasks-heading">
        <h1>Gestão de Expedições</h1>
        <p>{session.unitName ?? 'Unidade sem nome cadastrado'}</p>
      </header>
      {allowed('work.read')
        ? <Workspaces allowed={allowed} />
        : (
          <Notice title="Sem permissão para consultar tarefas">
            <p>{authorization ? 'Seu perfil ou a assinatura da unidade não permitem consultar tarefas.' : 'Sua conta não tem perfil nesta unidade.'} Solicite o ajuste ao administrador.</p>
          </Notice>
        )}
    </PageShell>
  );
}

/** Seletor de espaço de trabalho, usado quando a unidade tem mais de um espaço ativo (REI-541). */
function Workspaces({ allowed }: { allowed: Allowed }) {
  const spacesQuery = useWorkspaces();
  const spaces = spacesQuery.data ?? null;
  const failed = spacesQuery.isError && !spaces;
  const entryParams = useSearchParams();
  // `?espaco=todos` (indicadores do Início): os números de lá somam todos os espaços, e a lista abre no mesmo escopo.
  const [chosen, setChosen] = useState(() => (entryParams.get('espaco') === 'todos' ? LAW_ALL_SPACES : ''));
  const [running, setRunning] = useState(false);
  // Um clique em Quadro, Calendário ou Nova expedição no menu lateral reabre a lista na visão pedida.
  // A paleta de comandos (Etapa 4i) também chega aqui com `?q=TAR-…&abrir=<id>`, inclusive com esta página já aberta.
  const listEntry = ['visao', 'nova', 'q', 'abrir', 'de', 'ate', 'ordem'].map((name) => entryParams.get(name) ?? '').join('|');


  if (failed) {
    return (
      <Notice title="Não foi possível carregar os espaços de trabalho" alert>
        <Button action="retry" onClick={() => void spacesQuery.refetch()}>Tentar novamente</Button>
      </Notice>
    );
  }
  if (!spaces) return <LoadingState variant="list" label="Carregando tarefas…" />;
  // Com mais de um espaço, "Todos os espaços" junta a unidade inteira numa lista só (REI-830).
  const all = spaces.length > 1 && isAllSpaces(chosen);
  const space = spaces.find((item) => item.id === chosen) ?? spaces[0];
  if (!space) return <EmptyState illustration="workspace" title="Nenhum espaço de trabalho ativo"><p>A unidade ainda não tem um espaço de Gestão de Expedições ativo.</p></EmptyState>;
  const spaceId = all ? LAW_ALL_SPACES : space.id;
  return (
    <>
      {spaces.length > 1 && <WorkspaceSelect spaces={spaces} value={spaceId} disabled={running} onChange={setChosen} includeAll />}
      <TaskList key={`${spaceId}:${listEntry}`} spaceId={spaceId} spaces={spaces} allowed={allowed} running={running} onRunningChange={setRunning} />
    </>
  );
}

type TaskListProps = {
  /** Um espaço, ou `all` para todos os espaços ativos da unidade (REI-830): só leitura no agregado, escrita no espaço de cada item. */
  spaceId: string;
  spaces: readonly LawWorkSpaceSummary[];
  allowed: Allowed;
  /** While a batch runs, nothing that changes the selection or the query is available. */
  running: boolean;
  onRunningChange: (running: boolean) => void;
};

/** Visão inicial pedida pela URL (itens Quadro e Calendário do menu lateral). */
/** Transition type of a view switch: only it animates the content below the view chips. */
const VIEW_SWITCH = 'tasks-view';
const viewSwap = { [VIEW_SWITCH]: 'law-swap', default: 'none' };

/** Switches the view in a transition tagged as a view switch, so <ViewSwap> crossfades it. */
function switchView(change: () => void) {
  startTransition(() => {
    addTransitionType(VIEW_SWITCH);
    change();
  });
}

/**
 * The content of one view of the list. A view switch crossfades it (motion.css, `.law-swap`): as an update within the
 * list views and as an exit and an enter between the other views. Anything else inside a view changes at once.
 */
function ViewSwap({ children }: { children: ReactNode }) {
  return (
    <ViewTransition enter={viewSwap} exit={viewSwap} update={viewSwap} default="none">
      <div className="tasks-view">{children}</div>
    </ViewTransition>
  );
}

function viewFromParam(value: string | null): 'tasks' | 'board' | 'calendar' | 'expeditions' | 'signatures' {
  return value === 'expedicoes' ? 'expeditions' : value === 'quadro' ? 'board' : value === 'calendario' ? 'calendar' : value === 'assinaturas' ? 'signatures' : 'tasks';
}

/** `?de=AAAA-MM-DD&ate=AAAA-MM-DD`: a lista já filtrada pelo prazo, como o indicador do Início a contou. */
function entryFilters(params: Pick<URLSearchParams, 'get'>): Partial<TaskFilters> {
  const day = (name: string) => (/^\d{4}-\d{2}-\d{2}$/.test(params.get(name) ?? '') ? params.get(name)! : '');
  // Quem chega por uma busca (`q`) procura algo certo, que pode já estar concluído.
  return { finished: Boolean(params.get('q')?.trim()), dueFrom: day('de'), dueTo: day('ate'), sort: params.get('ordem') === 'prazo' ? 'due' : '' };
}

/** Junta os catálogos dos espaços pelo código, para os filtros da lista com todos os espaços. */
function mergeCatalogs(catalogs: readonly Catalog[]): Catalog | null {
  const first = catalogs[0];
  if (!first) return null;
  const stages = mergeByCode(catalogs.map((catalog) => catalog.workflow?.stages));
  return { workflow: first.workflow && { ...first.workflow, stages }, taskTypes: mergeByCode(catalogs.map((catalog) => catalog.taskTypes)) };
}

function TaskList({ spaceId, spaces, allowed, running, onRunningChange }: TaskListProps) {
  useEffect(() => { void Promise.all([loadBoard(), loadCalendar(), loadExpeditions(), loadNotices(), loadSignatures(), loadNewExpedition(), loadNewTask()]); }, []);
  const absent = useAbsentToday();
  const queryClient = useQueryClient();
  const { session, authorization } = useLawSession();
  const base = spaceBase(spaceId);
  // Todos os espaços (REI-830): a lista, as assinaturas e os avisos leem do agregado; cada escrita vai para o espaço
  // do próprio item. Quadro, calendário, expedições e cadastro pedem um espaço.
  const aggregate = isAllSpaces(spaceId);
  const spaceOf = (row: Pick<LawTaskListRow, 'spaceId'>) => aggregate ? row.spaceId : spaceId;
  const spaceName = (id: string) => spaces.find((item) => item.id === id)?.name ?? 'Espaço sem nome';
  const { preferences, loaded, problem, update } = useTaskPreferences();
  const [localDisplay, setLocalDisplay] = useState<TaskDisplayPreferences>(() => readTaskDisplayPreferences());
  // Deep-link REI-673: `?q=CNJ` abre a lista já filtrada pelo processo.
  // REI-699: `?visao=quadro|calendario` abre a visão pedida no menu lateral; `?nova=expedicao` abre o cadastro.
  const params = useSearchParams();
  const initialQ = params.get('q')?.trim() ?? '';
  const wantsNewExpedition = params.get('nova') === 'expedicao';
  const [newHandled, setNewHandled] = useState(false);
  const [prefilledCnj, setPrefilledCnj] = useState('');
  const [filters, setFilters] = useState<TaskFilters>(() => ({ ...emptyFilters, q: initialQ, ...entryFilters(params) }));
  const [search, setSearch] = useState(initialQ);
  const [page, setPage] = useState(1);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [view, setView] = useState<'tasks' | 'board' | 'calendar' | 'expeditions' | 'signatures' | 'notices'>(() => {
    const asked = viewFromParam(params.get('visao'));
    return aggregate && asked !== 'signatures' ? 'tasks' : asked;
  });
  const setWidth = (width: ListWidth) => {
    const next = { ...localDisplay, width };
    setLocalDisplay(next);
    writeTaskDisplayPreferences(next);
  };
  const [report, setReport] = useState<BulkReport | null>(null);
  const [creating, setCreating] = useState<'task' | 'expedition' | null>(null);
  const [opened, setOpened] = useState<{ task: LawTaskListRow } | { expeditionId: string; spaceId: string } | null>(null);
  // The board needs more of the work at once than a page of the list.
  const query = taskQuery(filters, page, view === 'board' ? BOARD_PAGE_SIZE : LAW_TASK_LIST_DEFAULT_PAGE_SIZE);
  const { list: loadedList, error: loadError, changed, pending: requestPending, refreshing, reload } = useTaskList(`${base}/tasks?${query}`);
  // A typed search is already a new intent even before its debounced request starts.
  const searchPending = search !== filters.q;
  const list = searchPending ? null : loadedList;
  const error = searchPending ? null : loadError;
  const pending = requestPending || searchPending;
  const signatures = useSignatures(base, list, true);
  const waiting = signatures.items?.length ?? 0;
  const notifications = useNotifications(base, list);
  const unread = notifications.list?.unread ?? 0;
  // Selection and opened groups belong to one query: a new filter or page starts clean, and going
  // back to a previous one does not bring its selection back.
  const [stored, setStored] = useState<Choices>(() => noChoices(query));
  const choices = stored.query === query ? stored : noChoices(query);
  if (stored !== choices) setStored(choices);
  // `?abrir=<id>` (paleta de comandos): quando a lista filtrada chega, abre a tarefa pedida, uma vez só.
  const openId = params.get('abrir');
  const [openHandled, setOpenHandled] = useState(false);
  if (openId && !openHandled && list) {
    setOpenHandled(true);
    const row = list.items.find((item) => item.id === openId);
    if (row) setOpened({ task: row });
  }
  const canAssign = allowed('work.assign');
  const canCreate = allowed('work.create') && !aggregate;
  const selectedRows = (list?.items ?? []).filter((row) => choices.selection[taskRowKey(row, aggregate)]);
  const selectedSpaces = [...new Set(selectedRows.map(spaceOf))];
  // O espaço em que se age: o do item aberto ou, nas ações em lote, o das tarefas escolhidas (um só por vez).
  const bulkSpace = !aggregate ? spaceId : selectedSpaces.length === 1 ? selectedSpaces[0]! : null;
  const actionSpace = !aggregate ? spaceId
    : opened ? ('task' in opened ? opened.task.spaceId : opened.spaceId)
      : bulkSpace;
  const actionBase = actionSpace === null ? null : spaceBase(actionSpace);
  // Quem pode receber a tarefa: na atribuição manual e na regra de criação (sem permissão de criar, só a manual).
  const manualQuery = useQuery({ ...lawQuery<AssignmentCandidate[]>(`${actionBase ?? base}/assignment-candidates?purpose=manual`), enabled: canAssign && actionBase !== null });
  const creationQuery = useQuery({ ...lawQuery<AssignmentCandidate[]>(`${base}/assignment-candidates?purpose=creation_rule`), enabled: canAssign && canCreate });
  const manualCandidates = manualQuery.data ?? null;
  const creationCandidates = creationQuery.data ?? null;
  const candidateFailures = [manualQuery.isError && 'manual', creationQuery.isError && 'creation_rule'].filter(Boolean);
  const retryCandidates = () => { if (manualQuery.isError) void manualQuery.refetch(); if (creationQuery.isError) void creationQuery.refetch(); };
  useEffect(() => {
    // Em todos os espaços não há onde criar: `?nova=expedicao` espera a escolha de um espaço.
    if (!wantsNewExpedition || newHandled || !canCreate || (canAssign && !creationCandidates)) return;
    setNewHandled(true);
    // `&processo=CNJ` (28/12/2026): a ficha do processo parado abre o cadastro já com o número.
    setPrefilledCnj(params.get('processo') ?? '');
    setCreating('expedition');
  }, [wantsNewExpedition, newHandled, canCreate, canAssign, creationCandidates, params]);

  useEffect(() => {
    if (running || search === filters.q) return;
    const timer = window.setTimeout(() => {
      setFilters((value) => ({ ...value, q: search }));
      setPage(1);
    }, SEARCH_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [running, search, filters.q]);

  // The list stays usable without these, only with fewer filter, creation and bulk options.
  // Com todos os espaços, cada espaço tem o seu catálogo: os filtros usam a junção e o detalhe, o do espaço da tarefa.
  const catalogSpaces = aggregate ? spaces.map((item) => item.id) : [spaceId];
  const catalogQueries = useQueries({ queries: catalogSpaces.map((id) => taskCatalogQuery<Catalog>(spaceBase(id))) });
  const catalogs = new Map(catalogSpaces.flatMap((id, index) => catalogQueries[index]?.data ? [[id, catalogQueries[index].data] as const] : []));
  const catalog = aggregate ? (catalogs.size === catalogSpaces.length ? mergeCatalogs([...catalogs.values()]) : null) : catalogs.get(spaceId) ?? null;
  const actionCatalog = actionSpace === null ? null : catalogs.get(actionSpace) ?? null;
  const membersQuery = useQuery({ ...spaceMembersQuery(actionBase ?? base), enabled: canAssign && actionBase !== null });
  const members = canAssign && actionBase !== null ? membersQuery.data ?? null : null;


  const lastPage = list ? Math.max(1, Math.ceil(list.total / list.pageSize)) : 1;
  // A page emptied by changes made elsewhere falls back to the last page that has rows.
  if (list && !pending && list.items.length === 0 && page > lastPage) setPage(lastPage);

  function change(next: Partial<TaskFilters>) {
    setFilters((value) => ({ ...value, ...next }));
    setPage(1);
    setReport(null);
  }

  function clearFilters() {
    setSearch('');
    change(emptyFilters);
  }

  const rows = list?.items ?? [];
  const stages = catalog?.workflow?.stages ?? [];
  // As etapas do espaço em que se age (no agregado, as do espaço da tarefa aberta ou das escolhidas).
  const actionStages = aggregate ? actionCatalog?.workflow?.stages ?? [] : stages;
  // Who can assign waits for the list of people, so the manual choice is not missing by accident.
  const adding = canCreate && (!canAssign || creationCandidates) ? { members: canAssign ? creationCandidates : null } : undefined;
  const selected = selectedRows;
  const filtering = hasFilters(filters) || search.trim() !== '';
  const hidesFinished = !filters.finished && !filters.stage;
  // O filtro de responsável lista as pessoas de um espaço: no agregado ele fica de fora.
  const filterMembers = aggregate ? null : members;
  const activeFilters = [
    search.trim() && `Busca: ${search.trim()}`,
    filters.mine && 'Minhas tarefas',
    filters.pending && 'Responsável a confirmar',
    filters.finished && 'Com as concluídas',
    filters.due === 'overdue' && 'Vencidas',
    filters.due === 'today' && 'Vencendo hoje',
    filters.dueFrom && `Prazo a partir de: ${filters.dueFrom.split('-').reverse().join('/')}`,
    filters.dueTo && `Prazo até: ${filters.dueTo.split('-').reverse().join('/')}`,
    filters.type && `Tipo: ${catalog?.taskTypes.find((type) => type.code === filters.type)?.name ?? filters.type}`,
    filters.stage && `Etapa: ${stages.find((stage) => stage.code === filters.stage)?.name ?? filters.stage}`,
    filters.assignee && `Responsável: ${lawShortName(filterMembers?.find((member) => member.subject === filters.assignee)?.displayName) || 'Selecionado'}`,
    filters.priority && `Prioridade: ${priorityLabels[filters.priority]}`,
  ].filter(Boolean);
  const keyOfGroup = (group: LawTaskListGroup) => groupKey(group.expeditionId, aggregate ? group.spaceId : null);
  const isOpen = (group: LawTaskListGroup) => choices.groups[keyOfGroup(group)]
    ?? (filtering || !group.expeditionId || group.overdue > 0);
  const select = (label: string, key: 'type' | 'stage' | 'assignee' | 'priority', options: readonly (readonly [string, string])[]) => (
    <label>{label}
      <select value={filters[key]} onChange={(event) => change({ [key]: event.target.value })}>
        <option value="">Todos</option>
        {options.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
      </select>
    </label>
  );

  const views = (
    <div className="tasks-heading-bar">
    <div className="tasks-views" role="group" aria-label="Visão da lista">
      {([['tasks', 'Tarefas'], ['board', 'Quadro'], ['calendar', 'Calendário'], ['expeditions', 'Expedições'],
        ['signatures', waiting ? `Assinaturas (${waiting})` : 'Assinaturas'],
        ['notices', unread ? `Avisos (${unread})` : 'Avisos']] as const).map(([code, text]) => {
        // Quadro, calendário e expedições mexem em um fluxo de etapas: com todos os espaços, pedem um espaço.
        const needsSpace = aggregate && (code === 'board' || code === 'calendar' || code === 'expeditions');
        return (
        <button type="button" key={code} className="task-chip" aria-pressed={view === code} disabled={running || needsSpace}
          title={needsSpace ? 'Escolha um espaço de trabalho para usar esta visão.' : undefined}
          onClick={() => {
            if (code === view) return;
            switchView(() => {
              setView(code);
              setPage(1);
              setStored(noChoices(query));
            });
            // Expeditions may change while they are shown, so the tasks are read again on the way back.
            if (view === 'expeditions') reload();
            if (code === 'signatures') signatures.reload();
            if (code === 'notices') notifications.reload();
          }}>{text}</button>
        );
      })}
    </div>
    {allowed('work.create') && (
      <div className="tasks-create">
        <Button action="create" isDisabled={running || !canCreate || !catalog?.workflow || (canAssign && !creationCandidates)} onClick={() => setCreating('task')}>Nova tarefa</Button>
        <Button action="create" className="act-main" isDisabled={running || !canCreate || (canAssign && !creationCandidates)} onClick={() => setCreating('expedition')}>Nova expedição</Button>
      </div>
    )}
    </div>
  );

  function created() {
    reload();
    // A lista de expedições lê por conta própria; fora dela não há leitura a repetir.
    void queryClient.invalidateQueries({ predicate: ({ queryKey }) => String(queryKey[1]).includes('/expedition-list') });
  }

  /* Os painéis saem animados: o AnimatePresence os mantém na página até o fim da saída (Dialog do @fokus/ui). */
  const creation = (
    <AnimatePresence>
      {creating === 'task' && canCreate && catalog && (
        <NewTaskPanel key="new-task" spaceId={spaceId} members={canAssign ? creationCandidates : null} canReadProcess={allowed('process.read')}
          onCreated={created} onClose={() => setCreating(null)} />
      )}
      {creating === 'expedition' && canCreate && (
        <NewExpeditionPanel key="new-expedition" spaceId={spaceId} members={canAssign ? creationCandidates : null} canReadProcess={allowed('process.read')} initialCnj={prefilledCnj}
          onCreated={created} onClose={() => { setPrefilledCnj(''); setCreating(null); }} />
      )}
    </AnimatePresence>
  );

  if (view === 'signatures') {
    return (
      <div className="tasks-panel">
        {views}
        {creation}
        <ViewSwap>
          <SignatureList spaceId={spaceId} items={signatures.items} failed={signatures.failed} canSign={allowed('work.update')}
            canConfigure={allowed('work.catalog.manage')} onRetry={signatures.reload}
            onSigned={() => { signatures.reload(); notifications.reload(); reload(); }} />
        </ViewSwap>
      </div>
    );
  }

  if (view === 'notices') {
    return (
      <div className="tasks-panel">
        {views}
        {creation}
        <ViewSwap>
          <NotificationList spaceId={spaceId} list={notifications.list} failed={notifications.failed} onChanged={notifications.reload}
            onOpenTask={(notice) => {
              // The task opens when it is on the page already; otherwise the list searches for its process.
              const row = rows.find((item) => item.id === notice.workItemId && (!aggregate || item.spaceId === notice.spaceId));
              switchView(() => setView('tasks'));
              if (row) setOpened({ task: row }); else { setSearch(notice.cnj); change({ finished: true }); }
            }} />
        </ViewSwap>
      </div>
    );
  }

  if (view === 'expeditions') {
    return (
      <div className="tasks-panel">
        {views}
        {creation}
        <ViewSwap>
          <ExpeditionList spaceId={spaceId} stages={stages} initialSearch={initialQ}
            canChange={allowed('work.update')} canCancel={canAssign} adding={adding} />
        </ViewSwap>
      </div>
    );
  }

  return (
    <div className={`tasks-panel tasks-list-display tasks-list-display--${localDisplay.width}`}>
      {views}
      {list && <ExpeditionsOverview groups={list.groups} rows={list.items} total={list.total} shown={list.items.length} />}
      <fieldset className="tasks-lock" disabled={running}>
      <div className="tasks-toolbar">
        <input type="search" aria-label="Buscar por número CNJ, título ou responsável" placeholder="Buscar por CNJ, título ou responsável"
          maxLength={100} value={search} onChange={(event) => setSearch(event.target.value)} />
        <ToolMenu label="Filtros">
          <span className="tool-menu__label">Atalhos</span>
          <button type="button" aria-pressed={filters.mine} onClick={() => change({ mine: !filters.mine })}>Minhas</button>
          <button type="button" aria-pressed={filters.due === 'overdue'} onClick={() => change({ due: filters.due === 'overdue' ? '' : 'overdue' })}>
            Vencidas {list && <b className="task-due--overdue">{list.quickCounts.overdue}</b>}
          </button>
          <button type="button" aria-pressed={filters.due === 'today'} onClick={() => change({ due: filters.due === 'today' ? '' : 'today' })}>Vencendo hoje</button>
          <button type="button" aria-pressed={filters.pending} onClick={() => change({ pending: !filters.pending })}>
            Responsável a confirmar {list && <b>{list.quickCounts.pendingConfirmation}</b>}
          </button>
          <button type="button" aria-pressed={filters.finished} onClick={() => change({ finished: !filters.finished })}>Mostrar concluídas</button>
          <hr className="tool-menu__sep" />
          <button type="button" aria-expanded={filtersOpen} aria-controls="task-filters" onClick={() => setFiltersOpen((value) => !value)}>Mais filtros</button>
          {filtering && <button className="fs-btn act-clear" type="button" onClick={clearFilters}>Limpar filtros</button>}
        </ToolMenu>
        {/* O calendário não tem colunas nem densidade. */}
        {view !== 'calendar' && (
          <ToolMenu label="Exibir" className="tool-menu--columns">
            <ColumnMenu columns={preferences.columns} disabled={!loaded} onChange={(columns) => update({ ...preferences, columns })} />
            <button type="button" disabled={!loaded} aria-pressed={preferences.density === 'comfortable'}
              onClick={() => update({ ...preferences, density: preferences.density === 'compact' ? 'comfortable' : 'compact' })}>
              Densidade: {preferences.density === 'compact' ? 'compacta' : 'confortável'}
            </button>
            <button type="button" aria-pressed={localDisplay.width === 'wide'}
              onClick={() => setWidth(localDisplay.width === 'standard' ? 'wide' : 'standard')}>
              Largura: {localDisplay.width === 'standard' ? 'padrão' : 'ampla'}
            </button>
          </ToolMenu>
        )}
      </div>

      {aggregate && (
        <p className="tasks-scope" role="note" data-testid="tasks-scope">
          Todos os espaços da unidade · {plural(spaces.length, 'espaço', 'espaços')}. Cada tarefa é alterada no próprio espaço; para cadastrar ou usar o quadro, o calendário e as expedições, escolha um espaço.
        </p>
      )}

      {candidateFailures.length > 0 && (
        <p className="tasks-alert" role="alert">Não foi possível carregar as pessoas disponíveis para atribuição.{' '}
          <button type="button" className="fs-btn act-retry act-sm" onClick={retryCandidates}>Tentar novamente</button>
        </p>
      )}

      <div id="task-filters" className="tasks-filters" hidden={!filtersOpen}>
        {select('Tipo', 'type', (catalog?.taskTypes ?? []).map((type) => [type.code, type.name] as const))}
        {select('Etapa', 'stage', (catalog?.workflow?.stages ?? []).map((stage) => [stage.code, stage.name] as const))}
        {filterMembers && select('Responsável', 'assignee', filterMembers.map((member) => [member.subject, withAbsence(personName(member), member.subject, absent)] as const))}
        {select('Prioridade', 'priority', EXPEDITION_PRIORITIES.map((priority) => [priority, priorityLabels[priority]] as const))}
        <label>Prazo a partir de
          <input type="date" value={filters.dueFrom} max={filters.dueTo || undefined} onChange={(event) => change({ dueFrom: event.target.value })} />
        </label>
        <label>Prazo até
          <input type="date" value={filters.dueTo} min={filters.dueFrom || undefined} onChange={(event) => change({ dueTo: event.target.value })} />
        </label>
        <label>Ordenar por
          <select value={filters.sort} onChange={(event) => change({ sort: event.target.value as TaskFilters['sort'] })}>
            <option value="">Pontuação da unidade</option>
            <option value="due">Prazo mais próximo</option>
          </select>
        </label>
      </div>

      {activeFilters.length > 0 && (
        <div className="tasks-active-filters" role="status" aria-label="Filtros ativos">
          <strong>Filtros ativos:</strong> {activeFilters.join(' · ')}
        </div>
      )}

      {problem && <p className="tasks-alert" role="alert">{problem}</p>}
      {report && (
        <div className="tasks-report" role="status">
          <p>{report.done} de {plural(report.total, 'tarefa atualizada', 'tarefas atualizadas')}.</p>
          {report.failures.length > 0 && <ul>{report.failures.map((failure) => <li key={failure.id}>{failure.title}: {failure.reason}.</li>)}</ul>}
          <Button action="cancel" onClick={() => setReport(null)}>Fechar</Button>
        </div>
      )}

      <ViewSwap>
        {!pending && error === 'forbidden' && <Notice title="Sem permissão para consultar tarefas" alert />}
        {!pending && error === 'failed' && (
          <Notice title={list ? 'Não foi possível atualizar a lista' : 'Não foi possível carregar as tarefas'} alert>
            <p>{list ? 'Os dados exibidos podem estar desatualizados.' : 'O serviço do Fokus Law não respondeu.'}</p>
            <Button action="retry" onClick={reload}>Tentar novamente</Button>
          </Notice>
        )}
        {!list && (pending || !error) && <LoadingState variant="list" label="Carregando tarefas…" />}
        {view !== 'calendar' && list && list.visibleTotal === 0 && <EmptyState illustration="tasks" title="Nenhuma tarefa"><p>Ainda não há tarefas visíveis para você {aggregate ? 'nos espaços da unidade' : 'neste espaço'}.</p></EmptyState>}
        {view !== 'calendar' && list && list.visibleTotal > 0 && list.total === 0 && (
          <EmptyState illustration="search" title={filtering ? 'Nenhuma tarefa corresponde à busca' : 'Nenhuma tarefa ativa'}
            action={<>
              {hidesFinished && <Button action="open" onClick={() => change({ finished: true })}>Mostrar concluídas</Button>}
              {filtering && <Button action="clear" onClick={clearFilters}>Limpar filtros</Button>}
            </>}>
            <p>{hidesFinished ? 'As concluídas estão ocultas.' : ''}{filtering ? ' Altere a busca ou os filtros para ver outras tarefas.' : ''}</p>
          </EmptyState>
        )}
        {view === 'calendar' && (list || pending) && error !== 'forbidden' && (
          <div hidden={pending}>
            <TaskCalendar spaceId={spaceId} filters={query} stamp={list} onOpen={(task) => setOpened({ task })} />
          </div>
        )}
        {/* Sem linhas, o quadro fica enquanto oculta as concluídas: o Desfazer da última concluída depende dele. */}
        {list && (rows.length > 0 || (hidesFinished && list.visibleTotal > 0)) && view === 'board' && (
          <TaskBoard spaceId={spaceId} rows={rows} groups={list?.groups} stages={stages} canMove={allowed('work.update')} refreshing={pending || refreshing} hidesFinished={hidesFinished}
            onMoved={reload} onOpen={(task) => setOpened({ task })} />
        )}
        {list && rows.length > 0 && view === 'tasks' && (
          <fieldset className="tasks-lock" disabled={running} aria-busy={pending || refreshing}>
            <TaskTable
              rows={rows}
              groups={list.groups}
              preferences={preferences}
              selection={choices.selection}
              onSelectionChange={(selection) => setStored({ ...choices, selection })}
              changed={changed}
              isOpen={isOpen}
              onToggle={(group) => setStored({ ...choices, groups: { ...choices.groups, [keyOfGroup(group)]: !isOpen(group) } })}
              onOpenTask={(task) => setOpened({ task })}
              onOpenExpedition={allowed('work.update') ? (expeditionId, groupSpace) => setOpened({ expeditionId, spaceId: aggregate ? groupSpace : spaceId }) : undefined}
              aggregate={aggregate}
              spaceName={spaceName}
            />
          </fieldset>
        )}
      </ViewSwap>
      <p className="visually-hidden" role="status">{changed.size > 0 ? plural(changed.size, 'tarefa alterada desde a última leitura', 'tarefas alteradas desde a última leitura') : ''}</p>

      </fieldset>

      {creation}
      <AnimatePresence>
      {opened && 'task' in opened && (
        <TaskDetailPanel key="task-detail" spaceId={spaceOf(opened.task)}
          task={rows.find((row) => taskRowKey(row, aggregate) === taskRowKey(opened.task, aggregate)) ?? opened.task} stages={actionStages}
          members={canAssign ? members : null} canChange={allowed('work.update')} canReadProcess={allowed('process.read')}
          onChanged={reload} onClose={() => setOpened(null)} />
      )}
      {opened && 'expeditionId' in opened && (
        <ExpeditionPanel key="expedition-detail" spaceId={opened.spaceId} expeditionId={opened.expeditionId} stages={actionStages} canChange={allowed('work.update')}
          canCancel={canAssign} adding={adding} onChanged={reload} onClose={() => setOpened(null)} />
      )}
      </AnimatePresence>

      {aggregate && !running && !pending && selectedSpaces.length > 1 && (
        <p className="tasks-alert" role="alert">As ações em lote valem para um espaço por vez: escolha tarefas de um só espaço.</p>
      )}
      {(running || (!pending && selected.length > 0)) && bulkSpace !== null && (canAssign || allowed('work.update')) && (
        <BulkBar
          spaceId={bulkSpace}
          actorSubject={session.subject}
          rows={selected}
          members={canAssign ? manualCandidates : null}
          canAssign={canAssign}
          canMove={allowed('work.update')}
          canConfirm={allowed('work.confirm_assignment')}
          requiresConfirmation={Boolean(authorization?.policies.assignments_require_confirmation)}
          running={running}
          refreshing={refreshing}
          onRunningChange={onRunningChange}
          onClear={() => setStored({ ...choices, selection: {} })}
          onFinished={(result) => {
            setReport(result);
            // The failed tasks stay selected for another attempt.
            setStored({ ...choices, selection: Object.fromEntries(result.failures.map((failure) => [aggregate ? `${bulkSpace}/${failure.id}` : failure.id, true as const])) });
            reload();
          }}
        />
      )}

      {view !== 'calendar' && list && list.total > 0 && (
        <footer className="tasks-footer">
          <span>Exibindo {list.items.length} de {plural(list.total, 'tarefa', 'tarefas')} · {list.pageSize} por página</span>
          <nav aria-label="Paginação">
            <Button action="step" isDisabled={running || refreshing || pending || page <= 1} onClick={() => setPage(page - 1)}>Anterior</Button>
            <span>Página {page} de {lastPage}</span>
            <Button action="step" isDisabled={running || refreshing || pending || page >= lastPage} onClick={() => setPage(page + 1)}>Próxima</Button>
          </nav>
        </footer>
      )}
    </div>
  );
}
