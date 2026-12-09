'use client';

import Button from './action-button';

/** Erro de leitura: dado em formato inesperado (TypeError ao montar a tela) ou falha qualquer; o texto diz qual, sem expor detalhes técnicos. */
export default function ErrorState({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const unexpectedData = error instanceof TypeError;
  return (
    <section className="route-state fs-card" role="alert">
      <p className="eyebrow">NÃO FOI POSSÍVEL ABRIR ESTA ÁREA</p>
      <h2>{unexpectedData ? 'O servidor respondeu em um formato inesperado' : 'Algo saiu do esperado'}</h2>
      <p>
        {unexpectedData
          ? 'Os dados desta área chegaram incompletos ou com campos que a tela não reconhece. Nenhuma informação foi alterada; tente novamente e, se persistir, avise o suporte.'
          : 'Tente carregar a página novamente. O restante da unidade permanece disponível.'}
      </p>
      {error.digest && <p className="task-muted">Código para o suporte: {error.digest}</p>}
      <Button appearance="primary" onClick={reset}>Tentar novamente</Button>
    </section>
  );
}
