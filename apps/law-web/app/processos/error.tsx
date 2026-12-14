'use client';

import { RouteError, type RouteErrorProps } from '../route-error';

/** Erro dentro de Gestão de Processos: o menu e as outras áreas seguem disponíveis. */
export default function ProcessesError(props: RouteErrorProps) {
  return <RouteError {...props} area="Gestão de Processos" home={{ href: '/processos', label: 'Voltar ao painel de processos' }} />;
}
