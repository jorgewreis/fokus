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
import { columnLabels, dueLabel, groupKey, groupTitle, legalPriorityLabels, personName, plural } from './format';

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
    cell: ({ row }) => <span className="task-muted">{row.original.assignee ? personName(row.original.assignee) : 'Sem responsável'}</span>,
  }),
  helper.display({
    id: 'due',
    cell: ({ row }) => <span className={`task-due task-due--${row.original.dueStatus}`}>{dueLabel(row.original)}</span>,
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

export type TaskTableProps = {
  rows: readonly LawTaskListRow[];
  groups: readonly LawTaskListGroup[];
  preferences: LawTaskListPreferences;
  selection: RowSelectionState;
  onSelectionChange: (selection: RowSelectionState) => void;
  changed: ReadonlySet<string>;
  isOpen: (group: LawTaskListGroup) => boolean;
  onToggle: (group: LawTaskListGroup) => void;
};

export function TaskTable({ rows, groups, preferences, selection, onSelectionChange, changed, isOpen, onToggle }: TaskTableProps) {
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
    <div className="task-table-scroll">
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
                      <span aria-hidden="true">{open ? '▾' : '▸'}</span>
                      {groupTitle(group)}
                    </button>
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
                  </div>
                </th>
              </tr>
              {open && tableRows.filter((row) => row.original.expeditionId === group.expeditionId).map((row) => (
                <tr key={row.id} className={[row.getIsSelected() ? 'is-selected' : '', changed.has(row.id) ? 'is-changed' : ''].join(' ').trim() || undefined}>
                  {row.getVisibleCells().map((cell) => (
                    <td key={cell.id} className={`task-col task-col--${cell.column.id}`}>
                      <table.FlexRender cell={cell} />
                      {cell.column.id === 'title' && changed.has(row.id) && <span className="task-changed">Alterada</span>}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          );
        })}
      </table>
    </div>
  );
}
