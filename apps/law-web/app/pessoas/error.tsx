'use client';

import { RouteError, type RouteErrorProps } from '../route-error';

/** Erro dentro de Gestão de Contatos: o menu e as outras áreas seguem disponíveis. */
export default function PeopleError(props: RouteErrorProps) {
  return <RouteError {...props} area="Gestão de Contatos" home={{ href: '/pessoas', label: 'Voltar ao painel de contatos' }} />;
}
