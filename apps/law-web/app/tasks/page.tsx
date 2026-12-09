import { Suspense } from 'react';
import { TaskWorkspace } from './task-workspace';
import './tasks.css';

export default function TasksPage() {
  return (
    <Suspense fallback={null}>
      <TaskWorkspace />
    </Suspense>
  );
}
