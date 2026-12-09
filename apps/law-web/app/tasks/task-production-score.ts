/** Escala existente de complexidade e prioridade da tarefa, em décimos (0,2…1,0). */
export const WEIGHT_TENTHS = [2, 4, 6, 8, 10] as const;

export type WeightTenths = (typeof WEIGHT_TENTHS)[number];

const STORAGE_KEY = 'fokus.law.syntheticTaskPoints';

/**
 * Soma = (ct + pt + pp + p) / 10
 * ct e pt: décimos da escala já usada; pp: 10 por prioridade processual; p: número informado na criação.
 */
export function productionScore(
  complexityTenths: number,
  taskPriorityTenths: number,
  processPriorityCount: number,
  taskPoints: number,
): number {
  const pp = processPriorityCount * 10;
  return (complexityTenths + taskPriorityTenths + pp + taskPoints) / 10;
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
