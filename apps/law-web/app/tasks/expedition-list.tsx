'use client';

import { AnimatePresence } from 'motion/react';
import type { AssignmentCandidate } from './assignment-candidate';

import { Button, Checkbox, ConfidentialityBadge, DataTable, EmptyState, LoadingState, StateCard, WorkStatusBadge, type DataColumn } from '@fokus/ui';
import {
  EXPEDITION_PRIORITIES,
  LAW_TASK_LIST_DEFAULT_PAGE_SIZE,
  type LawExpeditionList,
  type LawExpeditionListRow,
} from '@fokus/contracts';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { LawApiError } from '../../lib/law-api';
import { lawQuery } from '../../lib/law-query';
import { plural, priorityLabels, shortDay } from './format';
import { ExpeditionStep } from './expedition-step';
import { ExpeditionPanel } from './item-panel';
import {
  readExpeditionDisplayPreferences,
  writeExpeditionDisplayPreferences,
  type ExpeditionDisplayPreferences,
  type ListDensity,
  type ListWidth,
} from './list-display-preferences';
import { ActionMenu } from './action-menu';
import { ToolMenu } from './tool-menu';
import { DeadlineIcon } from '../law-icons';
import './task-table.css';
import './expedition-list.css';

const labels: Record<string, string> = {
  title: 'Expedição', step: 'Etapa', document: 'Documento', origin: 'Origem', priority: 'Prioridade', stage: 'Situação',
  progress: 'Andamento', overdue: 'Atrasos', pending: 'A confirmar', due: 'Próximo prazo', created: 'Criada em', open: 'Ações',
};
const essential = ['title', 'open'];
const columnIds = Object.keys(labels);
// The columns that start hidden; the others start shown, as the approved layout.
const startsHidden = ['origin', 'priority', 'progress', 'pending', 'created'];

function loadDisplay(): ExpeditionDisplayPreferences {
  const stored = readExpeditionDisplayPreferences(columnIds.filter((id) => !essential.includes(id)));
  return {
    ...stored,
    // Essential columns are never stored as hidden overrides.
    columns: Object.fromEntries(Object.entries(stored.columns).filter(([id]) => !essential.includes(id))),
  };
}

/** Célula sem valor: some no cartão do celular, onde não há cabeçalho que a explique. */
const blank = <span className="task-muted task-blank">—</span>;

const columnsFor = (onOpen: (row: LawExpeditionListRow) => void): DataColumn<LawExpeditionListRow>[] => ([
  {
    id: 'title',
    cell: (row) => (
      <span className="expedition-title">
        <b>{row.title}</b>
        <span className="task-cnj">
          {row.cnj}
          {row.confidentialityLevel > 0 && <ConfidentialityBadge level={row.confidentialityLevel} compact />}
        </span>
      </span>
    ),
  },
  { id: 'step', cell: (row) => (row.stage.category === 'cancelled' ? blank : <ExpeditionStep step={row.step} />) },
  {
    id: 'document',
    cell: (row) => row.document
      ? <span className="expedition-document"><span className="task-tag">{row.document.type}</span>{row.document.number && <b> {row.document.number}</b>}</span>
      : blank,
  },
  { id: 'origin', cell: (row) => <span className="task-muted">{row.origin}</span> },
  { id: 'priority', cell: (row) => <span className="task-tag">{priorityLabels[row.priority]}</span> },
  { id: 'stage', cell: (row) => <WorkStatusBadge name={row.stage.name} category={row.stage.category} /> },
  {
    id: 'progress',
    cell: (row) => (
      <span className="expedition-progress">
        <span className="expedition-progress__bar" aria-hidden="true"><i style={{ width: `${row.progress}%` }} /></span>
        <span className="task-muted">{row.completed} de {row.tasks} · {row.progress}%</span>
      </span>
    ),
  },
  {
    id: 'overdue',
    cell: (row) => row.overdue > 0
      ? <span className="task-due--overdue"><DeadlineIcon state="overdue" /> {plural(row.overdue, 'vencida', 'vencidas')}</span>
      : <span className={`task-muted${row.dueToday > 0 ? '' : ' task-blank'}`}>{row.dueToday > 0 ? `${row.dueToday} a vencer hoje` : 'nenhuma'}</span>,
  },
  {
    id: 'pending',
    cell: (row) => row.pendingConfirmation > 0
      ? <span className="task-pending">{row.pendingConfirmation} aguardando</span>
      : <span className="task-muted task-blank">nenhum</span>,
  },
  { id: 'due', cell: (row) => row.nextDueAt ? <><span className="task-only-card">Prazo: </span>{shortDay(row.nextDueAt)}</> : blank },
  { id: 'created', cell: (row) => <span className="task-muted">{shortDay(row.createdAt)}</span> },
  {
    id: 'open',
    cell: (row) => (
      <ActionMenu label={`Ações de ${row.title}`}>
        <li><button className="fs-btn act-open act-sm" type="button" aria-label={`Dados da expedição ${row.title}`} onClick={() => onOpen(row)}>Abrir expedição</button></li>
      </ActionMenu>
    ),
  },
] satisfies Omit<DataColumn<LawExpeditionListRow>, 'header'>[]).map((column) => ({ ...column, header: labels[column.id], className: `task-col task-col--${column.id}` }));

type Filters = { q: string; mine: boolean; due: '' | 'overdue' | 'today'; pending: boolean; priority: string; finished: boolean; sort: string };
const empty: Filters = { q: '', mine: false, due: '', pending: false, priority: '', finished: false, sort: '' };

