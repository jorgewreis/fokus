import { Suspense } from 'react';
import { LoadingState } from '@fokus/ui';
import { ControlListsWorkspace } from './control-lists-workspace';

export default function ControlListsPage() {
  return (
    <Suspense fallback={<LoadingState variant="list" label="Carregando as listas de controle…" className="route-skeleton" />}>
      <ControlListsWorkspace />
    </Suspense>
  );
}
