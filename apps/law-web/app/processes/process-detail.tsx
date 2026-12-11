'use client';

import type { LawProcess, LawProcessListItem } from '@fokus/contracts';
import { CourtConsultationsBlock } from '../tasks/court-consultations';
import { ProcessPeopleBlock } from './process-people-block';
import { InclusionsBlock } from './inclusions-block';
import { LegalPrioritiesBlock } from './legal-priorities-block';
import { LinkedTasksBlock } from './linked-tasks-block';
import { MetadataBlock } from './metadata-block';
import { SituationBlock } from './situation-block';
import { COURT_CONSULTATION_RESTRICTED_NOTE } from './labels';

export type PanelPatch = Partial<Pick<LawProcessListItem, 'situation' | 'className' | 'subjects' | 'confidentialityLevel'>>;

/** Overlay local (situação/metadados) enquanto a lista ainda não refletiu o PUT. */
export function applyPanelPatch(item: LawProcessListItem, patch: PanelPatch | null): LawProcessListItem {
  if (!patch) return item;
  return {
    ...item,
    ...(patch.situation !== undefined ? { situation: patch.situation } : {}),
    ...(patch.className !== undefined ? { className: patch.className } : {}),
    ...(patch.subjects !== undefined ? { subjects: patch.subjects } : {}),
    ...(patch.confidentialityLevel !== undefined ? { confidentialityLevel: patch.confidentialityLevel } : {}),
  };
}

/**
 * Blocos de trabalho do processo (REI-736): o mesmo conteúdo aparece no painel lateral do Acervo e na página própria
 * do processo, para que as duas visões nunca divirjam.
 */
export function ProcessDetailBody({
  item, canCreate, canRegisterPeople = false, canManageInclusions, onMetadataSaved, onSituationSaved,
}: {
  item: LawProcessListItem;
  canCreate: boolean;
  canRegisterPeople?: boolean;
  canManageInclusions: boolean;
  onMetadataSaved: (process: LawProcess) => void;
  onSituationSaved: (situation: LawProcessListItem['situation']) => void;
}) {
  return (
    <>
      {item.confidentialityLevel >= 1 && <p className="panel-note" role="status">{COURT_CONSULTATION_RESTRICTED_NOTE}</p>}
      <MetadataBlock key={`m-${item.cnj}`} item={item} canCreate={canCreate} onSaved={onMetadataSaved} />
      <SituationBlock
        key={`s-${item.cnj}-${item.situation?.origin ?? 'none'}-${item.situation?.text ?? ''}`}
        item={item}
        canCreate={canCreate}
        onSaved={onSituationSaved}
      />
      <LegalPrioritiesBlock key={`p-${item.cnj}`} cnj={item.cnj} />
      {item.confidentialityLevel >= 2 && (
        <InclusionsBlock key={`i-${item.id}`} processId={item.id} canManage={canManageInclusions} />
      )}
      <CourtConsultationsBlock key={item.cnj} cnj={item.cnj} confidentialityLevel={item.confidentialityLevel} />
      <LinkedTasksBlock key={`t-${item.cnj}`} cnj={item.cnj} />
      <ProcessPeopleBlock key={`d-${item.cnj}`} cnj={item.cnj} canLink={canCreate} canRegister={canRegisterPeople} />
    </>
  );
}
