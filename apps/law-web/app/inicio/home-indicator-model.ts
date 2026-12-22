import type { LawProcessSummary } from '@fokus/contracts';
import { addDays, daysBetween, formatInCourt, todayInCourt, type CivilDay, type Instant } from '../../lib/dates';

/** "Prazos em 5 dias": de hoje até o quinto dia seguinte, como a API grava em `dueSoonTasks`. */
export const DUE_SOON_DAYS = 5;

/** "Bom dia, Jorge", pela hora do relógio da unidade; sem nome cadastrado, só o cumprimento. */
export function greeting(now: Instant, displayName: string | null | undefined): string {
  const hour = Number(formatInCourt(now, { hour: '2-digit', hourCycle: 'h23' }).replace(/\D/g, ''));
  const hello = hour >= 5 && hour < 12 ? 'Bom dia' : hour >= 12 && hour < 18 ? 'Boa tarde' : 'Boa noite';
  const first = displayName?.trim().split(/\s+/)[0];
  return first ? `${hello}, ${first}` : hello;
}

/** Todos menos os dois arquivamentos: a mesma conta do registro diário da API. */
export function activeProcesses(summary: Pick<LawProcessSummary, 'total' | 'situations'>): number {
  return summary.situations.reduce((left, item) => (item.label === 'Arquivado Provisoriamente' || item.label === 'Arquivado Definitivamente' ? left - item.value : left), summary.total);
}

export function dueSoonRange(now: Instant): { from: CivilDay; to: CivilDay } {
  const from = todayInCourt(now);
  return { from, to: addDays(from, DUE_SOON_DAYS) };
}

export type SeriesDay = { day: CivilDay; value: number | null };

/** Os dias a partir do primeiro com registro: enquanto o histórico é curto, o minigráfico usa a largura toda. */
export function recorded(series: readonly SeriesDay[]): readonly SeriesDay[] {
  const first = series.findIndex((item) => item.value !== null);
  return first < 0 ? [] : series.slice(first);
}

/** Variação entre o primeiro e o último dia com registro; nula sem dois dias, a partir de zero ou quando arredonda para 0%. */
export function seriesChange(series: readonly SeriesDay[]): { percent: number; days: number } | null {
  const known = series.filter((item): item is { day: CivilDay; value: number } => item.value !== null);
  const [first, last] = [known[0], known.at(-1)];
  if (!first || !last || first === last || first.value === 0) return null;
  const percent = Math.round(((last.value - first.value) / first.value) * 1000) / 10;
  return percent === 0 ? null : { percent, days: daysBetween(first.day, last.day) };
}

export function changeText({ percent, days }: { percent: number; days: number }): { short: string; full: string } {
  const amount = `${Math.abs(percent).toLocaleString('pt-BR')}%`;
  return {
    short: `${percent > 0 ? '+' : '−'}${amount}`,
    full: `${percent > 0 ? 'Subiu' : 'Caiu'} ${amount} em ${days} ${days === 1 ? 'dia' : 'dias'}`,
  };
}
