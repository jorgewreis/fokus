/** Escala existente de complexidade e prioridade da tarefa, em décimos (0,2…1,0). */
export const WEIGHT_TENTHS = [2, 4, 6, 8, 10] as const;

export type WeightTenths = (typeof WEIGHT_TENTHS)[number];

export const MAX_WEIGHT_TENTHS = 10;
export const MAX_TASK_POINTS = 5;
export const PROCESS_PRIORITY_TENTHS = 10;

/** Só para a prévia sintética local; a pontuação real persiste na API (REI-672). */
const STORAGE_KEY = 'fokus.law.syntheticTaskPoints';

/** pp = 10 × prioridades processuais do processo desta tarefa. */
export function processPriorityTenths(processPriorityCount: number): number {
  return processPriorityCount * PROCESS_PRIORITY_TENTHS;
}

/**
 * Total possível dos termos ct + pt + pp + p para esta tarefa.
 * ct/pt no máximo da escala existente; pp fixo pelo processo; p no máximo 5.
 */
export function productionScorePossible(processPriorityCount: number): number {
  return MAX_WEIGHT_TENTHS + MAX_WEIGHT_TENTHS + processPriorityTenths(processPriorityCount) + MAX_TASK_POINTS;
}

/** Denominador = total possível / 5, para o resultado máximo da tarefa ser 5. */
export function productionScoreDenominator(processPriorityCount: number): number {
  return productionScorePossible(processPriorityCount) / 5;
}

/**
 * Soma = (ct + pt + pp + p) / (total possível / 5)
 * ct e pt: décimos da escala já usada; pp: 10 por prioridade processual; p: número informado na criação.
 */
export function productionScore(
  complexityTenths: number,
  taskPriorityTenths: number,
  processPriorityCount: number,
  taskPoints: number,
): number {
  const pp = processPriorityTenths(processPriorityCount);
  const numerator = complexityTenths + taskPriorityTenths + pp + taskPoints;
  return numerator / productionScoreDenominator(processPriorityCount);
}

export function formatProductionScore(value: number): string {
  return value.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 2 });
}

export function parseTaskPoints(raw: string): number | null {
  if (!/^\d+$/.test(raw.trim())) return null;
  const value = Number(raw.trim());
  return Number.isInteger(value) && value >= 1 && value <= 5 ? value : null;
}

export function readSyntheticTaskPoints(): number {
  if (typeof sessionStorage === 'undefined') return 1;
  try {
    return parseTaskPoints(sessionStorage.getItem(STORAGE_KEY) ?? '') ?? 1;
  } catch {
    return 1;
  }
}

/** Prévia: usa o valor gravado na criação; se ainda não houver, ilustra com 2. */
export function readPreviewTaskPoints(): number {
  if (typeof sessionStorage === 'undefined') return 2;
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (raw == null) return 2;
    return parseTaskPoints(raw) ?? 2;
  } catch {
    return 2;
  }
}

export function writeSyntheticTaskPoints(value: number): void {
  if (typeof sessionStorage === 'undefined') return;
  if (!Number.isInteger(value) || value < 1 || value > 5) return;
  try {
    sessionStorage.setItem(STORAGE_KEY, String(value));
  } catch {
    /* preview-only bridge; ignore quota or private-mode failures */
  }
}

export function weightLabel(tenths: number): string {
  return (tenths / 10).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}
