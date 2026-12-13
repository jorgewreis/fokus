import { LoadingState } from '@fokus/ui';

/** Usuários da unidade, em lista. */
export default function Loading() {
  return <LoadingState variant="list" label="Carregando os usuários…" className="route-skeleton" />;
}
