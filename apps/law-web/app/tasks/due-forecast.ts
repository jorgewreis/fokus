'use client';

import { isValidCnjNumber, type LawDeadlineRule, type LawDoubledTerm, type LawTaskDeadlineRule } from '@fokus/contracts';
import { useQueries } from '@tanstack/react-query';
import { courtDay, formatCourtDate } from '../../lib/dates';
import { lawQuery } from '../../lib/law-query';
import { daysLabel } from '../templates/template-versions';
import { useNow } from './use-now';

/** O processo decide a contagem conforme a competência e se o prazo corre no recesso. */
export type DueTerm = { days: number; rule?: LawTaskDeadlineRule; cnj?: string;
  /** De quem é o prazo: o servidor diz se ele dobra neste processo. */
  defense?: boolean; publicTerm?: boolean };
/** `rule` é a regra que o servidor aplicou. */
export type DueForecast = { date: string | null; text: string; rule?: LawDeadlineRule; doubled?: LawDoubledTerm };

export const DOUBLED_TERM: Readonly<Record<LawDoubledTerm, string>> = {
  public_defender: 'em dobro, pela Defensoria Pública', public_entity: 'em dobro, por ser do ente público ou do Ministério Público',
};

const DEFAULT_RULE = 'CPP_798';
const keyOf = ({ days, rule, cnj, defense, publicTerm }: DueTerm) => `days=${days}&rule=${rule ?? DEFAULT_RULE}${defense ? '&defense=true' : ''}${publicTerm ? '&public=true' : ''}${cnj && isValidCnjNumber(cnj.trim()) ? `&cnj=${encodeURIComponent(cnj.trim())}` : ''}`;

/** O que a tela diz de uma previsão. Sem a resposta do servidor, só a quantidade de dias: nunca uma data que a Agenda desmentiria. */
export function forecastText(term: DueTerm, dueAt: string | undefined, failed: boolean, doubled?: LawDoubledTerm): DueForecast {
  if (dueAt) return { date: formatCourtDate(dueAt), text: `Conclusão prevista para ${formatCourtDate(dueAt)}${doubled ? ` (${DOUBLED_TERM[doubled]}: ${term.days * 2} dias)` : ''}`, ...(doubled ? { doubled } : {}) };
  return { date: null, text: failed ? `Prazo de ${daysLabel(term.days, term.rule ?? DEFAULT_RULE)}${term.rule === 'COMPETENCE' ? ' e' : ','} pela agenda da unidade` : 'Calculando a conclusão prevista…' };
}

/**
 * Previsões de conclusão contadas pelo servidor, com feriados, recesso e regra do prazo, como na criação. A conta parte de agora;
 * por isso o dia entra na chave, e um painel aberto na virada do dia pede de novo.
 */
export function useDueForecasts(spaceId: string, terms: readonly DueTerm[]): (term: DueTerm) => DueForecast {
  const today = courtDay(useNow());
  const unique = [...new Map(terms.map((term) => [keyOf(term), term])).values()];
  const results = useQueries({ queries: unique.map((term) => {
    const query = lawQuery<{ dueAt: string; rule?: LawDeadlineRule; doubled?: LawDoubledTerm }>(`/workspaces/${encodeURIComponent(spaceId)}/deadline-forecast?${keyOf(term)}`);
    return { ...query, queryKey: [...query.queryKey, today] as unknown as typeof query.queryKey };
  }) });
  return (term) => {
    const result = results[unique.findIndex((item) => keyOf(item) === keyOf(term))];
    const text = forecastText(term, result?.data?.dueAt, Boolean(result?.isError && !result.data), result?.data?.doubled);
    return result?.data?.rule ? { ...text, rule: result.data.rule } : text;
  };
}
