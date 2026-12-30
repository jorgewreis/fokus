import { LAW_AUTOMATIC_LEGAL_PRIORITY_CODES, LAW_LEGAL_PRIORITY_CODES, lawProcessOffers, type LawCompetenceCode, type LawLegalPriorityCode } from '@fokus/contracts';

export { LAW_LEGAL_PRIORITY_CODES };

export const legalPriorityLabels: Record<LawLegalPriorityCode, string> = {
  child_or_adolescent: 'Criança/adolescente',
  person_with_disability: 'Pessoa com deficiência',
  elderly: 'Idoso',
  detained_defendant: 'Réu preso',
  domestic_violence: 'Violência doméstica',
  detained_elsewhere: 'Preso em outro processo',
};

/** As que a pessoa pode marcar à mão. "Preso em outro processo" só o sistema marca, pela situação do réu. */
export const manualLegalPriorities = LAW_LEGAL_PRIORITY_CODES.filter((code) => !LAW_AUTOMATIC_LEGAL_PRIORITY_CODES.includes(code));

/** As que cabem à competência do processo ou, sem ela, às da unidade. Sem resposta sobre a unidade, todas. */
export const offeredLegalPriorities = (competence: LawCompetenceCode | null | undefined, active: readonly LawCompetenceCode[] | undefined): LawLegalPriorityCode[] =>
  manualLegalPriorities.filter((code) => !active || lawProcessOffers('legalPriorities', code, competence, active));

/** Por que a prioridade está bloqueada. */
export const lockedPriorityReasons: Partial<Record<LawLegalPriorityCode, string>> = {
  child_or_adolescent: 'Obrigatória: há vítima menor de 18 anos no processo',
  detained_defendant: 'Automática: há réu preso por este processo',
  detained_elsewhere: 'Automática: há réu solto neste processo e preso por outro',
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
