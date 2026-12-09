/** A completion carries the configuration used for its historical score, in tenths of a point. */
export type ProductionScoreInput = Readonly<{
  completion: 'human' | 'automatic';
  completedBy: string | null;
  taskPoints: number | null;
  complexityCode: string | null;
  defaultComplexityCode: string;
  complexityWeightsTenths: Readonly<Record<string, number>>;
  taskPriorityWeightTenths: number;
  processPriorityCount: number;
}>;

export type ProductionScoreSnapshot = Readonly<{
  completedBy: string;
  taskPoints: number;
  complexityCode: string | null;
  defaultComplexityCode: string;
  complexityWeightsTenths: Readonly<Record<string, number>>;
  taskPriorityWeightTenths: number;
  processPriorityCount: number;
  needsComplexityReview: boolean;
  scoreTenths: number;
}>;

function natural(value: number, name: string): number {
  if (!Number.isSafeInteger(value) || value < 0) throw new RangeError(`Invalid ${name}`);
  return value;
}

function nonempty(value: string, name: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new RangeError(`Invalid ${name}`);
  return value;
}

/** Pontuação própria 1–5 no cadastro; omitida/null = 1 (REI-672). */
export function normalizeRegisteredTaskPoints(value: number | null | undefined): number {
  if (value === null || value === undefined) return 1;
  if (!Number.isSafeInteger(value) || value < 1 || value > 5) throw new RangeError('Invalid taskPoints');
  return value;
}

/** Builds an isolated score snapshot. It does not persist, authorize, notify, or allocate work. */
export function snapshotProductionScore(input: ProductionScoreInput): ProductionScoreSnapshot | null {
  if (input.completion !== 'human' && input.completion !== 'automatic') throw new RangeError('Invalid completion');
  if (input.completedBy === null) {
    if (input.completion === 'automatic') return null;
    throw new RangeError('Human completion requires an identified person');
  }
  const completedBy = nonempty(input.completedBy, 'completedBy');
  const taskPoints = normalizeRegisteredTaskPoints(input.taskPoints === null ? undefined : input.taskPoints);
  natural(input.taskPriorityWeightTenths, 'taskPriorityWeightTenths');
  natural(input.processPriorityCount, 'processPriorityCount');
  if (!input.complexityWeightsTenths || typeof input.complexityWeightsTenths !== 'object'
    || Array.isArray(input.complexityWeightsTenths)) throw new RangeError('Invalid complexity weights');
  const weights: Record<string, number> = Object.create(null) as Record<string, number>;
  for (const [code, weight] of Object.entries(input.complexityWeightsTenths)) {
    nonempty(code, 'complexity code');
    weights[code] = natural(weight, 'complexity weight');
  }
  const defaultCode = nonempty(input.defaultComplexityCode, 'defaultComplexityCode');
  if (!Object.hasOwn(weights, defaultCode)) throw new RangeError('Unknown default complexity');
  const code = input.complexityCode === null ? defaultCode : nonempty(input.complexityCode, 'complexityCode');
  if (!Object.hasOwn(weights, code)) throw new RangeError('Unknown complexity');
  const scoreTenths = taskPoints * 10 + weights[code] + input.taskPriorityWeightTenths + input.processPriorityCount * 10;
  if (!Number.isSafeInteger(scoreTenths)) throw new RangeError('Production score exceeds safe integer range');
  return Object.freeze({
    completedBy, taskPoints, complexityCode: input.complexityCode, defaultComplexityCode: defaultCode,
    complexityWeightsTenths: Object.freeze(weights), taskPriorityWeightTenths: input.taskPriorityWeightTenths,
    processPriorityCount: input.processPriorityCount, needsComplexityReview: input.complexityCode === null, scoreTenths,
  });
}

/** Recomputes the same completion using only the weights captured at completion. */
export function reviseProductionComplexity(snapshot: ProductionScoreSnapshot, complexityCode: string): ProductionScoreSnapshot {
  const revised = snapshotProductionScore({
    completion: 'human', completedBy: snapshot.completedBy, taskPoints: snapshot.taskPoints,
    complexityCode, defaultComplexityCode: snapshot.defaultComplexityCode,
    complexityWeightsTenths: snapshot.complexityWeightsTenths,
    taskPriorityWeightTenths: snapshot.taskPriorityWeightTenths, processPriorityCount: snapshot.processPriorityCount,
  });
  // The input above always identifies a person; null is therefore impossible.
  if (!revised) throw new RangeError('Cannot revise an uncredited completion');
  return revised;
}

/** Recomputes the same completion with corrected individual points and captured historical values. */
export function reviseProductionTaskPoints(snapshot: ProductionScoreSnapshot, taskPoints: number): ProductionScoreSnapshot {
  const revised = snapshotProductionScore({
    completion: 'human', completedBy: snapshot.completedBy, taskPoints,
    complexityCode: snapshot.complexityCode, defaultComplexityCode: snapshot.defaultComplexityCode,
    complexityWeightsTenths: snapshot.complexityWeightsTenths,
    taskPriorityWeightTenths: snapshot.taskPriorityWeightTenths, processPriorityCount: snapshot.processPriorityCount,
  });
  if (!revised) throw new RangeError('Cannot revise an uncredited completion');
  return revised;
}
