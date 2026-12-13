import { LoadingState } from '@fokus/ui';

/** Telas do sistema: cartões de configuração. */
export default function Loading() {
  return <LoadingState variant="cards" label="Carregando a configuração do sistema…" className="route-skeleton" />;
}
