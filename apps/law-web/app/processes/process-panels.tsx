'use client';

import dynamic from 'next/dynamic';
import { InclusionsBlock } from './inclusions-block';
import { LinkedTasksBlock } from './linked-tasks-block';
import { ProcessHistoryBlock } from './process-history-block';
import { ProcessPeopleBlock } from './process-people-block';
import { ProcessSheet } from './process-sheet';
import { COURT_CONSULTATION_RESTRICTED_NOTE } from './labels';
import { registerProcessPanel, type ProcessPanelProps } from './process-panel-registry';

/**
 * Painéis do núcleo da ficha do processo (REI-843). Outros módulos registram os seus do mesmo jeito, no próprio
 * arquivo, e a ficha os mostra sem mudança.
 */

// Com os próprios estilos, fora do CSS inicial da ficha.
const ProcessLinksBlock = dynamic(() => import('./process-links-block').then((block) => block.ProcessLinksBlock), { ssr: false });

function DataPanel({ item, canCreate, canManageInclusions, onMetadataSaved, onSituationSaved, onOpenPanel }: ProcessPanelProps) {
  return (
    <>
      <ProcessSheet key={`m-${item.cnj}`} item={item} canCreate={canCreate} onMetadataSaved={onMetadataSaved} onSituationSaved={onSituationSaved} onOpenPeople={() => onOpenPanel('pessoas')} />
      <ProcessLinksBlock key={`l-${item.cnj}`} cnj={item.cnj} canCreate={canCreate} />
      {item.confidentialityLevel >= 2 && <InclusionsBlock key={`i-${item.id}`} processId={item.id} canManage={canManageInclusions} />}
    </>
  );
}

// Com os próprios estilos, fora do CSS inicial da página do processo.
const CourtConsultationsBlock = dynamic(() => import('../tasks/court-consultations').then((block) => block.CourtConsultationsBlock), { ssr: false });

/** O que os sistemas do tribunal informam (DataJud e DJEN), fora da aba Dados, que é só o cadastro. */
function CourtPanel({ item }: ProcessPanelProps) {
  return (
    <>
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
registerProcessPanel({ id: 'andamentos', label: 'Andamentos', order: 15, preload: true, Component: CourtPanel });
registerProcessPanel({
  id: 'pessoas', label: 'Pessoas', order: 20, preload: true, emptyNote: 'Nenhuma pessoa cadastrada neste processo',
  Component: ({ item, canCreate, canRegisterPeople, onCount }) => (
    <ProcessPeopleBlock key={`d-${item.cnj}`} cnj={item.cnj} canLink={canCreate} canRegister={canRegisterPeople} onCount={onCount} />
  ),
});
// Com os próprios estilos, só para quem abre a aba.
const ChargesBlock = dynamic(() => import('./charges-block').then((block) => block.ChargesBlock), { ssr: false });
registerProcessPanel({
  id: 'imputacoes', label: 'Imputações', order: 25, permission: 'person.read', prescription: true,
  Component: ({ item, canCreate }) => <ChargesBlock key={`q-${item.cnj}`} item={item} canEdit={canCreate} />,
});
registerProcessPanel({
  id: 'tarefas', label: 'Tarefas', order: 30, preload: true,
  Component: ({ item, onCount }) => <LinkedTasksBlock key={`t-${item.cnj}`} cnj={item.cnj} onCount={onCount} />,
});
registerProcessPanel({
  id: 'historico', label: 'Histórico', order: 200, permission: 'process.read', preload: true,
  Component: ({ item, onCount }) => <ProcessHistoryBlock key={`h-${item.cnj}`} cnj={item.cnj} onCount={onCount} />,
});
