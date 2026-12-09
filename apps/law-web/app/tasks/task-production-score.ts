/** Pontuação da tarefa: inteiro de 1 a 5, definido no modelo de tarefa e gravado pela API. */
export function parseTaskPoints(raw: string): number | null {
  if (!/^\d+$/.test(raw.trim())) return null;
  const value = Number(raw.trim());
  return Number.isInteger(value) && value >= 1 && value <= 5 ? value : null;
}
