import { LoadingState } from '@fokus/ui';

/** Painel de processos: indicadores e cartões. */
export default function Loading() {
  return <LoadingState variant="dashboard" label="Carregando o painel de processos…" className="route-skeleton" />;
}
