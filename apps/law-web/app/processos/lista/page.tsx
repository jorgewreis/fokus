import { Suspense } from 'react';
import { ProcessesWorkspace } from '../../processes/processes-workspace';
import '../../tasks/tasks.css';
import '../../processes/processes.css';

export default function ProcessesPage() {
  return (
    <Suspense fallback={null}>
      <ProcessesWorkspace />
    </Suspense>
  );
}
