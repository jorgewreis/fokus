import { PageHeading, PageShell } from '@fokus/ui';
import { AuthorizationSummary } from './authorization-summary';

export default function HomePage() {
  return (
    <PageShell>
      <PageHeading eyebrow="ESPAÇO DE TRABALHO" title="Gestão de Expedições" description="Expedições e tarefas da sua unidade." />
      <section className="panel access-panel fs-card">
        <AuthorizationSummary />
      </section>
    </PageShell>
  );
}
