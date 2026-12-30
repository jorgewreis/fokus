'use client';

import { PanelHeading } from '../gsap/panel-heading';
import { LAW_PROCESS_PERSON_ROLES, LAW_PROCESS_PERSON_ROLE_LABELS, type LawPeopleSummary } from '@fokus/contracts';
import { EmptyState, KpiTile, LoadingState, PageShell, StateCard } from '@fokus/ui';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { lawQuery } from '../../lib/law-query';
import { useLawSession } from '../session-context';
import { formatCourtClock } from '../../lib/dates';

/** Painel de Gestão de Contatos (REI-699, REI-701): contatos e partes processuais cadastrados na unidade. */
export function PeopleDashboard() {
  const { authorization } = useLawSession();
  const allowed = Boolean(authorization?.moduleEnabled && authorization.permissions.includes('person.read'));
  const canManage = Boolean(allowed && authorization?.permissions.includes('person.manage'));
  return (
    <PageShell className="tasks processes people">
      <header className="tasks-heading">
        <h1>Gestão de Contatos · Painel</h1>
        <p>Contatos processuais, pessoas físicas e jurídicas, cadastrados na unidade.</p>
      </header>
      {allowed ? <Board canManage={canManage} /> : (
        <StateCard title="Sem permissão para ver as pessoas">
          <p>Seu perfil não permite consultar o contatos. Fale com a chefia.</p>
        </StateCard>
      )}
    </PageShell>
  );
}

function Board({ canManage }: { canManage: boolean }) {
  // Contagens de todo o cadastro da unidade, calculadas no servidor (REI-701).
  const query = useQuery(lawQuery<LawPeopleSummary>('/people/summary'));

  if (query.isPending) return <LoadingState variant="dashboard" label="Carregando o painel…" />;
  if (query.isError) return <StateCard tone="alert" title="Não foi possível carregar as pessoas"><p>Nenhuma informação foi alterada. Tente novamente em instantes.</p></StateCard>;
  const summary = query.data;
  if (summary.total === 0) {
    return (
      <EmptyState illustration="people" title="Nenhuma pessoa cadastrada"
        action={canManage ? <Link href="/pessoas/lista?nova=pessoa" className="fs-btn act-create">Cadastrar pessoa</Link> : undefined}>
        <p>As pessoas cadastradas na unidade aparecem aqui. Depois, cada uma pode ser vinculada aos processos com o seu papel.</p>
      </EmptyState>
    );
  }
  const cards = [
    { title: 'Pessoas cadastradas', value: summary.total, unit: 'na unidade' },
    { title: 'Pessoas físicas', value: summary.natural, unit: 'contatos e partes' },
    { title: 'Pessoas jurídicas', value: summary.legal, unit: 'empresas e órgãos' },
    { title: 'Novas no mês', value: summary.recent, unit: 'últimos 30 dias' },
  ];
  return (
    <>
      <div className="processes-overview">
        <div className="processes-kpis module-dashboard__kpis">
          {cards.map((card, index) => (
            <KpiTile key={card.title} title={card.title} value={card.value} unit={card.unit} index={index} />
          ))}
        </div>
        {summary.byRole && (
          <section aria-label="Pessoas por papel nos processos">
            <PanelHeading text="Pessoas por papel nos processos" />
            <p className="panel-note">Os totais incluem os processos que seu perfil pode consultar. Cada pessoa tem um só papel por processo. Réu soma também indiciado, flagranteado, requerido e os demais nomes que a classe dá a essa posição.</p>
            <ul className="people-roles">
              {LAW_PROCESS_PERSON_ROLES.filter((role) => role !== 'claimant' || summary.byRole?.claimant).map((role) => (
                <li key={role}><span>{LAW_PROCESS_PERSON_ROLE_LABELS[role]}</span><strong>{summary.byRole?.[role] ?? 0}</strong></li>
              ))}
            </ul>
          </section>
        )}
      </div>
      <p className="module-dashboard__note">
        Atualizado às {formatCourtClock(summary.generatedAt)}.
      </p>
    </>
  );
}
