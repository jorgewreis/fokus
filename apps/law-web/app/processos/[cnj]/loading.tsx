import { LoadingState } from '@fokus/ui';

/** Ficha do processo: título e blocos de informação. */
export default function Loading() {
  return <LoadingState variant="page" label="Carregando a ficha do processo…" className="route-skeleton" />;
}
