import { LoadingState } from '@fokus/ui';

/** Formulário de cadastro de processo. */
export default function Loading() {
  return <LoadingState variant="lines" count={8} label="Carregando o cadastro de processo…" className="route-skeleton" />;
}
