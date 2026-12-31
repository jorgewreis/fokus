'use client';

import { tipProps } from '../hint-layer';
import { Checkbox, ConfidentialityBadge, WorkStatusBadge, Icon } from '@fokus/ui';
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
import { Fragment, useState } from 'react';
import { deadlineKindFromExpedition, deadlineListHint } from './deadline-presentation-model';
import { columnLabels, criterionLabel, dueLabel, groupDetails, groupKey, groupTitle, legalPriorityLabels, plural, taskRowKey } from './format';
import { AssigneeName } from './assignee-name';
import { ExpeditionStep } from './expedition-step';
import { ActionMenu } from './action-menu';
import { DocumentNumber } from './document-number';
import { DueMark, StatusIcon } from '../law-icons';
import { shortTaskTitle, TaskTitle } from './task-title';
import './task-table.css';

const features = tableFeatures({ columnOrderingFeature, columnVisibilityFeature, rowSelectionFeature });
const helper = createColumnHelper<typeof features, LawTaskListRow>();

const columns = helper.columns([
  helper.display({
    id: 'select',
    cell: ({ row }) => (
      <Checkbox
        isChecked={row.getIsSelected()}
        onChange={() => row.toggleSelected()}
        label={<span className="visually-hidden">Selecionar {shortTaskTitle(row.original.title)}</span>}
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
  helper.display({ id: 'title', cell: ({ row }) => (
    <span><TaskTitle title={row.original.title} />{row.original.document?.own && <> <DocumentNumber document={row.original.document} /></>}</span>
  ) }),
  helper.display({ id: 'stage', cell: ({ row }) => <WorkStatusBadge name={row.original.stage.name} category={row.original.stage.category} /> }),
  helper.display({
    id: 'assignee',
    cell: ({ row }) => (
      <span className="task-assignee">
        <AssigneeName assignee={row.original.assignee} />
        {row.original.assignmentPending && <span className="task-pending">Responsável a confirmar</span>}
      </span>
    ),
  }),
  helper.display({
    id: 'due',
    cell: ({ row }) => (
      <span
        className={`task-due task-due--${row.original.dueStatus}`}
        {...tipProps(deadlineListHint(deadlineKindFromExpedition(row.original.expeditionId), row.original))}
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

/** Do que trata a expedição, sem precisar abri-la: o processo sempre; fechada, também o vencimento e o responsável da vez. */
function GroupSummary({ rows, open }: { rows: readonly LawTaskListRow[]; open: boolean }) {
  // A tarefa da vez: a aberta que vence antes. Só com concluídas na página, vale a primeira.
  const current = [...rows].sort((a, b) => Number(a.dueStatus === 'closed') - Number(b.dueStatus === 'closed') || (a.dueAt ?? '9').localeCompare(b.dueAt ?? '9'))[0];
  if (!current) return null;
  return (
    <span className="task-group__summary">
      <span className="task-cnj">{current.cnj}{current.confidentialityLevel > 0 && <ConfidentialityBadge level={current.confidentialityLevel} compact />}</span>
      {!open && current.dueStatus !== 'closed' && (
        <>
          <span className={`task-due task-due--${current.dueStatus}`}><DueMark dueStatus={current.dueStatus} daysUntilDue={current.daysUntilDue} stageCategory={current.stage.category} />{dueLabel(current)}</span>
          <AssigneeName assignee={current.assignee} />
        </>
      )}
    </span>
  );
}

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
  onOpenExpedition?: (expeditionId: string, spaceId: string) => void;
  /** Every space of the unit in one list (REI-830): rows and groups are told by space, and each group names its space. */
  aggregate?: boolean;
  spaceName?: (spaceId: string) => string;
};

export function TaskTable({ rows, groups, preferences, selection, onSelectionChange, changed, isOpen, onToggle, onOpenTask, onOpenExpedition, aggregate = false, spaceName }: TaskTableProps) {
  const [explained, setExplained] = useState('');
  const table = useTable({
    features,
    columns,
    data: rows,
    getRowId: (row) => taskRowKey(row, aggregate),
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
                    label={<span className="visually-hidden task-select-all">Selecionar todas desta página</span>}
                  />
                ) : columnLabels[column.id as keyof typeof columnLabels]}
              </th>
            ))}
          </tr>
        </thead>
        {groups.map((group) => {
          const open = isOpen(group);
          const mine = tableRows.filter((row) => row.original.expeditionId === group.expeditionId && (!aggregate || row.original.spaceId === group.spaceId));
          return (
            <tbody data-expedition={group.expeditionId ? true : undefined} data-open={open || undefined} key={groupKey(group.expeditionId, aggregate ? group.spaceId : null)}>
              <tr className="task-group">
                <th colSpan={visible.length} scope="colgroup">
                  <div className="task-group__line">
                    <button type="button" aria-expanded={open} aria-label={groupTitle(group)} onClick={() => onToggle(group)}>
                      <Icon name="chevron-down" rotate={open ? 0 : -90} />
                      {group.expeditionId ? group.title ?? 'Expedição sem título' : groupTitle(group)}
                    </button>
                    {aggregate && <span className="task-muted task-space">Espaço: {spaceName?.(group.spaceId) ?? group.spaceId}</span>}
                    {group.expeditionId && <ExpeditionStep step={group.step} />}
                    {group.expeditionId && <GroupSummary rows={mine.map((row) => row.original)} open={open} />}
                    <DocumentNumber document={group.document} />
                    {group.overdue > 0 && <span className="task-due--overdue">{plural(group.overdue, 'vencida', 'vencidas')}</span>}
                    {group.dueToday > 0 && <span className="task-due--today">{group.dueToday} a vencer</span>}
                    <span className="task-muted task-group__details">{group.expeditionId ? groupDetails(group) : plural(group.total, 'tarefa', 'tarefas')}</span>
                    {group.expeditionId && onOpenExpedition && (
                      <ActionMenu label={`Ações da expedição ${group.title ?? 'sem título'}`}>
                        <ul>
                          <li><button type="button" aria-label={`Dados da expedição ${group.title ?? 'sem título'}`}
                            onClick={() => onOpenExpedition(group.expeditionId!, group.spaceId)}>Dados da expedição</button></li>
                        </ul>
                      </ActionMenu>
                    )}
                  </div>
                </th>
              </tr>
              {open && mine.map((row) => (
                <Fragment key={row.id}>
                  <tr className={[row.getIsSelected() ? 'is-selected' : '', changed.has(row.id) ? 'is-changed' : ''].join(' ').trim() || undefined}>
                    {row.getVisibleCells().map((cell) => (
                      <td key={cell.id} className={`task-col task-col--${cell.column.id}`}>
                        {cell.column.id === 'title' && <span className="task-status" aria-hidden="true" {...tipProps(`Etapa: ${row.original.stage.name}`)}><StatusIcon category={row.original.stage.category} /></span>}
                        <table.FlexRender cell={cell} />
                        {cell.column.id === 'title' && changed.has(row.id) && <span className="task-changed">Alterada</span>}
                        {cell.column.id === 'title' && (
                          <ActionMenu label={`Ações de ${shortTaskTitle(row.original.title)}`}>
                            <ul>
                              <li><button type="button" onClick={() => onOpenTask(row.original)}>Detalhes de {shortTaskTitle(row.original.title)}</button></li>
                              <li><button type="button" aria-expanded={explained === row.id} aria-label={`Critérios da posição de ${shortTaskTitle(row.original.title)}`}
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
