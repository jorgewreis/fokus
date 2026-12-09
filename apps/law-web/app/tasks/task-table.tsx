'use client';

import Checkbox from '@atlaskit/checkbox';
import type { LawTaskListGroup, LawTaskListPreferences, LawTaskListRow } from '@fokus/contracts';
import {
  columnOrderingFeature,
  columnVisibilityFeature,
  createColumnHelper,
  rowSelectionFeature,
  tableFeatures,
  useTable,
  type RowSelectionState,
} from '@tanstack/react-table';
import { ConfidentialityBadge, WorkStatusBadge } from '@fokus/ui';
import { Fragment, useRef, useState } from 'react';
import { deadlineKindFromExpedition, deadlineListHint } from './deadline-presentation-model';
import { columnLabels, criterionLabel, dueLabel, groupKey, groupTitle, legalPriorityLabels, personName, plural } from './format';
import { StreamIcon } from '../stream-icon';
import { DueMark } from '../stream-icon';

const features = tableFeatures({ columnOrderingFeature, columnVisibilityFeature, rowSelectionFeature });
const helper = createColumnHelper<typeof features, LawTaskListRow>();

const columns = helper.columns([
  helper.display({
    id: 'select',
    cell: ({ row }) => (
      <Checkbox
        isChecked={row.getIsSelected()}
        onChange={() => row.toggleSelected()}
        label={<span className="visually-hidden">Selecionar {row.original.title}</span>}
      />
    ),
  }),
  helper.display({
    id: 'cnj',
    cell: ({ row }) => (
      <span className="task-cnj">
        {row.original.cnj}
        {row.original.confidentialityLevel > 0 && <ConfidentialityBadge level={row.original.confidentialityLevel} compact />}
      </span>
    ),
  }),
  helper.display({ id: 'type', cell: ({ row }) => <span className="task-tag">{row.original.type.name}</span> }),
  helper.display({ id: 'title', cell: ({ row }) => row.original.title }),
  helper.display({ id: 'stage', cell: ({ row }) => <WorkStatusBadge name={row.original.stage.name} category={row.original.stage.category} /> }),
  helper.display({
    id: 'assignee',
    cell: ({ row }) => (
      <span className="task-assignee">
        <span className="task-muted">{row.original.assignee ? personName(row.original.assignee) : 'Sem responsável'}</span>
        {row.original.assignmentPending && <span className="task-pending">Aguardando confirmação</span>}
      </span>
    ),
  }),
  helper.display({
    id: 'due',
    cell: ({ row }) => (
      <span
        className={`task-due task-due--${row.original.dueStatus}`}
        title={deadlineListHint(deadlineKindFromExpedition(row.original.expeditionId), row.original)}
      >
        <DueMark dueStatus={row.original.dueStatus} daysUntilDue={row.original.daysUntilDue} stageCategory={row.original.stage.category} />{dueLabel(row.original)}
      </span>
    ),
  }),
  helper.display({
    id: 'priorities',
    cell: ({ row }) => (
      <span className="task-tags">
        {row.original.legalPriorities.map((code) => <span className="task-tag" key={code}>{legalPriorityLabels[code]}</span>)}
      </span>
    ),
  }),
]);

function Ranking({ row }: { row: LawTaskListRow }) {
  return (
    <>
      <p><strong>{plural(row.ranking.score, 'ponto', 'pontos')}</strong> na ordenação</p>
      {row.ranking.criteria.length > 0
        ? <ul>{row.ranking.criteria.map((criterion) => <li key={criterion.code}>{criterionLabel(criterion)}: {criterion.points}</li>)}</ul>
        : <p>{row.dueStatus === 'closed' ? 'Tarefas encerradas não pontuam.' : 'Nenhum critério somou pontos.'}</p>}
      <p className="task-muted">As expedições seguem a maior pontuação entre suas tarefas. Em caso de empate, a criada primeiro vem antes.</p>
    </>
  );
}

const statusIcon: Record<string, string> = { open: '○', doing: '◐', waiting: '◌', completed: '✔', done: '✔', closed: '✔' };

/** Closes the menu that holds the pressed item, so it does not stay open after the action. */
function closeMenu(event: { currentTarget: HTMLElement }) {
  (event.currentTarget.closest('details') as HTMLDetailsElement | null)?.removeAttribute('open');
}

/** A "⋯" menu whose list is placed with fixed positioning, so the table's scroll area does not clip it. */
export function ActionMenu({ label, children }: { label: string; children: React.ReactNode }) {
  const element = useRef<HTMLDetailsElement>(null);
  const [place, setPlace] = useState<{ top: number; left: number } | null>(null);
  return (
    <details ref={element} className="task-menu" onToggle={() => {
      const summary = element.current?.querySelector('summary');
      if (element.current?.open && summary) {
        const rect = summary.getBoundingClientRect();
        setPlace({ top: rect.bottom + 4, left: Math.max(8, rect.right - 200) });
      }
    }}>
      <summary role="button" aria-label={label}><StreamIcon name="Navigation-Menu-Horizontal--Streamline-Ultimate.png" /></summary>
      <ul style={place ? { position: 'fixed', top: place.top, left: place.left, right: 'auto', zIndex: 20 } : undefined}>{children}</ul>
    </details>
  );
}

