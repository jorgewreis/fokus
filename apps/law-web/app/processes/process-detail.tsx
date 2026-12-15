'use client';

import type { LawProcess, LawProcessListItem } from '@fokus/contracts';
import { useCallback, useId, useState, type KeyboardEvent } from 'react';
import { CourtConsultationsBlock } from '../tasks/court-consultations';
import { ProcessPeopleBlock } from './process-people-block';
import { InclusionsBlock } from './inclusions-block';
import { LinkedTasksBlock } from './linked-tasks-block';
import { ProcessSheet } from './process-sheet';
import { COURT_CONSULTATION_RESTRICTED_NOTE } from './labels';
import './process-detail.css';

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

type Tab = 'dados' | 'pessoas' | 'tarefas';
const tabs: { id: Tab; label: string }[] = [
  { id: 'dados', label: 'Dados' }, { id: 'pessoas', label: 'Pessoas' }, { id: 'tarefas', label: 'Tarefas' },
];

/**
 * Corpo do card do processo, em abas: Dados (ficha com edição por campo, inclusões de sigilo e consultas externas),
 * Pessoas e Tarefas. As três abas carregam ao abrir, para que os contadores apareçam antes do clique.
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
  const base = useId();
  const [tab, setTab] = useState<Tab>('dados');
  const [counts, setCounts] = useState<{ pessoas: number | null; tarefas: number | null }>({ pessoas: null, tarefas: null });
  const onPeople = useCallback((count: number) => setCounts((current) => ({ ...current, pessoas: count })), []);
  const onTasks = useCallback((count: number) => setCounts((current) => ({ ...current, tarefas: count })), []);

  const move = (event: KeyboardEvent, index: number) => {
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = tabs[(index + step + tabs.length) % tabs.length]!;
    setTab(next.id);
    document.getElementById(`${base}-tab-${next.id}`)?.focus();
  };

  return (
    <>
      <div className="pd-tabs" role="tablist" aria-label="Seções do processo">
        {tabs.map((entry, index) => {
          const count = entry.id === 'dados' ? null : counts[entry.id];
          return (
            <button key={entry.id} id={`${base}-tab-${entry.id}`} type="button" role="tab" aria-selected={tab === entry.id}
              aria-controls={`${base}-panel-${entry.id}`} tabIndex={tab === entry.id ? 0 : -1}
              onClick={() => setTab(entry.id)} onKeyDown={(event) => move(event, index)}>
              {entry.label}
              {count !== null && <span className="pd-counter">{count}</span>}
            </button>
          );
        })}
      </div>
      <div className="pd-scroll">
        <div id={`${base}-panel-dados`} role="tabpanel" aria-labelledby={`${base}-tab-dados`} hidden={tab !== 'dados'} className="pd-panel">
          <ProcessSheet key={`m-${item.cnj}`} item={item} canCreate={canCreate}
            onMetadataSaved={onMetadataSaved} onSituationSaved={onSituationSaved} />
          {item.confidentialityLevel >= 2 && (
            <InclusionsBlock key={`i-${item.id}`} processId={item.id} canManage={canManageInclusions} />
          )}
          {item.confidentialityLevel >= 1 && <p className="panel-note" role="status">{COURT_CONSULTATION_RESTRICTED_NOTE}</p>}
          <CourtConsultationsBlock key={item.cnj} cnj={item.cnj} confidentialityLevel={item.confidentialityLevel} />
        </div>
        <div id={`${base}-panel-pessoas`} role="tabpanel" aria-labelledby={`${base}-tab-pessoas`} hidden={tab !== 'pessoas'} className="pd-panel">
          <ProcessPeopleBlock key={`d-${item.cnj}`} cnj={item.cnj} canLink={canCreate} canRegister={canRegisterPeople} onCount={onPeople} />
        </div>
        <div id={`${base}-panel-tarefas`} role="tabpanel" aria-labelledby={`${base}-tab-tarefas`} hidden={tab !== 'tarefas'} className="pd-panel">
          <LinkedTasksBlock key={`t-${item.cnj}`} cnj={item.cnj} onCount={onTasks} />
        </div>
      </div>
    </>
  );
}
