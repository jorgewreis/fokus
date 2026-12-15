import { scaleQuantize } from '@visx/scale';
import type { CentralDeadlineDay } from '../central/use-central-deadlines';
import { weekdayOf } from '../../lib/dates';

/** Modelo do mapa de prazos: posição de cada dia, texto acessível e faixas da legenda. Sem React, para testar direto. */
/** Ordem das linhas: segunda a domingo. `weekdayOf` devolve 0 no domingo. */
export const WEEKDAYS = ['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom'] as const;
const weekdayIndex = (day: string) => (weekdayOf(day) + 6) % 7;
/** Rampa sequencial de um matiz só (chart-tokens.css): mais prazos, mais escuro. Zero fica no trilho. */
export const STEPS = ['var(--law-chart-seq-purple-1)', 'var(--law-chart-seq-purple-2)', 'var(--law-chart-seq-purple-3)', 'var(--law-chart-seq-purple-4)'] as const;
export type HeatCell = CentralDeadlineDay & { week: number; weekday: number; past: boolean };

/** Distribui os dias em colunas de semana (segunda a domingo). O último dia da lista é hoje. */
export function heatCells(days: CentralDeadlineDay[]): HeatCell[] {
  if (days.length === 0) return [];
  const lead = weekdayIndex(days[0]!.day);
  return days.map((entry, index) => ({
    ...entry, weekday: weekdayIndex(entry.day), week: Math.floor((index + lead) / 7), past: index < days.length - 1,
  }));
}

export const dayMonth = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}`;
export const plural = (value: number, one: string, many: string) => `${value.toLocaleString('pt-BR')} ${value === 1 ? one : many}`;

export function cellLabel(cell: HeatCell): string {
  const head = `${WEEKDAYS[cell.weekday]}, ${dayMonth(cell.day)}: ${plural(cell.due, 'prazo', 'prazos')}`;
  if (cell.open === 0) return head;
  return `${head}, ${plural(cell.open, cell.past ? 'ainda aberta (prazo passou)' : 'aberta', cell.past ? 'ainda abertas (prazo passou)' : 'abertas')}`;
}

/**
 * Escala de tom das células com prazo: quatro faixas iguais de 1 ao maior valor. Zero fica fora (trilho). O mapa e a
 * legenda usam esta mesma escala, para a legenda nunca prometer uma faixa que o mapa não pinta.
 */
export function heatTone(max: number) {
  return scaleQuantize<string>({ domain: [1, Math.max(2, max)], range: [...STEPS] });
}

/** Faixas da legenda, lidas da escala: cada tom com o intervalo de contagens que ele cobre de fato. */
export function heatSteps(max: number): { color: string; label: string }[] {
  if (max <= 0) return [];
  const tone = heatTone(max);
  const steps: { color: string; from: number; to: number }[] = [];
  for (let value = 1; value <= max; value += 1) {
    const color = tone(value);
    const last = steps[steps.length - 1];
    if (last && last.color === color) last.to = value;
    else steps.push({ color, from: value, to: value });
  }
  return steps.map(({ color, from, to }) => ({ color, label: from === to ? `${from}` : `${from}–${to}` }));
}
