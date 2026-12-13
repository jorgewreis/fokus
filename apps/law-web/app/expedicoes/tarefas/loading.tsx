import { LoadingState } from '@fokus/ui';

/** Lista de expedições e tarefas. */
export default function Loading() {
  return <LoadingState variant="list" label="Carregando a lista de expedições e tarefas…" className="route-skeleton" />;
}
