import { Suspense } from 'react';
import { PeopleWorkspace } from '../people-workspace';
import '../../tasks/tasks.css';
import '../../processes/processes.css';
import '../people.css';

export default function PeopleListPage() {
  return (
    <Suspense fallback={null}>
      <PeopleWorkspace />
    </Suspense>
  );
}
