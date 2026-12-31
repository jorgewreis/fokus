import type { LawTaskDueStatus, LawTaskListRow } from '@fokus/contracts';
import { formatCourtDate } from '../../lib/dates';
import { dueLabel } from '../tasks/format';

/** As tarefas do processo na ficha: as abertas primeiro, pela urgência, e as encerradas depois, da mais recente à mais antiga. */

export const LINKED_TASKS_NOTE = 'O vencimento segue a Agenda da unidade e não substitui o prazo processual.';

type Row = Pick<LawTaskListRow, 'dueAt' | 'dueStatus' | 'daysUntilDue' | 'doubledTerm'> & { stage: Pick<LawTaskListRow['stage'], 'category'> };
const DUE_ORDER: Record<LawTaskDueStatus, number> = { overdue: 0, today: 1, upcoming: 2, closed: 3 };

export const isClosedTask = (row: Row): boolean => row.dueStatus === 'closed' || row.stage.category === 'completed' || row.stage.category === 'cancelled';

export function sortLinkedTasks<T extends Row>(rows: readonly T[]): T[] {
  return rows.slice().sort((a, b) => {
    const closed = Number(isClosedTask(a)) - Number(isClosedTask(b));
    if (closed) return closed;
    if (isClosedTask(a)) return (b.dueAt ?? '').localeCompare(a.dueAt ?? '');
    // Sem prazo, a tarefa aberta fica depois das que têm.
    return Number(!a.dueAt) - Number(!b.dueAt) || DUE_ORDER[a.dueStatus] - DUE_ORDER[b.dueStatus] || (a.dueAt ?? '').localeCompare(b.dueAt ?? '');
  });
}

/** O prazo diz o que a data significa: a da tarefa encerrada é a que ela tinha, e não a da conclusão. */
export function linkedTaskDue(row: Row): string {
  if (!row.dueAt) return 'sem prazo';
  const date = `${formatCourtDate(row.dueAt)}${row.doubledTerm ? ' (em dobro)' : ''}`;
  if (isClosedTask(row)) return `prazo era ${date}`;
  if (row.dueStatus === 'today') return `vence hoje, ${date}`;
  if (row.dueStatus === 'overdue') return `venceu em ${date}, ${dueLabel(row).replace('Vencida ', '')}`;
  return `vence em ${date}${row.daysUntilDue === null ? '' : `, ${dueLabel(row)}`}`;
}
