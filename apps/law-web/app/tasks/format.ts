import type {
  ExpeditionPriority,
  LawLegalPriorityCode,
  LawTaskListColumn,
  LawTaskListGroup,
  LawTaskListRow,
  LawTaskRankingCriterion,
} from '@fokus/contracts';
import { formatCourtDate } from '../../lib/dates';

export type TaskFilters = {
  q: string;
  mine: boolean;
  pending: boolean;
  /** Mostra também as concluídas e canceladas, ocultas por padrão. */
  finished: boolean;
  due: '' | 'overdue' | 'today';
  dueFrom: string;
  dueTo: string;
  type: string;
  stage: string;
  assignee: string;
  priority: '' | ExpeditionPriority;
  /** Empty keeps the unit's scoring. */
  sort: '' | 'due';
};

export const emptyFilters: TaskFilters = { q: '', mine: false, pending: false, finished: false, due: '', dueFrom: '', dueTo: '', type: '', stage: '', assignee: '', priority: '', sort: '' };

export function taskQuery(filters: TaskFilters, page: number, pageSize: number): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    // Quem escolhe uma etapa quer ver o que há nela, inclusive a de conclusão.
    if (key === 'finished') { if (!value && !filters.stage) params.set('open', 'true'); continue; }
    const text = typeof value === 'string' ? value.trim() : value ? 'true' : '';
    if (text) params.set(key, text);
  }
  params.set('page', String(page));
  params.set('pageSize', String(pageSize));
  return params.toString();
}

export const hasFilters = (filters: TaskFilters): boolean =>
  // Ordering and showing the finished ones narrow nothing, so they do not count as filters.
  Object.entries(filters).some(([key, value]) => key !== 'sort' && key !== 'finished' && (typeof value === 'string' ? value.trim() !== '' : value));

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
  detained_elsewhere: 'Preso em outro processo',
};

export const personName = (person: { displayName: string | null }): string => person.displayName ?? 'Sem nome cadastrado';

/** Responsável nas tarefas: nome e último sobrenome, em duas palavras (Jorge, 24/12/2026). O nome inteiro fica na dica. */
export const shortPersonName = (person: { displayName: string | null }): string => {
  const words = person.displayName?.trim().split(/\s+/).filter(Boolean) ?? [];
  if (!words.length) return personName({ displayName: null });
  return words.length > 2 ? `${words[0]} ${words.at(-1)}` : words.join(' ');
};

export const plural = (count: number, one: string, many: string): string => `${count} ${count === 1 ? one : many}`;

export function dueLabel(row: Pick<LawTaskListRow, 'dueStatus' | 'daysUntilDue'>): string {
  if (row.dueStatus === 'closed') return 'Encerrada';
  if (row.daysUntilDue === null) return 'Sem prazo';
  if (row.dueStatus === 'overdue') return `Vencida há ${plural(-row.daysUntilDue, 'dia', 'dias')}`;
  if (row.dueStatus === 'today') return 'Vence hoje';
  return `em ${plural(row.daysUntilDue, 'dia', 'dias')}`;
}

export function criterionLabel(criterion: LawTaskRankingCriterion): string {
  const days = criterion.days ?? 0;
  const level = criterion.level ? priorityLabels[criterion.level].toLowerCase() : '';
  switch (criterion.code) {
    case 'overdue': return `Prazo vencido há ${plural(days, 'dia', 'dias')}`;
    case 'due_today': return 'Prazo vence hoje';
    case 'upcoming': return 'Prazo a vencer';
    case 'legal_priorities':
      return (criterion.uncappedPoints ?? 0) > criterion.points
        ? `Prioridades legais (soma ${criterion.uncappedPoints}, limitada ao teto ${criterion.cap})`
        : 'Prioridades legais';
    case 'task_priority': return `Prioridade da tarefa: ${level}`;
    case 'expedition_priority': return `Prioridade da expedição: ${level}`;
    case 'age': return `Criada há ${plural(days, 'dia', 'dias')}`;
  }
}

export const shortDay = (instant: string): string => formatCourtDate(instant);

export function groupTitle(group: Pick<LawTaskListGroup, 'expeditionId' | 'title' | 'createdAt'>): string {
  if (!group.expeditionId) return 'Tarefas avulsas';
  const created = group.createdAt ? ` · criada em ${formatCourtDate(group.createdAt)}` : '';
  return `Expedição · ${group.title ?? 'sem título'}${created}`;
}

/** Dados de apoio do grupo: o ato de origem e a data, sem repetir o nome da expedição. */
export function groupDetails(group: Pick<LawTaskListGroup, 'origin' | 'createdAt'>): string {
  return [group.origin, group.createdAt ? `criada em ${formatCourtDate(group.createdAt)}` : null].filter(Boolean).join(' · ');
}

/** Chave do grupo na tela. Com todos os espaços (REI-830) o grupo é do espaço e da expedição, como no servidor. */
export const groupKey = (expeditionId: string | null, spaceId?: string | null): string =>
  `${spaceId ? `${spaceId}/` : ''}${expeditionId ?? 'standalone'}`;

/** Chave da tarefa na tela. Com todos os espaços (REI-830) o id só é único dentro do espaço. */
export const taskRowKey = (row: { id: string; spaceId?: string }, aggregate: boolean): string =>
  aggregate ? `${row.spaceId ?? ''}/${row.id}` : row.id;
