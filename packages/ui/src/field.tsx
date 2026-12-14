import { createElement, type ReactNode } from 'react';

type Problems = Readonly<Record<string, string | null | undefined>>;

/**
 * Liga cada campo de um formulário à sua mensagem de erro (Etapa 3b): `described(chave)` vai no controle
 * (`aria-invalid` e `aria-describedby`) e `message(chave)` desenha a mensagem com o id que o controle aponta. O id sai
 * de `prefixo-chave-error`, com pontos e dois-pontos da chave trocados por hífen (`companies.0` → `companies-0`).
 * Era repetido em cada formulário de cadastro com pequenas diferenças.
 */
export function fieldErrors(prefix: string, problems: Problems) {
  const id = (key: string) => `${prefix}-${key.replace(/[^A-Za-z0-9_-]/g, '-')}-error`;
  return {
    id,
    described: (key: string) => (problems[key] ? { 'aria-invalid': true, 'aria-describedby': id(key) } as const : {}),
    message: (key: string, as: 'p' | 'span' = 'span'): ReactNode => (problems[key]
      ? createElement(as, { className: 'panel-error', id: id(key) }, problems[key])
      : null),
  };
}
