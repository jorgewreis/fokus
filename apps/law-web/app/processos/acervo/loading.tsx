import { LoadingState } from '@fokus/ui';

/** Acervo de processos, em lista. */
export default function Loading() {
  return <LoadingState variant="list" label="Carregando o acervo de processos…" className="route-skeleton" />;
}
