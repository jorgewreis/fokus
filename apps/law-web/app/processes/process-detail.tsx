'use client';

import type { LawProcess, LawProcessListItem } from '@fokus/contracts';
import { useCallback, useId, useMemo, useState, type KeyboardEvent } from 'react';
import { useLawSession } from '../session-context';
import { processPanelsFor, type ProcessPanel } from './process-panel-registry';
// Os painéis do núcleo se registram ao importar; os de outros módulos, nos próprios arquivos.
import './process-panels';
import '../expedicoes/process-expeditions-panel';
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

/**
 * Corpo da ficha do processo, em abas vindas do registro de painéis (REI-843): Dados, Pessoas, Tarefas e o que outro
 * módulo registrar. A ficha não conhece nenhum painel. Os marcados com `preload` carregam ao abrir, para os contadores
 * aparecerem antes do clique; os demais, na primeira vez que a aba é aberta.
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
  const { authorization } = useLawSession();
  const permissions = authorization?.permissions;
  const panels = useMemo(() => processPanelsFor(item, permissions ?? []), [item, permissions]);
  const [chosen, setChosen] = useState<string | null>(null);
  const tab = panels.some((panel) => panel.id === chosen) ? chosen! : panels[0]?.id ?? null;
  const [visited, setVisited] = useState<ReadonlySet<string>>(new Set());
  const [counts, setCounts] = useState<Record<string, number>>({});
  const countFor = useCallback((id: string) => (count: number) => setCounts((current) => (current[id] === count ? current : { ...current, [id]: count })), []);
  const handlers = useMemo(() => Object.fromEntries(panels.map((panel) => [panel.id, countFor(panel.id)])), [panels, countFor]);
  const show = (panel: ProcessPanel) => { setChosen(panel.id); setVisited((current) => new Set(current).add(panel.id)); };

  const move = (event: KeyboardEvent, index: number) => {
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = panels[(index + step + panels.length) % panels.length]!;
    show(next);
    document.getElementById(`${base}-tab-${next.id}`)?.focus();
  };

  return (
    <>
      <div className="pd-tabs" role="tablist" aria-label="Seções do processo">
        {panels.map((panel, index) => (
          <button key={panel.id} id={`${base}-tab-${panel.id}`} type="button" role="tab" aria-selected={tab === panel.id}
            aria-controls={`${base}-panel-${panel.id}`} tabIndex={tab === panel.id ? 0 : -1}
            onClick={() => show(panel)} onKeyDown={(event) => move(event, index)}>
            {panel.label}
            {counts[panel.id] !== undefined && <span className="pd-counter">{counts[panel.id]}</span>}
          </button>
        ))}
      </div>
      <div className="pd-scroll">
        {panels.map((panel) => {
          const mounted = tab === panel.id || panel.preload || visited.has(panel.id);
          return (
            <div key={panel.id} id={`${base}-panel-${panel.id}`} role="tabpanel" aria-labelledby={`${base}-tab-${panel.id}`}
              hidden={tab !== panel.id} className="pd-panel">
              {mounted && <panel.Component item={item} canCreate={canCreate} canRegisterPeople={canRegisterPeople}
                canManageInclusions={canManageInclusions} onMetadataSaved={onMetadataSaved} onSituationSaved={onSituationSaved}
                onCount={handlers[panel.id]!} />}
            </div>
          );
        })}
      </div>
    </>
  );
}
