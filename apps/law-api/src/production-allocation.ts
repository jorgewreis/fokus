import { createHash, randomBytes, randomInt } from 'node:crypto';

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

/** Sorteio auditável (REI-854): a mesma semente e os mesmos candidatos repetem o vencedor. */
export type ProductionAllocationDraw = Readonly<{
  seed: string;
  pendingLimit: number;
  considered: readonly ProductionAllocationCandidate[];
  tied: readonly ProductionAllocationCandidate[];
  subject: string | undefined;
}>;

function assertCandidates(eligibleCandidates: readonly ProductionAllocationCandidate[], pendingLimit: number): void {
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
}

/** Monta o grupo considerado e o empate final, sem sortear. */
export function productionSelectionPool(
  eligibleCandidates: readonly ProductionAllocationCandidate[],
  pendingLimit: number,
): { considered: ProductionAllocationCandidate[]; tied: ProductionAllocationCandidate[] } {
  assertCandidates(eligibleCandidates, pendingLimit);
  if (eligibleCandidates.length === 0) return { considered: [], tied: [] };
  const underLimit = eligibleCandidates.filter((candidate) => candidate.pendingTasks < pendingLimit);
  const considered = underLimit.length ? [...underLimit] : [...eligibleCandidates];
  let tied: ProductionAllocationCandidate[] = [];
  for (const candidate of considered) {
    const current = tied[0];
    if (!current || candidate.productionUnits < current.productionUnits
      || (candidate.productionUnits === current.productionUnits && candidate.pendingTasks < current.pendingTasks)
      || (candidate.productionUnits === current.productionUnits && candidate.pendingTasks === current.pendingTasks
        && (candidate.elapsedSinceLastDraw ?? Infinity) > (current.elapsedSinceLastDraw ?? Infinity))) {
      tied = [candidate];
    } else if (candidate.productionUnits === current.productionUnits && candidate.pendingTasks === current.pendingTasks
      && candidate.elapsedSinceLastDraw === current.elapsedSinceLastDraw) {
      tied.push(candidate);
    }
  }
  return { considered, tied };
}

/**
 * Selects only a subject; no audit trail or random draw explanation is generated here.
 * Prefer `drawByProduction` when the result must be audited (REI-854).
 */
export function selectByProduction(
  eligibleCandidates: readonly ProductionAllocationCandidate[],
  pendingLimit: number,
  chooseIndex: (upperBound: number) => number = randomInt,
): string | undefined {
  const { tied } = productionSelectionPool(eligibleCandidates, pendingLimit);
  if (tied.length === 0) return undefined;
  if (tied.length === 1) return tied[0]!.subject;
  const index = chooseIndex(tied.length);
  if (!Number.isSafeInteger(index) || index < 0 || index >= tied.length) throw new RangeError('Invalid draw index');
  return tied[index]!.subject;
}

/** Índice estável a partir da semente (mesmo padrão do sorteio por carga). */
export function productionDrawIndex(seed: string, upperBound: number): number {
  if (!Number.isSafeInteger(upperBound) || upperBound <= 0) throw new RangeError('Invalid draw bound');
  if (typeof seed !== 'string' || !seed.trim()) throw new RangeError('Invalid draw seed');
  const digest = createHash('sha256').update(seed).digest('hex');
  return Number(BigInt(`0x${digest}`) % BigInt(upperBound));
}

/**
 * Prévia e alocação por produção (REI-854): escolhe com `selectByProduction` e devolve a semente
 * e os candidatos do empate para a auditoria repetir o sorteio.
 */
export function drawByProduction(
  eligibleCandidates: readonly ProductionAllocationCandidate[],
  pendingLimit: number,
  seed: string = randomBytes(16).toString('hex'),
): ProductionAllocationDraw {
  const { considered, tied } = productionSelectionPool(eligibleCandidates, pendingLimit);
  if (tied.length === 0) {
    return { seed, pendingLimit, considered, tied, subject: undefined };
  }
  if (tied.length === 1) {
    return { seed, pendingLimit, considered, tied, subject: tied[0]!.subject };
  }
  const index = productionDrawIndex(seed, tied.length);
  return { seed, pendingLimit, considered, tied, subject: tied[index]!.subject };
}
