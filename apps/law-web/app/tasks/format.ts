import type {
  ExpeditionPriority,
  LawLegalPriorityCode,
  LawTaskListColumn,
  LawTaskListGroup,
  LawTaskListRow,
} from '@fokus/contracts';

export type TaskFilters = {
  q: string;
  mine: boolean;
  due: '' | 'overdue' | 'today';
  type: string;
  stage: string;
  assignee: string;
  priority: '' | ExpeditionPriority;
};

export const emptyFilters: TaskFilters = { q: '', mine: false, due: '', type: '', stage: '', assignee: '', priority: '' };

export function taskQuery(filters: TaskFilters, page: number, pageSize: number): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    const text = typeof value === 'string' ? value.trim() : value ? 'true' : '';
    if (text) params.set(key, text);
  }
  params.set('page', String(page));
  params.set('pageSize', String(pageSize));
  return params.toString();
}

export const hasFilters = (filters: TaskFilters): boolean =>
  Object.values(filters).some((value) => (typeof value === 'string' ? value.trim() !== '' : value));

export const columnLabels: Record<LawTaskListColumn, string> = {
  select: 'Seleção',
  cnj: 'Processo (CNJ)',
  type: 'Tipo',
  title: 'Título',
  stage: 'Etapa',
  assignee: 'Responsável',
  due: 'Prazo',
  priorities: 'Prioridades',
};

export const priorityLabels: Record<ExpeditionPriority, string> = {
  low: 'Baixa',
  medium: 'Média',
  high: 'Alta',
  urgent: 'Urgente',
  critical: 'Crítica',
};

export const legalPriorityLabels: Record<LawLegalPriorityCode, string> = {
  child_or_adolescent: 'Criança/adolescente',
  person_with_disability: 'Pessoa com deficiência',
  elderly: 'Idoso',
  detained_defendant: 'Réu preso',
  domestic_violence: 'Violência doméstica',
};

export const personName = (person: { displayName: string | null }): string => person.displayName ?? 'Sem nome cadastrado';

export const plural = (count: number, one: string, many: string): string => `${count} ${count === 1 ? one : many}`;

export function dueLabel(row: Pick<LawTaskListRow, 'dueStatus' | 'daysUntilDue'>): string {
  if (row.dueStatus === 'closed') return 'Encerrada';
  if (row.daysUntilDue === null) return 'Sem prazo';
  if (row.dueStatus === 'overdue') return `▲ Vencida há ${plural(-row.daysUntilDue, 'dia', 'dias')}`;
  if (row.dueStatus === 'today') return '● Vence hoje';
  return `em ${plural(row.daysUntilDue, 'dia', 'dias')}`;
}

const shortDate = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Bahia' });

export function groupTitle(group: Pick<LawTaskListGroup, 'expeditionId' | 'title' | 'createdAt'>): string {
  if (!group.expeditionId) return 'Tarefas avulsas';
  const created = group.createdAt ? ` · criada em ${shortDate.format(new Date(group.createdAt))}` : '';
  return `Expedição · ${group.title ?? 'sem título'}${created}`;
}

export const groupKey = (expeditionId: string | null): string => expeditionId ?? 'standalone';
