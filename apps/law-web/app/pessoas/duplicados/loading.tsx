import { LoadingState } from '@fokus/ui';

/** Revisão de duplicados. */
export default function Loading() {
  return <LoadingState variant="list" label="Carregando os contatos parecidos…" className="route-skeleton" />;
}
