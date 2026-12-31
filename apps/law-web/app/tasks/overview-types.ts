import type { LawTaskListGroup, LawTaskListRow } from '@fokus/contracts';

/** Expedições de mesmo nome numa linha só: treze "Carta Recebida" soltas não dizem nada sem o processo. */
export type ExpeditionType = {
  title: string; count: number; late: number;
  /** Média das etapas concluídas, de 0 a 100. */
  progress: number;
  /** Próximo vencimento entre as tarefas abertas. */
  nextDueAt: string | null;
};

export function expeditionTypes(groups: readonly LawTaskListGroup[], rows: readonly Pick<LawTaskListRow, 'expeditionId' | 'spaceId' | 'dueAt' | 'dueStatus'>[]): ExpeditionType[] {
  const types = new Map<string, { groups: LawTaskListGroup[]; dues: string[] }>();
  for (const group of groups) {
    if (!group.expeditionId) continue;
    const title = group.title ?? 'Expedição sem título';
    const type = types.get(title) ?? { groups: [], dues: [] };
    type.groups.push(group);
    for (const row of rows) if (row.expeditionId === group.expeditionId && row.spaceId === group.spaceId && row.dueAt && row.dueStatus !== 'closed') type.dues.push(row.dueAt);
    types.set(title, type);
  }
  return [...types].map(([title, type]) => ({
    title, count: type.groups.length, late: type.groups.filter((group) => group.overdue > 0).length,
    progress: Math.round(type.groups.reduce((sum, group) => sum + group.progress, 0) / type.groups.length),
    nextDueAt: type.dues.sort()[0] ?? null,
    // O que vence antes vem antes.
  })).sort((a, b) => Number(!a.nextDueAt) - Number(!b.nextDueAt) || (a.nextDueAt ?? '').localeCompare(b.nextDueAt ?? '') || a.title.localeCompare(b.title, 'pt-BR'));
}

const many = (count: number, one: string, more: string) => `${count} ${count === 1 ? one : more}`;

/** Uma frase, sem somar zeros. */
export function deadlinesSummary(overdue: number, dueToday: number, lateExpeditions: number): string {
  if (overdue === 0 && dueToday === 0) return 'Nenhuma tarefa vencida nem vencendo hoje.';
  const late = overdue === 0 ? 'Nenhuma tarefa vencida'
    : `${many(overdue, 'tarefa vencida', 'tarefas vencidas')}${lateExpeditions > 0 ? `, em ${many(lateExpeditions, 'expedição', 'expedições')}` : ''}`;
  return `${late}. ${dueToday === 0 ? 'Nenhuma vence hoje' : many(dueToday, 'vence hoje', 'vencem hoje')}.`;
}
