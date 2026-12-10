import { Suspense } from 'react';
import { TaskWorkspace } from '../../tasks/task-workspace';
import '../../tasks/tasks.css';

export default function TasksPage() {
  return (
    <Suspense fallback={null}>
      <TaskWorkspace />
    </Suspense>
  );
}
