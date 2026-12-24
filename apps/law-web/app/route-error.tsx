'use client';

import Link from 'next/link';
import { useEffect } from 'react';
import { getLawQueryClient } from '../lib/law-query';
import { Button, StateCard } from '@fokus/ui';

export type RouteErrorProps = { error: Error & { digest?: string }; reset: () => void };

/**
 * Tela de erro de uma área: o menu lateral e as outras áreas continuam de pé, só o conteúdo desta troca.
 * O texto diz se os dados chegaram num formato inesperado (TypeError ao montar a tela) ou se foi outra falha,
 * sem expor detalhes técnicos.
 */
export function RouteError({ error, reset, area, home }: RouteErrorProps & { area: string; home?: { href: string; label: string } }) {
  const unexpectedData = error instanceof TypeError;

  useEffect(() => {
    // O detalhe fica no console de quem investiga; a tela mostra só o código para o suporte.
    console.error(error);
  }, [error]);

  function retry() {
    // As leituras da tela que falhou ficaram sem uso quando ela saiu. Apagá-las faz a nova tentativa ler do servidor,
    // em vez de montar de novo com a mesma resposta que quebrou a tela.
    getLawQueryClient().removeQueries({ type: 'inactive' });
    reset();
  }

  return (
    <StateCard tone="alert" titleId="route-error-title" eyebrow={`NÃO FOI POSSÍVEL ABRIR ESTA ÁREA · ${area.toUpperCase()}`}
      title={unexpectedData ? 'O servidor respondeu em um formato inesperado' : 'Algo saiu do esperado'}>
      <p>
        {unexpectedData
          ? 'Os dados desta área chegaram incompletos ou com campos que a tela não reconhece. Nenhuma informação foi alterada; tente novamente e, se persistir, avise o suporte.'
          : 'Tente carregar a página novamente. O restante da unidade permanece disponível.'}
      </p>
      {error.digest && <p className="task-muted">Código para o suporte: {error.digest}</p>}
      <div className="route-state__actions">
        <Button action="retry" onClick={retry}>Tentar novamente</Button>
        {home && <Link className="fs-btn act-open" href={home.href}>{home.label}</Link>}
      </div>
    </StateCard>
  );
}
