import { Suspense } from 'react';
import { ProcessesWorkspace } from '../../processes/processes-workspace';
import '../../tasks/tasks.css';
import '../../processes/processes.css';
import { LoadingState } from '@fokus/ui';

export default function ProcessesPage() {
  return (
    <Suspense fallback={<LoadingState variant="list" label="Carregando o acervo de processos…" className="route-skeleton" />}>
      <ProcessesWorkspace />
    </Suspense>
  );
}
