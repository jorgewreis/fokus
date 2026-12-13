import { Suspense } from 'react';
import { TaskWorkspace } from '../../tasks/task-workspace';
import '../../tasks/tasks.css';
import { LoadingState } from '@fokus/ui';

export default function TasksPage() {
  return (
    <Suspense fallback={<LoadingState variant="list" label="Carregando a lista de expedições e tarefas…" className="route-skeleton" />}>
      <TaskWorkspace />
    </Suspense>
  );
}
