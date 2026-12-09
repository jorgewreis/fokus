import { LAW_LEGAL_PRIORITY_CODES, type LawLegalPriorityCode } from '@fokus/contracts';

export { LAW_LEGAL_PRIORITY_CODES };

export const legalPriorityLabels: Record<LawLegalPriorityCode, string> = {
  child_or_adolescent: 'Criança/adolescente',
  person_with_disability: 'Pessoa com deficiência',
  elderly: 'Idoso',
  detained_defendant: 'Réu preso',
  domestic_violence: 'Violência doméstica',
};

/** Alterna um código na seleção, preservando a ordem canônica do contrato. */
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
