import { LoadingState } from '@fokus/ui';

/** Painel de pessoas: indicadores e cartões. */
export default function Loading() {
  return <LoadingState variant="dashboard" label="Carregando o painel de pessoas…" className="route-skeleton" />;
}
