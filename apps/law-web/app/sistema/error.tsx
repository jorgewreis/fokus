'use client';

import { RouteError, type RouteErrorProps } from '../route-error';

/** Erro dentro de Gestão do Sistema: o menu e as outras áreas seguem disponíveis. */
export default function SystemError(props: RouteErrorProps) {
  return <RouteError {...props} area="Gestão do Sistema" home={{ href: '/', label: 'Voltar ao início' }} />;
}
