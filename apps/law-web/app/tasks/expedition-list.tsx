'use client';

import { AnimatePresence } from 'motion/react';
import type { AssignmentCandidate } from './assignment-candidate';

import Button from '../action-button';
import Checkbox from '@atlaskit/checkbox';
import {
  EXPEDITION_PRIORITIES,
  LAW_TASK_LIST_DEFAULT_PAGE_SIZE,
  type LawExpeditionList,
  type LawExpeditionListRow,
} from '@fokus/contracts';
import { columnVisibilityFeature, createColumnHelper, tableFeatures, useTable } from '@tanstack/react-table';
import { ConfidentialityBadge, EmptyState, LoadingState, WorkStatusBadge } from '@fokus/ui';
import { useCallback, useEffect, useState } from 'react';
import { LawApiError, lawGet } from '../../lib/law-api';
import { plural, priorityLabels, shortDay } from './format';
import { ExpeditionPanel } from './item-panel';
import {
  readExpeditionDisplayPreferences,
  writeExpeditionDisplayPreferences,
  type ExpeditionDisplayPreferences,
  type ListDensity,
  type ListWidth,
} from './list-display-preferences';
import { ActionMenu } from './task-table';
import { ToolMenu } from './tool-menu';
import { StreamIcon } from '../stream-icon';
import { DEADLINE_ICON } from './deadline-state';

const features = tableFeatures({ columnVisibilityFeature });
const helper = createColumnHelper<typeof features, LawExpeditionListRow>();

const labels: Record<string, string> = {
  title: 'Expedição', document: 'Documento', recipient: 'Destinatário', origin: 'Origem', priority: 'Prioridade', stage: 'Situação',
  progress: 'Andamento', overdue: 'Atrasos', pending: 'Confirmações', due: 'Próximo prazo', created: 'Criada em', open: 'Ações',
};
const essential = ['title', 'open'];
const columnIds = Object.keys(labels);
// The columns that start hidden; the others start shown, as the approved layout.
const startsHidden = ['origin', 'priority', 'pending', 'created'];

function loadDisplay(): ExpeditionDisplayPreferences {
  const stored = readExpeditionDisplayPreferences(columnIds.filter((id) => !essential.includes(id)));
  return {
    ...stored,
    // Essential columns are never stored as hidden overrides.
    columns: Object.fromEntries(Object.entries(stored.columns).filter(([id]) => !essential.includes(id))),
  };
}

const columnsFor = (onOpen: (row: LawExpeditionListRow) => void) => helper.columns([
  helper.display({
    id: 'title',
    cell: ({ row }) => (
      <span className="expedition-title">
        <b>{row.original.title}</b>
        <span className="task-cnj">
          {row.original.cnj}
          {row.original.confidentialityLevel > 0 && <ConfidentialityBadge level={row.original.confidentialityLevel} compact />}
        </span>
      </span>
    ),
  }),
  helper.display({
    id: 'document',
    cell: ({ row }) => row.original.document
      ? <span className="expedition-document"><span className="task-tag">{row.original.document.type}</span>{row.original.document.number && <b> {row.original.document.number}</b>}</span>
      : <span className="task-muted">—</span>,
  }),
  helper.display({
    id: 'recipient',
    cell: ({ row }) => row.original.document?.recipient
      ? (
        <span className="expedition-recipient">
          {row.original.document.recipient}
          {row.original.document.fulfillmentSector && <span className="task-muted"> Cumpre: {row.original.document.fulfillmentSector}</span>}
        </span>
      )
      : <span className="task-muted">—</span>,
  }),
  helper.display({ id: 'origin', cell: ({ row }) => <span className="task-muted">{row.original.origin}</span> }),
  helper.display({ id: 'priority', cell: ({ row }) => <span className="task-tag">{priorityLabels[row.original.priority]}</span> }),
  helper.display({ id: 'stage', cell: ({ row }) => <WorkStatusBadge name={row.original.stage.name} category={row.original.stage.category} /> }),
  helper.display({
    id: 'progress',
    cell: ({ row }) => (
      <span className="expedition-progress">
        <span className="expedition-progress__bar" aria-hidden="true"><i style={{ width: `${row.original.progress}%` }} /></span>
        <span className="task-muted">{row.original.completed} de {row.original.tasks} · {row.original.progress}%</span>
      </span>
    ),
  }),
  helper.display({
    id: 'overdue',
    cell: ({ row }) => row.original.overdue > 0
      ? <span className="task-due--overdue"><StreamIcon name={DEADLINE_ICON.overdue} /> {plural(row.original.overdue, 'vencida', 'vencidas')}</span>
      : <span className="task-muted">{row.original.dueToday > 0 ? `${row.original.dueToday} a vencer hoje` : 'nenhuma'}</span>,
  }),
  helper.display({
    id: 'pending',
    cell: ({ row }) => row.original.pendingConfirmation > 0
      ? <span className="task-pending">{row.original.pendingConfirmation} aguardando</span>
      : <span className="task-muted">nenhuma</span>,
  }),
  helper.display({ id: 'due', cell: ({ row }) => row.original.nextDueAt ? shortDay(row.original.nextDueAt) : <span className="task-muted">—</span> }),
  helper.display({ id: 'created', cell: ({ row }) => <span className="task-muted">{shortDay(row.original.createdAt)}</span> }),
  helper.display({
    id: 'open',
    cell: ({ row }) => (
      <ActionMenu label={`Ações de ${row.original.title}`}>
        <li><button type="button" aria-label={`Dados da expedição ${row.original.title}`} onClick={() => onOpen(row.original)}>Abrir expedição</button></li>
      </ActionMenu>
    ),
  }),
]);

