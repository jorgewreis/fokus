'use client';

import dynamic from 'next/dynamic';
import { CourtConsultationsBlock } from '../tasks/court-consultations';
import { InclusionsBlock } from './inclusions-block';
import { LinkedTasksBlock } from './linked-tasks-block';
import { ProcessDeadlinesBlock } from './process-deadlines-block';
import { ProcessHistoryBlock } from './process-history-block';
import { ProcessPeopleBlock } from './process-people-block';
import { ProcessSheet } from './process-sheet';
import { COURT_CONSULTATION_RESTRICTED_NOTE } from './labels';
import { registerProcessPanel, type ProcessPanelProps } from './process-panel-registry';

/**
 * Painéis do núcleo da ficha do processo (REI-843). Outros módulos registram os seus do mesmo jeito, no próprio
 * arquivo, e a ficha os mostra sem mudança.
 */

function DataPanel({ item, canCreate, canManageInclusions, onMetadataSaved, onSituationSaved }: ProcessPanelProps) {
  return (
    <>
      <ProcessSheet key={`m-${item.cnj}`} item={item} canCreate={canCreate} onMetadataSaved={onMetadataSaved} onSituationSaved={onSituationSaved} />
      {item.confidentialityLevel >= 2 && <InclusionsBlock key={`i-${item.id}`} processId={item.id} canManage={canManageInclusions} />}
      {item.confidentialityLevel >= 1 && <p className="panel-note" role="status">{COURT_CONSULTATION_RESTRICTED_NOTE}</p>}
      <CourtConsultationsBlock
        key={item.cnj}
        cnj={item.cnj}
        confidentialityLevel={item.confidentialityLevel}
        situationText={item.situation?.text ?? null}
      />
    </>
  );
}

registerProcessPanel({ id: 'dados', label: 'Dados', order: 10, preload: true, Component: DataPanel });
registerProcessPanel({
  id: 'pessoas', label: 'Pessoas', order: 20, preload: true,
  Component: ({ item, canCreate, canRegisterPeople, onCount }) => (
    <ProcessPeopleBlock key={`d-${item.cnj}`} cnj={item.cnj} canLink={canCreate} canRegister={canRegisterPeople} onCount={onCount} />
  ),
});
// Com os próprios estilos, só para quem abre a aba.
const ChargesBlock = dynamic(() => import('./charges-block').then((block) => block.ChargesBlock), { ssr: false });
registerProcessPanel({
  id: 'imputacoes', label: 'Imputações', order: 25, permission: 'person.read', prescription: true,
  Component: ({ item, canCreate }) => <ChargesBlock key={`q-${item.cnj}`} cnj={item.cnj} canEdit={canCreate} />,
});
registerProcessPanel({
  id: 'tarefas', label: 'Tarefas', order: 30, preload: true,
  Component: ({ item, onCount }) => <LinkedTasksBlock key={`t-${item.cnj}`} cnj={item.cnj} onCount={onCount} />,
});
registerProcessPanel({
  id: 'historico', label: 'Histórico', order: 40, permission: 'process.read', preload: true,
  Component: ({ item, onCount }) => <ProcessHistoryBlock key={`h-${item.cnj}`} cnj={item.cnj} onCount={onCount} />,
});
registerProcessPanel({
  id: 'prazos', label: 'Prazos', order: 50, permission: 'work.read', preload: true,
  Component: ({ item, onCount }) => <ProcessDeadlinesBlock key={`z-${item.cnj}`} cnj={item.cnj} onCount={onCount} />,
});
