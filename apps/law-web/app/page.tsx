import { ConfidentialityBadge, PageHeading, PageShell, WorkStatusBadge } from '@fokus/ui';
import { AuthorizationSummary } from './authorization-summary';
import Link from 'next/link';
import { NewExpeditionButton } from './new-expedition-button';
import { demoExpeditions } from './demo-data';

export default function HomePage() {
  return (
    <PageShell>
      <PageHeading
        eyebrow="QUARTA-FEIRA, 3 DE DEZEMBRO"
        title="Visão geral"
        description="Acompanhe expedições, prazos e confirmações da sua unidade."
        actions={<NewExpeditionButton />}
      />
      <p className="demo-banner" role="note"><span aria-hidden="true">ⓘ</span> Demonstração com dados fictícios. Nenhuma alteração é salva.</p>
      <section className="metric-grid" aria-label="Resumo da unidade">
        <article className="metric-card fs-card"><span>Expedições abertas</span><strong>12</strong><small>3 atualizadas hoje</small></article>
        <article className="metric-card fs-card metric-card--attention"><span>Aguardando confirmação</span><strong>3</strong><small>Requerem decisão da chefia</small></article>
        <article className="metric-card fs-card"><span>Tarefas no prazo</span><strong>8</strong><small>2 vencem hoje</small></article>
      </section>
      <div className="dashboard-grid">
        <section className="panel fs-card" aria-labelledby="recent-expeditions-title">
          <header className="panel__header">
            <div><p className="eyebrow">ACOMPANHAMENTO</p><h2 id="recent-expeditions-title">Expedições recentes</h2></div>
            <Link className="text-link" href="/expeditions">Ver todas <span aria-hidden="true">→</span></Link>
          </header>
          <div className="table-scroll">
            <table className="law-table">
              <thead><tr><th scope="col">Expedição</th><th scope="col">Status</th><th scope="col">Sigilo</th><th scope="col">Prazo</th></tr></thead>
              <tbody>
                {demoExpeditions.map((expedition) => (
                  <tr key={expedition.code}>
                    <td><Link href="/expeditions" className="table-link"><strong>{expedition.title}</strong><small>{expedition.code} · {expedition.tasks} tarefas</small></Link></td>
                    <td><WorkStatusBadge status={expedition.status} /></td>
                    <td><ConfidentialityBadge level={expedition.confidentiality} /></td>
                    <td className="due-cell">{expedition.due}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
        <aside className="panel access-panel fs-card" aria-labelledby="unit-access-title">
          <div className="panel__header"><div><p className="eyebrow">ACESSO DA SESSÃO</p><h2 id="unit-access-title">Seu contexto</h2></div></div>
          <AuthorizationSummary />
          <div className="access-panel__footer"><span className="environment-indicator" /> <span>Unidade de demonstração<small>Dados sintéticos isolados</small></span></div>
        </aside>
      </div>
    </PageShell>
  );
}
