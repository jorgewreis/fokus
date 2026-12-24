import type { LawProcessSummaryCount, LawTaskListRow } from '@fokus/contracts';
import { courtDay, formatCivilDay, formatCourtClock } from '../../lib/dates';

/** Limites da situação do prazo, em dias de calendário (decisão de 21/12/2026): até 3, de 4 a 7 e acima disso. */
export type DeadlineTone = 'urgent' | 'ongoing' | 'ontime';
export const DEADLINE_LABEL: Readonly<Record<DeadlineTone, string>> = { urgent: 'Urgente', ongoing: 'Em andamento', ontime: 'No prazo' };
export function deadlineTone(daysUntilDue: number): DeadlineTone {
  return daysUntilDue <= 3 ? 'urgent' : daysUntilDue <= 7 ? 'ongoing' : 'ontime';
}

/**
 * "Hoje, 17:00", "Amanhã" ou "23 dez, 18:00". O dia relativo vem da conta da API. Um prazo digitado só com o dia é
 * guardado ao meio-dia (`courtNoon`) e vale o dia inteiro: sai sem hora, para não anunciar um horário que ninguém marcou.
 */
export function dueText({ dueAt, daysUntilDue }: Pick<LawTaskListRow, 'dueAt' | 'daysUntilDue'>): string {
  if (!dueAt) return 'Sem prazo';
  const day = daysUntilDue === 0 ? 'Hoje' : daysUntilDue === 1 ? 'Amanhã'
    : formatCivilDay(courtDay(dueAt), { day: 'numeric', month: 'short' }).replace(/\./g, '').replace(' de ', ' ');
  const clock = formatCourtClock(dueAt);
  return clock === '12:00' ? day : `${day}, ${clock}`;
}

/** Percentuais inteiros que somam 100: a sobra do arredondamento vai para as maiores frações. */
export function wholePercents(values: readonly number[]): number[] {
  const total = values.reduce((sum, value) => sum + value, 0);
  if (total <= 0) return values.map(() => 0);
  const exact = values.map((value) => (value / total) * 100);
  const floors = exact.map(Math.floor);
  const order = exact.map((_, index) => index).sort((a, b) => (exact[b]! - floors[b]!) - (exact[a]! - floors[a]!) || a - b);
  const left = 100 - floors.reduce((sum, value) => sum + value, 0);
  for (const index of order.slice(0, left)) floors[index]! += 1;
  return floors;
}

/** Cada situação tem a sua cor, que não muda com a ordem; as variáveis estão em home.css. */
const SITUATION_TONE: Readonly<Record<string, string>> = {
  'Em andamento': 'ongoing', 'Em Grau de Recurso': 'appeal', 'Em fase de Inquérito': 'inquiry', Suspenso: 'suspended',
  'Arquivado Provisoriamente': 'shelved', 'Arquivado Definitivamente': 'archived',
};
export type SituationSlice = { label: string; value: number; percent: number; tone: string };
export function situationSlices(situations: readonly LawProcessSummaryCount[]): SituationSlice[] {
  const filled = situations.filter((item) => item.value > 0);
  const percents = wholePercents(filled.map((item) => item.value));
  return filled.map((item, index) => ({ label: item.label ?? 'Sem situação', value: item.value, percent: percents[index]!, tone: SITUATION_TONE[item.label ?? ''] ?? 'none' }));
}

/** Topo do eixo em cinco divisões de número redondo, que cobre o maior valor. */
export function axisTop(max: number): number {
  const rough = Math.max(1, max / 5);
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((factor) => factor * power).find((value) => value >= rough && Number.isInteger(value)) ?? Math.ceil(rough);
  return step * 5;
}

/** Até `count` posições espalhadas por igual, com a primeira e a última. */
export function spread(length: number, count: number): number[] {
  if (length <= 0) return [];
  const steps = Math.min(length, count);
  if (steps === 1) return [0];
  return [...new Set(Array.from({ length: steps }, (_, index) => Math.round((index * (length - 1)) / (steps - 1))))];
}
