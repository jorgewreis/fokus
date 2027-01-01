import type { LawProcessSummary, LawProcessSummaryCount } from '@fokus/contracts';
import { plural } from '../tasks/format';

const NO_SITUATION = 'Sem situação';
const NO_CLASS = 'Classe não informada';
/** Situações por tamanho: um matiz, do mais escuro (maior) ao mais claro. */
const SITUATION_SHADES = ['var(--law-chart-seq-purple-4)', 'var(--law-chart-seq-purple-3)', 'var(--law-chart-seq-purple-2)', 'var(--law-chart-seq-purple-1)'];
/** Classes: identidade, não situação. Antes usava vermelho, amarelo e verde, que são as cores de prazo; agora os três
 *  primeiros tons categóricos, que se distinguem par a par também para daltonismo. */
const CLASS_COLORS = ['var(--law-chart-cat-1)', 'var(--law-chart-cat-2)', 'var(--law-chart-cat-3)'];

export type Slice = { label: string; value: number; color: string };

/** Mantém as `top` maiores contagens do servidor e junta o restante do total em "Outras". */
function topWithRest(counts: readonly LawProcessSummaryCount[], total: number, top: number, empty: string): { label: string; value: number }[] {
  const shown = counts.slice(0, top).map((count) => ({ label: count.label ?? empty, value: count.value }));
  const rest = total - shown.reduce((sum, item) => sum + item.value, 0);
  return rest > 0 ? [...shown, { label: 'Outras', value: rest }] : shown;
}

/** Fatias e indicadores do painel a partir do resumo calculado no servidor (REI-700). */
export function overviewOf(summary: LawProcessSummary) {
  const situations = topWithRest(summary.situations, summary.total, 5, NO_SITUATION).map((slice, index): Slice => ({
    ...slice, color: slice.label === NO_SITUATION || slice.label === 'Outras' ? 'var(--law-chart-neutral)' : SITUATION_SHADES[Math.min(index, SITUATION_SHADES.length - 1)]!,
  }));
  const classes = topWithRest(summary.classes, summary.total, 3, NO_CLASS).map((slice, index): Slice => ({ ...slice, color: slice.label === NO_CLASS || slice.label === 'Outras' ? 'var(--law-chart-neutral)' : CLASS_COLORS[index] ?? 'var(--law-chart-neutral)' }));
  return { total: summary.total, withNews: summary.withNews, noSituation: summary.noSituation, restricted: summary.restricted, recent: summary.recent, overLimit: summary.idle?.over ?? 0, custody: (summary.custodySignals?.arrest ?? 0) + (summary.custodySignals?.release ?? 0), expiring: (summary.prescription?.expired ?? 0) + (summary.prescription?.high ?? 0), situations, classes };
}

/** Frase de leitura calculada do resumo: o que merece atenção primeiro. */
export function insightOf(overview: ReturnType<typeof overviewOf>): string {
  const parts: string[] = [];
  if (overview.custody > 0) parts.push(`${plural(overview.custody, 'processo tem', 'processos têm')} prisão ou soltura sem registro na ficha`);
  if (overview.expiring > 0) parts.push(`${plural(overview.expiring, 'processo tem', 'processos têm')} risco alto de prescrição ou prazo vencido`);
  if (overview.overLimit > 0) parts.push(`${plural(overview.overLimit, 'processo passou', 'processos passaram')} do limite de dias sem ato do juiz`);
  if (overview.withNews > 0) parts.push(`${plural(overview.withNews, 'processo tem', 'processos têm')} movimentação nova desde a última visita`);
  if (overview.noSituation > 0) parts.push(`${plural(overview.noSituation, 'processo está', 'processos estão')} sem situação`);
  if (overview.restricted > 0) parts.push(`${plural(overview.restricted, 'é restrito', 'são restritos')} e ${overview.restricted === 1 ? 'não recebe' : 'não recebem'} consulta externa`);
  if (parts.length === 0) return 'Nenhum processo pede atenção agora: todos têm situação e nenhum traz novidade não vista.';
  return `${parts.join('; ')}. Comece pelos ${overview.custody > 0 ? 'de prisão ou soltura a conferir' : overview.expiring > 0 ? 'de prazo mais próximo' : overview.overLimit > 0 ? 'parados há mais tempo' : 'que têm novidade'}.`;
}
