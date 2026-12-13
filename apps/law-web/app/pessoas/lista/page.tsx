import { Suspense } from 'react';
import { PeopleWorkspace } from '../people-workspace';
import '../../tasks/tasks.css';
import '../../processes/processes.css';
import '../people.css';
import { LoadingState } from '@fokus/ui';

export default function PeopleListPage() {
  return (
    <Suspense fallback={<LoadingState variant="list" label="Carregando a lista de pessoas…" className="route-skeleton" />}>
      <PeopleWorkspace />
    </Suspense>
  );
}