export type TaskTableProps = {
  rows: readonly LawTaskListRow[];
  groups: readonly LawTaskListGroup[];
  preferences: LawTaskListPreferences;
  selection: RowSelectionState;
  onSelectionChange: (selection: RowSelectionState) => void;
  changed: ReadonlySet<string>;
  isOpen: (group: LawTaskListGroup) => boolean;
  onToggle: (group: LawTaskListGroup) => void;
  onOpenTask: (row: LawTaskListRow) => void;
  /** Absent when the user cannot change expeditions. */
  onOpenExpedition?: (expeditionId: string) => void;
};

export function TaskTable({ rows, groups, preferences, selection, onSelectionChange, changed, isOpen, onToggle, onOpenTask, onOpenExpedition }: TaskTableProps) {
  const [explained, setExplained] = useState('');
  const table = useTable({
    features,
    columns,
    data: rows,
    getRowId: (row) => row.id,
    state: {
      columnOrder: preferences.columns.map((column) => column.id),
      columnVisibility: Object.fromEntries(preferences.columns.map((column) => [column.id, column.visible])),
      rowSelection: selection,
    },
    onRowSelectionChange: (updater) => onSelectionChange(typeof updater === 'function' ? updater(selection) : updater),
  });

  const visible = table.getVisibleLeafColumns();
  const tableRows = table.getRowModel().rows;
  const allSelected = table.getIsAllRowsSelected();

  return (
    <div className="task-table-scroll" role="region" aria-label="Lista de tarefas por expedição; role horizontalmente para ver as colunas" tabIndex={0}>
      <table className={`task-table task-table--${preferences.density}`} aria-label="Tarefas por expedição">
        <thead>
          <tr>
            {visible.map((column) => (
              <th key={column.id} scope="col" className={`task-col task-col--${column.id}`}>
                {column.id === 'select' ? (
                  <Checkbox
                    isChecked={allSelected}
                    isIndeterminate={!allSelected && table.getIsSomeRowsSelected()}
                    onChange={() => table.toggleAllRowsSelected(!allSelected)}
                    label={<span className="visually-hidden">Selecionar todas desta página</span>}
                  />
                ) : columnLabels[column.id as keyof typeof columnLabels]}
              </th>
            ))}
          </tr>
        </thead>
        {groups.map((group) => {
          const open = isOpen(group);
          return (
            <tbody key={groupKey(group.expeditionId)}>
              <tr className="task-group">
                <th colSpan={visible.length} scope="colgroup">
                  <div className="task-group__line">
                    <button type="button" aria-expanded={open} onClick={() => onToggle(group)}>
                      <StreamIcon name="Arrow-Down-1--Streamline-Ultimate.png" rotate={open ? 0 : -90} />
                      {groupTitle(group)}
                    </button>
                    {group.origin && <span className="task-muted">Origem: {group.origin}</span>}
                    <span className="task-muted">{plural(group.total, 'tarefa', 'tarefas')}</span>
                    {group.overdue > 0 && <span className="task-due--overdue">{plural(group.overdue, 'vencida', 'vencidas')}</span>}
                    {group.dueToday > 0 && <span className="task-due--today">{group.dueToday} a vencer</span>}
                    {group.overdue === 0 && group.dueToday === 0 && <span className="task-muted">nenhuma vencida</span>}
                    {group.expeditionId && (
                      <span className="task-progress">
                        <progress max={100} value={group.progress} aria-label={`Progresso de ${groupTitle(group)}`} />
                        <span aria-hidden="true">{group.progress}%</span>
                      </span>
                    )}
                    {group.expeditionId && onOpenExpedition && (
                      <ActionMenu label={`Ações da expedição ${group.title ?? 'sem título'}`}>
                        <ul>
                          <li><button type="button" aria-label={`Dados da expedição ${group.title ?? 'sem título'}`}
                            onClick={(event) => { closeMenu(event); onOpenExpedition(group.expeditionId!); }}>Dados da expedição</button></li>
                        </ul>
                      </ActionMenu>
                    )}
                  </div>
                </th>
              </tr>
              {open && tableRows.filter((row) => row.original.expeditionId === group.expeditionId).map((row) => (
                <Fragment key={row.id}>
                  <tr className={[row.getIsSelected() ? 'is-selected' : '', changed.has(row.id) ? 'is-changed' : ''].join(' ').trim() || undefined}>
                    {row.getVisibleCells().map((cell) => (
                      <td key={cell.id} className={`task-col task-col--${cell.column.id}`}>
                        {cell.column.id === 'title' && <span className="task-status" aria-hidden="true" title={`Etapa: ${row.original.stage.name}`}>{statusIcon[row.original.stage.category] ?? '○'}</span>}
                        <table.FlexRender cell={cell} />
                        {cell.column.id === 'title' && changed.has(row.id) && <span className="task-changed">Alterada</span>}
                        {cell.column.id === 'title' && (
                          <ActionMenu label={`Ações de ${row.original.title}`}>
                            <ul>
                              <li><button type="button" onClick={(event) => { closeMenu(event); onOpenTask(row.original); }}>Detalhes de {row.original.title}</button></li>
                              <li><button type="button" aria-expanded={explained === row.id} aria-label={`Critérios da posição de ${row.original.title}`}
                                onClick={() => setExplained((current) => current === row.id ? '' : row.id)}>Critérios da posição</button></li>
                            </ul>
                          </ActionMenu>
                        )}
                      </td>
                    ))}
                  </tr>
                  {explained === row.id && (
                    <tr className="task-ranking"><td colSpan={visible.length}><Ranking row={row.original} /></td></tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          );
        })}
      </table>
    </div>
  );
}
