'use client';

import { useAbsentToday } from './absent-today';
import { personName } from './format';
import './assignee-name.css';

/** Responsável da tarefa nas listas, com o aviso quando está afastado hoje (REI-718). */
export function AssigneeName({ assignee }: { assignee: { subject: string; displayName: string | null } | null }) {
  const absent = useAbsentToday();
  if (!assignee) return <span className="task-muted">Sem responsável</span>;
  return <span className="task-muted">{personName(assignee)}{absent.has(assignee.subject) && <span className="task-absent"> · afastado hoje</span>}</span>;
}
