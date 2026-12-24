'use client';

import { useAbsentToday } from './absent-today';
import { shortPersonName } from './format';
import './assignee-name.css';

/** Responsável da tarefa nas listas, com o aviso quando está afastado hoje (REI-718). */
export function AssigneeName({ assignee }: { assignee: { subject: string; displayName: string | null } | null }) {
  const absent = useAbsentToday();
  if (!assignee) return <span className="task-muted">Sem responsável</span>;
  const name = shortPersonName(assignee);
  const full = assignee.displayName && assignee.displayName !== name ? assignee.displayName : undefined;
  return <span className="task-muted"><span title={full}>{name}</span>{absent.has(assignee.subject) && <span className="task-absent"> · afastado hoje</span>}</span>;
}
