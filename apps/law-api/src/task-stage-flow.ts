/**
 * Fluxo das etapas de um modelo de tarefa (REI-662). Cada etapa tem natureza e uma lista de destinos permitidos.
 * O destino 0 é Concluída, que é sempre a etapa final e não é gravada na lista de etapas.
 */
export const STAGE_NATURES = ['common', 'signature', 'dispatch'] as const;
export type StageNature = typeof STAGE_NATURES[number];

export const DONE_POSITION = 0;

export interface StageFlowInput {
  nature?: StageNature;
  requiresProof?: boolean;
  /** Posições de destino a partir de 1; 0 é Concluída. Ausente mantém o fluxo linear. */
  transitions?: readonly number[];
}

/** Destinos de uma etapa: os gravados ou, sem eles, voltar uma etapa e avançar uma (a última avança para Concluída). */
export function effectiveTransitions(position: number, count: number, stored: readonly number[] | null | undefined): number[] {
  if (stored) return [...new Set(stored)].sort((a, b) => a - b);
  const targets: number[] = [];
  if (position > 1) targets.push(position - 1);
  targets.push(position < count ? position + 1 : DONE_POSITION);
  return targets.sort((a, b) => a - b);
}

/** Motivo da recusa de um fluxo de etapas, ou null quando está coerente. */
export function stageFlowProblem(stages: readonly StageFlowInput[]): string | null {
  for (const [index, stage] of stages.entries()) {
    const position = index + 1;
    if (stage.nature !== undefined && !STAGE_NATURES.includes(stage.nature)) return 'stage.nature';
    if (stage.requiresProof !== undefined && typeof stage.requiresProof !== 'boolean') return 'stage.requiresProof';
    if (stage.requiresProof && (stage.nature ?? 'common') === 'common') return 'stage.requiresProof';
    if (stage.transitions === undefined) continue;
    const seen = new Set<number>();
    for (const target of stage.transitions) {
      if (!Number.isInteger(target) || target < DONE_POSITION || target > stages.length || target === position || seen.has(target)) return 'stage.transitions';
      seen.add(target);
    }
    if (seen.size === 0) return 'stage.transitions';
  }
  return null;
}

/** Destino de avançar ou voltar: o menor destino acima da etapa atual (ignorando Concluída) ou o maior abaixo dela. */
export function directionTarget(current: number, allowed: readonly number[], direction: 'next' | 'previous'): number | null {
  const candidates = direction === 'next'
    ? allowed.filter((target) => target > current).sort((a, b) => a - b)
    : allowed.filter((target) => target >= 1 && target < current).sort((a, b) => b - a);
  return candidates[0] ?? null;
}
