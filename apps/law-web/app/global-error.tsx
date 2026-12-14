'use client';

import './styles.css';

/**
 * Último recurso: falha no próprio layout (menu, sessão ou provedores). Substitui a página inteira, por isso
 * declara html e body e não usa componentes que dependem do layout.
 */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="pt-BR">
      <body>
        <main className="route-state fs-card" role="alert">
          <p className="eyebrow">NÃO FOI POSSÍVEL ABRIR O FOKUS LAW</p>
          <h2>Algo saiu do esperado ao montar a aplicação</h2>
          <p>Nenhuma informação foi alterada. Tente carregar de novo; se persistir, avise o suporte.</p>
          {error.digest && <p className="task-muted">Código para o suporte: {error.digest}</p>}
          <button type="button" className="fs-btn fs-btn-primary" onClick={reset}>Tentar novamente</button>
        </main>
      </body>
    </html>
  );
}