type Filters = { q: string; mine: boolean; due: '' | 'overdue' | 'today'; pending: boolean; priority: string; sort: string };
const empty: Filters = { q: '', mine: false, due: '', pending: false, priority: '', sort: '' };

function queryOf(filters: Filters, page: number): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    const text = typeof value === 'string' ? value.trim() : value ? 'true' : '';
    if (text) params.set(key, text);
  }
  params.set('page', String(page));
  params.set('pageSize', String(LAW_TASK_LIST_DEFAULT_PAGE_SIZE));
  return params.toString();
}

type Loaded = { path: string; list: LawExpeditionList | null; error: 'forbidden' | 'failed' | null };

function useExpeditions(path: string) {
  const [state, setState] = useState<Loaded>({ path: '', list: null, error: null });
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion((current) => current + 1), []);
  useEffect(() => {
    let active = true;
    lawGet<LawExpeditionList>(path).then(
      (list) => { if (active) setState({ path, list, error: null }); },
      (error: unknown) => {
        if (!active) return;
        const forbidden = error instanceof LawApiError && error.status === 403;
        // Old rows are kept only for a failed refresh of the same query, never after access is refused.
        setState((current) => ({ path, list: !forbidden && current.path === path ? current.list : null, error: forbidden ? 'forbidden' : 'failed' }));
      },
    );
    return () => { active = false; };
  }, [path, version]);
  useEffect(() => {
    const refresh = () => { if (document.visibilityState === 'visible') reload(); };
    document.addEventListener('visibilitychange', refresh);
    return () => document.removeEventListener('visibilitychange', refresh);
  }, [reload]);
  return { ...state, pending: state.path !== path, reload };
}

export type ExpeditionListProps = {
  spaceId: string;
  stages: readonly { code: string; name: string }[];
  canChange: boolean;
  canCancel: boolean;
  adding?: { members: readonly AssignmentCandidate[] | null };
};

