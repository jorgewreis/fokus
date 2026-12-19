import type { LawTaskDueStatus, LawTaskListRow } from '@fokus/contracts';

/** Prazos gerenciais do processo na ficha (REI-862): tarefas abertas com data-limite, ordenadas pela Agenda. */

const DUE_STATUS_ORDER: Record<LawTaskDueStatus, number> = {
  overdue: 0,
  today: 1,
  upcoming: 2,
  closed: 3,
};

export const dueStatusLabels: Record<LawTaskDueStatus, string> = {
  overdue: 'Atrasado',
  today: 'Vence hoje',
  upcoming: 'A vencer',
  closed: 'Encerrado',
};

export const PROCESS_DEADLINES_NOTE =
  'Prazos gerenciais das tarefas deste processo. O vencimento segue a Agenda da unidade (dias sem expediente passam ao próximo dia útil). Não substituem prazo processual.';

export function deadlinesCountText(count: number): string {
  return count === 1 ? '1 prazo' : `${count} prazos`;
}

/** Só tarefas abertas com prazo; atrasadas e de hoje primeiro. */
export function processDeadlinesFromTasks(rows: readonly LawTaskListRow[]): LawTaskListRow[] {
  return rows
    .filter((row) => row.dueAt
      && row.dueStatus !== 'closed'
      && row.stage.category !== 'completed'
      && row.stage.category !== 'cancelled')
    .slice()
    .sort((a, b) => {
      const byStatus = DUE_STATUS_ORDER[a.dueStatus] - DUE_STATUS_ORDER[b.dueStatus];
      if (byStatus !== 0) return byStatus;
      return (a.dueAt ?? '').localeCompare(b.dueAt ?? '');
    });
}
