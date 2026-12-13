import { LoadingState } from '@fokus/ui';

/** Lista de pessoas. */
export default function Loading() {
  return <LoadingState variant="list" label="Carregando a lista de pessoas…" className="route-skeleton" />;
}
