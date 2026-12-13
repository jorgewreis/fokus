import { LoadingState } from '@fokus/ui';

/** Painel de expedições: indicadores e cartões. */
export default function Loading() {
  return <LoadingState variant="dashboard" label="Carregando o painel de expedições…" className="route-skeleton" />;
}
