import { PageShell } from '@fokus/ui';
import { AuthorizationSummary } from './authorization-summary';

export default function HomePage() {
  return (
    <PageShell>
      <section aria-labelledby="welcome-title" className="welcome-card">
        <p className="eyebrow">Ambiente de desenvolvimento</p>
        <h1 id="welcome-title">Fundação do Fokus Law</h1>
        <p>
          Este é o shell inicial do piloto independente. A interface ainda não consulta dados nem
          executa operações de negócio.
        </p>
        <p className="notice" role="note">
          Use somente dados sintéticos. O sistema legado continua operando em seu ambiente próprio.
        </p>
        <AuthorizationSummary />
      </section>
    </PageShell>
  );
}
