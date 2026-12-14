'use client';

import { RouteError, type RouteErrorProps } from './route-error';

/** Erro fora das áreas com tela própria (Início, Central e telas avulsas). */
export default function ErrorState(props: RouteErrorProps) {
  return <RouteError {...props} area="Fokus Law" />;
}
