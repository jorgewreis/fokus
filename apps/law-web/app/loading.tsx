import { LoadingState } from '@fokus/ui';

/** Enquanto o segmento carrega, mostra o desenho geral de uma página: título e cartões. */
export default function Loading() {
  return <LoadingState variant="page" label="Carregando este espaço…" className="route-skeleton" />;
}
