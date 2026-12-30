import type { LawProcessListItem } from '@fokus/contracts';

export type PanelPatch = Partial<Pick<LawProcessListItem, 'situation' | 'className' | 'subjects' | 'confidentialityLevel' | 'competence'>>;

/** Overlay local (situação/metadados) enquanto a lista ainda não refletiu o PUT. */
export function applyPanelPatch(item: LawProcessListItem, patch: PanelPatch | null): LawProcessListItem {
  if (!patch) return item;
  return {
    ...item,
    ...(patch.situation !== undefined ? { situation: patch.situation } : {}),
    ...(patch.className !== undefined ? { className: patch.className } : {}),
    ...(patch.subjects !== undefined ? { subjects: patch.subjects } : {}),
    ...(patch.competence !== undefined ? { competence: patch.competence } : {}),
    ...(patch.confidentialityLevel !== undefined ? { confidentialityLevel: patch.confidentialityLevel } : {}),
  };
}
