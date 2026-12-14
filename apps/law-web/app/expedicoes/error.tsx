'use client';

import { RouteError, type RouteErrorProps } from '../route-error';

/** Erro dentro de Gestão de Expedições: o menu e as outras áreas seguem disponíveis. */
export default function ExpeditionsError(props: RouteErrorProps) {
  return <RouteError {...props} area="Gestão de Expedições" home={{ href: '/expedicoes', label: 'Voltar ao painel de expedições' }} />;
}
