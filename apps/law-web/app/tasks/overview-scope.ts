/**
 * Escopo dos indicadores do resumo da lista de tarefas (REI-706). O total vem do servidor e cobre todas as páginas da
 * consulta; vencidas e vencendo hoje são somados dos grupos que chegaram na página. Quando a consulta é maior que a
 * página, as porcentagens usam a página como base e o resumo avisa, em vez de misturar as duas contagens.
 */
export type OverviewScope = { base: number; partial: boolean; note: string | null };

export function overviewScope(total: number, shown: number): OverviewScope {
  if (shown >= total) return { base: total, partial: false, note: null };
  const article = shown === 1 ? 'a' : 'as';
  const noun = shown === 1 ? 'tarefa' : 'tarefas';
  return {
    base: shown,
    partial: true,
    note: `Indicadores de situação calculados sobre ${article} ${shown} ${noun} desta página; a consulta tem ${total}.`,
  };
}
