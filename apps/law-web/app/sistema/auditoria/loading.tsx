import { LoadingState } from '@fokus/ui';

/** Registros de auditoria, em lista. */
export default function Loading() {
  return <LoadingState variant="list" label="Carregando a auditoria…" className="route-skeleton" />;
}