function queryOf(filters: Filters, page: number): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (key === 'finished') { if (!value) params.set('open', 'true'); continue; }
    const text = typeof value === 'string' ? value.trim() : value ? 'true' : '';
    if (text) params.set(key, text);
  }
  params.set('page', String(page));
  params.set('pageSize', String(LAW_TASK_LIST_DEFAULT_PAGE_SIZE));
  return params.toString();
}

function useExpeditions(path: string) {
  // staleTime 0: toda montagem e troca de filtro lê de novo; enquanto isso, as linhas anteriores ficam na tela.
  const query = useQuery({ ...lawQuery<LawExpeditionList>(path), staleTime: 0, refetchOnWindowFocus: false, placeholderData: keepPreviousData });
  const { refetch } = query;
  const reload = useCallback(() => void refetch(), [refetch]);
  useEffect(() => {
    const refresh = () => { if (document.visibilityState === 'visible') reload(); };
    document.addEventListener('visibilitychange', refresh);
    return () => document.removeEventListener('visibilitychange', refresh);
  }, [reload]);
  // Old rows are kept only for a failed refresh of the same query, never after access is refused.
  const forbidden = query.isError && query.error instanceof LawApiError && query.error.status === 403;
  return {
    list: forbidden ? null : query.data ?? null,
    error: (forbidden ? 'forbidden' : query.isError ? 'failed' : null) as 'forbidden' | 'failed' | null,
    pending: query.isPending || query.isPlaceholderData,
    reload,
  };
}

export type ExpeditionListProps = {
  spaceId: string;
  stages: readonly { code: string; name: string }[];
  canChange: boolean;
  canCancel: boolean;
  adding?: { members: readonly AssignmentCandidate[] | null };
  /** Busca que já vem no endereço (`q`): quem chega por ela procura algo certo, que pode estar concluído. */
  initialSearch?: string;
};

export function ExpeditionList({ spaceId, stages, canChange, canCancel, adding, initialSearch = '' }: ExpeditionListProps) {
  const [filters, setFilters] = useState<Filters>({ ...empty, q: initialSearch, finished: Boolean(initialSearch) });
  const [search, setSearch] = useState(initialSearch);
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

  const narrowed = Boolean(search.trim() || filters.mine || filters.due || filters.pending || filters.priority);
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

  const columns = useMemo(() => columnsFor((row) => setOpened(row.id)), []);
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
          {chip('Responsável a confirmar', filters.pending, { pending: !filters.pending }, list?.quickCounts.pendingConfirmation)}
          {chip('Mostrar concluídas', filters.finished, { finished: !filters.finished })}
          <hr className="tool-menu__sep" />
          <label className="tool-menu__field">Prioridade
            <select value={filters.priority} onChange={(event) => change({ priority: event.target.value })}>
              <option value="">Todas</option>
              {EXPEDITION_PRIORITIES.map((priority) => <option key={priority} value={priority}>{priorityLabels[priority]}</option>)}
            </select>
          </label>
        </ToolMenu>
        <ToolMenu label="Exibir" className="tool-menu--columns">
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
        <StateCard tone="alert" title={error === 'forbidden' ? 'Sem permissão para consultar expedições' : 'Não foi possível carregar as expedições'}>
          {error === 'failed' && <Button action="retry" onClick={reload}>Tentar novamente</Button>}
        </StateCard>
      )}
      {!list && (pending || !error) && <LoadingState variant="list" label="Carregando expedições…" />}
      {list && list.visibleTotal === 0 && <EmptyState illustration="tasks" title="Nenhuma expedição"><p>Ainda não há expedições visíveis para você neste espaço.</p></EmptyState>}
      {list && list.visibleTotal > 0 && list.total === 0 && (
        <EmptyState illustration="search" title={narrowed ? 'Nenhuma expedição corresponde à busca' : 'Nenhuma expedição ativa'}
          action={<>
            {!filters.finished && <Button action="open" onClick={() => change({ finished: true })}>Mostrar concluídas</Button>}
            {narrowed && <Button action="clear" onClick={() => { setSearch(''); change(empty); }}>Limpar filtros</Button>}
          </>}>
          <p>{filters.finished ? '' : 'As concluídas estão ocultas.'}{narrowed ? ' Altere a busca ou os filtros para ver outras expedições.' : ''}</p>
        </EmptyState>
      )}
      {list && list.items.length > 0 && (
        <DataTable className={`task-table task-table--expeditions task-table--${display.density}`} aria-label="Expedições" columns={columns} rows={list.items}
          getRowId={(row) => row.id} hidden={columnIds.filter((id) => !shown(id))}
          scroll={{ className: 'task-table-scroll', label: 'Lista de expedições; role horizontalmente para ver as colunas', busy: pending }} />
      )}
      {list && list.total > 0 && (
        <footer className="tasks-footer">
          <span>Exibindo {list.items.length} de {plural(list.total, 'expedição', 'expedições')} · {list.pageSize} por página</span>
          <nav aria-label="Paginação">
            <Button action="step" isDisabled={pending || page <= 1} onClick={() => setPage(page - 1)}>Anterior</Button>
            <span>Página {page} de {lastPage}</span>
            <Button action="step" isDisabled={pending || page >= lastPage} onClick={() => setPage(page + 1)}>Próxima</Button>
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
