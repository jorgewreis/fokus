'use client';

import type { LawDeadlineRule } from '@fokus/contracts';
import { useQueries } from '@tanstack/react-query';
import { courtDay, formatCourtDate } from '../../lib/dates';
import { lawQuery } from '../../lib/law-query';
import { daysLabel } from '../templates/template-versions';
import { useNow } from './use-now';

export type DueTerm = { days: number; rule?: LawDeadlineRule };
export type DueForecast = { date: string; text: string } | { date: null; text: string };

const DEFAULT_RULE: LawDeadlineRule = 'CPP_798';
const keyOf = ({ days, rule }: DueTerm) => `days=${days}&rule=${rule ?? DEFAULT_RULE}`;

/** O que a tela diz de uma previsão. Sem a resposta do servidor, só a quantidade de dias: nunca uma data que a Agenda desmentiria. */
export function forecastText(term: DueTerm, dueAt: string | undefined, failed: boolean): DueForecast {
  if (dueAt) return { date: formatCourtDate(dueAt), text: `Conclusão prevista para ${formatCourtDate(dueAt)}` };
  return { date: null, text: failed ? `Prazo de ${daysLabel(term.days, term.rule ?? DEFAULT_RULE)}, pela agenda da unidade` : 'Calculando a conclusão prevista…' };
}

/**
 * Previsões de conclusão contadas pelo servidor, com feriados, recesso e regra do prazo, como na criação. A conta parte de agora;
 * por isso o dia entra na chave, e um painel aberto na virada do dia pede de novo.
 */
export function useDueForecasts(spaceId: string, terms: readonly DueTerm[]): (term: DueTerm) => DueForecast {
  const today = courtDay(useNow());
  const unique = [...new Map(terms.map((term) => [keyOf(term), term])).values()];
  const results = useQueries({ queries: unique.map((term) => {
    const query = lawQuery<{ dueAt: string }>(`/workspaces/${encodeURIComponent(spaceId)}/deadline-forecast?${keyOf(term)}`);
    return { ...query, queryKey: [...query.queryKey, today] as unknown as typeof query.queryKey };
  }) });
  return (term) => {
    const result = results[unique.findIndex((item) => keyOf(item) === keyOf(term))];
    return forecastText(term, result?.data?.dueAt, Boolean(result?.isError && !result.data));
  };
}