export function ExpeditionList({ spaceId, stages, canChange, canCancel, adding }: ExpeditionListProps) {
  const [filters, setFilters] = useState<Filters>(empty);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [display, setDisplay] = useState<ExpeditionDisplayPreferences>(() => loadDisplay());
  const shown = (id: string) => display.columns[id] ?? !startsHidden.includes(id);
  const [opened, setOpened] = useState('');
  const { list, error, pending, reload } = useExpeditions(`/workspaces/${encodeURIComponent(spaceId)}/expedition-list?${queryOf(filters, page)}`);

  useEffect(() => {
    if (search === filters.q) return;
    const timer = window.setTimeout(() => { setFilters((value) => ({ ...value, q: search })); setPage(1); }, 300);
    return () => window.clearTimeout(timer);
  }, [search, filters.q]);

  const lastPage = list ? Math.max(1, Math.ceil(list.total / list.pageSize)) : 1;
  if (list && !pending && list.items.length === 0 && page > lastPage) setPage(lastPage);

  const change = (next: Partial<Filters>) => { setFilters((value) => ({ ...value, ...next })); setPage(1); };
  const saveDisplay = (next: ExpeditionDisplayPreferences) => {
    setDisplay(next);
    writeExpeditionDisplayPreferences(next);
  };
  const toggle = (id: string) => {
    saveDisplay({ ...display, columns: { ...display.columns, [id]: !shown(id) } });
  };
  const setDensity = (density: ListDensity) => saveDisplay({ ...display, density });
  const setWidth = (width: ListWidth) => saveDisplay({ ...display, width });

  const table = useTable({
    features,
    columns: columnsFor((row) => setOpened(row.id)),
    data: list?.items ?? [],
    getRowId: (row) => row.id,
    state: { columnVisibility: Object.fromEntries(columnIds.map((id) => [id, shown(id)])) },
  });
  const chip = (text: string, pressed: boolean, next: Partial<Filters>, count?: number) => (
    <button type="button" className="task-chip" aria-pressed={pressed} onClick={() => change(next)}>
      {text}{count === undefined ? null : <> <b>{count}</b></>}
    </button>
  );

  return (
    <div className={`tasks-list-display tasks-list-display--${display.width}`}>
      <div className="tasks-toolbar">
        <input type="search" aria-label="Buscar expedição por número CNJ ou título" placeholder="Buscar por CNJ ou título"
          maxLength={100} value={search} onChange={(event) => setSearch(event.target.value)} />
        <ToolMenu label="Filtros">
          <span className="tool-menu__label">Atalhos</span>
          {chip('Com tarefas minhas', filters.mine, { mine: !filters.mine })}
          {chip('Com atraso', filters.due === 'overdue', { due: filters.due === 'overdue' ? '' : 'overdue' }, list?.quickCounts.overdue)}
          {chip('Vencendo hoje', filters.due === 'today', { due: filters.due === 'today' ? '' : 'today' }, list?.quickCounts.dueToday)}
          {chip('Aguardando confirmação', filters.pending, { pending: !filters.pending }, list?.quickCounts.pendingConfirmation)}
          <hr className="tool-menu__sep" />
          <label className="tool-menu__field">Prioridade
            <select value={filters.priority} onChange={(event) => change({ priority: event.target.value })}>
              <option value="">Todas</option>
              {EXPEDITION_PRIORITIES.map((priority) => <option key={priority} value={priority}>{priorityLabels[priority]}</option>)}
            </select>
          </label>
        </ToolMenu>
        <ToolMenu label="Display">
          <label className="tool-menu__field">Ordenar por
            <select value={filters.sort} onChange={(event) => change({ sort: event.target.value })}>
              <option value="">O que pede atenção</option>
              <option value="due">Prazo mais próximo</option>
              <option value="created">Mais recentes</option>
            </select>
          </label>
          <hr className="tool-menu__sep" />
          <button type="button" aria-pressed={display.density === 'comfortable'}
            onClick={() => setDensity(display.density === 'compact' ? 'comfortable' : 'compact')}>
            Densidade: {display.density === 'compact' ? 'compacta' : 'confortável'}
          </button>
          <button type="button" aria-pressed={display.width === 'wide'}
            onClick={() => setWidth(display.width === 'standard' ? 'wide' : 'standard')}>
            Largura: {display.width === 'standard' ? 'padrão' : 'ampla'}
          </button>
          <hr className="tool-menu__sep" />
          <span className="tool-menu__label">Colunas</span>
          {Object.entries(labels).filter(([id]) => !essential.includes(id)).map(([id, label]) => (
            <Checkbox key={id} label={label} isChecked={shown(id)} onChange={() => toggle(id)} />
          ))}
        </ToolMenu>
      </div>

      {!pending && error && (
        <section className="route-state fs-card" role="alert">
          <h2>{error === 'forbidden' ? 'Sem permissão para consultar expedições' : 'Não foi possível carregar as expedições'}</h2>
          {error === 'failed' && <Button onClick={reload}>Tentar novamente</Button>}
        </section>
      )}
      {!list && (pending || !error) && <LoadingState variant="list" label="Carregando expedições…" />}
      {list && list.visibleTotal === 0 && <EmptyState illustration="tasks" title="Nenhuma expedição"><p>Ainda não há expedições visíveis para você neste espaço.</p></EmptyState>}
      {list && list.visibleTotal > 0 && list.total === 0 && (
        <EmptyState illustration="search" title="Nenhuma expedição corresponde à busca" action={<Button onClick={() => { setSearch(''); change(empty); }}>Limpar filtros</Button>}>
          <p>Altere a busca ou os filtros para ver outras expedições.</p>
        </EmptyState>
      )}
      {list && list.items.length > 0 && (
        <div className="task-table-scroll" role="region" aria-label="Lista de expedições; role horizontalmente para ver as colunas" tabIndex={0} aria-busy={pending}>
          <table className={`task-table task-table--${display.density}`} aria-label="Expedições">
            <thead>
              <tr>{table.getVisibleLeafColumns().map((column) => (
                <th key={column.id} scope="col" className={`task-col task-col--${column.id}`}>{labels[column.id]}</th>
              ))}</tr>
            </thead>
            <tbody>
              {table.getRowModel().rows.map((row) => (
                <tr key={row.id}>{row.getVisibleCells().map((cell) => (
                  <td key={cell.id} className={`task-col task-col--${cell.column.id}`}><table.FlexRender cell={cell} /></td>
                ))}</tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {list && list.total > 0 && (
        <footer className="tasks-footer">
          <span>Exibindo {list.items.length} de {plural(list.total, 'expedição', 'expedições')} · {list.pageSize} por página</span>
          <nav aria-label="Paginação">
            <Button appearance="subtle" isDisabled={pending || page <= 1} onClick={() => setPage(page - 1)}>Anterior</Button>
            <span>Página {page} de {lastPage}</span>
            <Button appearance="subtle" isDisabled={pending || page >= lastPage} onClick={() => setPage(page + 1)}>Próxima</Button>
          </nav>
        </footer>
      )}
      <AnimatePresence>
        {opened && (
          <ExpeditionPanel key="expedition-detail" spaceId={spaceId} expeditionId={opened} stages={stages} canChange={canChange} canCancel={canCancel} adding={adding}
            onChanged={reload} onClose={() => setOpened('')} />
        )}
      </AnimatePresence>
    </div>
  );
}
