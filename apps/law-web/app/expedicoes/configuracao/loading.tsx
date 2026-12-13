import { LoadingState } from '@fokus/ui';

/** Telas de configuração: cartões de opções. */
export default function Loading() {
  return <LoadingState variant="cards" label="Carregando a configuração de expedições…" className="route-skeleton" />;
}
