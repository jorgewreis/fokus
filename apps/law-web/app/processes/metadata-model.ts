import { LAW_LEGAL_PRIORITY_CODES, type LawLegalPriorityCode } from '@fokus/contracts';

/** Mantém a ordem canônica do catálogo ao marcar/desmarcar prioridades. */
export function toggleLegalPriority(
  selected: readonly LawLegalPriorityCode[],
  code: LawLegalPriorityCode,
  checked: boolean,
): LawLegalPriorityCode[] {
  const next = new Set(selected);
  if (checked) next.add(code);
  else next.delete(code);
  return LAW_LEGAL_PRIORITY_CODES.filter((item) => next.has(item));
}

export type NamedCode = { code: number; name: string | null };

export const codeLabel = (item: NamedCode): string => (
  item.name ? `${item.name} (${item.code})` : `Código ${item.code} (nome ainda não disponível na tabela do CNJ)`
);
