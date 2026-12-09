import { randomInt } from 'node:crypto';

/**
 * Input must already be filtered by unit, active status, distribution eligibility and process access.
 * The caller supplies consistent fixed-point production units and an elapsed interval for every
 * eligible candidate; null means no draw assignment has been recorded since the rollout.
 */
export type ProductionAllocationCandidate = Readonly<{
  subject: string;
  productionUnits: number;
  pendingTasks: number;
  elapsedSinceLastDraw: number | null;
}>;

/**
 * Selects only a subject; no audit trail or random draw explanation is generated here.
 * REI-672: pontuação da tarefa já persiste na API; este seletor e a distribuição operacional
 * por produção ainda não estão ligados às rotas (política inativa — ver rollout).
 */
export function selectByProduction(
  eligibleCandidates: readonly ProductionAllocationCandidate[],
  pendingLimit: number,
  chooseIndex: (upperBound: number) => number = randomInt,
): string | undefined {
  if (!Number.isSafeInteger(pendingLimit) || pendingLimit < 0) throw new RangeError('Invalid pending limit');
  const subjects = new Set<string>();
  for (const candidate of eligibleCandidates) {
    if (typeof candidate.subject !== 'string' || !candidate.subject.trim() || subjects.has(candidate.subject)) {
      throw new RangeError('Invalid candidate subject');
    }
    subjects.add(candidate.subject);
    if (![candidate.productionUnits, candidate.pendingTasks]
      .every((value) => Number.isSafeInteger(value) && value >= 0)
      || (candidate.elapsedSinceLastDraw !== null
        && (!Number.isSafeInteger(candidate.elapsedSinceLastDraw) || candidate.elapsedSinceLastDraw < 0))) {
      throw new RangeError('Invalid candidate metrics');
    }
  }
  if (eligibleCandidates.length === 0) return undefined;
  const underLimit = eligibleCandidates.filter((candidate) => candidate.pendingTasks < pendingLimit);
  const pool = underLimit.length ? underLimit : eligibleCandidates;
  // A single pass avoids changing the caller's array and avoids spreading large inputs into Math.min.
  let best: ProductionAllocationCandidate[] = [];
  for (const candidate of pool) {
    const current = best[0];
    if (!current || candidate.productionUnits < current.productionUnits
      || (candidate.productionUnits === current.productionUnits && candidate.pendingTasks < current.pendingTasks)
      || (candidate.productionUnits === current.productionUnits && candidate.pendingTasks === current.pendingTasks
        && (candidate.elapsedSinceLastDraw ?? Infinity) > (current.elapsedSinceLastDraw ?? Infinity))) {
      best = [candidate];
    } else if (candidate.productionUnits === current.productionUnits && candidate.pendingTasks === current.pendingTasks
      && candidate.elapsedSinceLastDraw === current.elapsedSinceLastDraw) {
      best.push(candidate);
    }
  }
  if (best.length === 1) return best[0].subject;
  const index = chooseIndex(best.length);
  if (!Number.isSafeInteger(index) || index < 0 || index >= best.length) throw new RangeError('Invalid draw index');
  return best[index].subject;
}