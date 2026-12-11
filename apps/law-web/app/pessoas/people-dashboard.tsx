'use client';

import { LAW_PROCESS_PERSON_ROLES, LAW_PROCESS_PERSON_ROLE_LABELS, type LawPeopleSummary } from '@fokus/contracts';
import { EmptyState, PageShell } from '@fokus/ui';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { lawGet } from '../../lib/law-api';
import { Count, stagger } from '../analytics/charts';
import { useLawSession } from '../session-context';

type View = { status: 'loading' } | { status: 'failed' } | { status: 'ready'; summary: LawPeopleSummary };

/** Painel de Gestão de Pessoas (REI-699, REI-701): contatos e partes processuais cadastrados na unidade. */
export function PeopleDashboard() {
  const { authorization } = useLawSession();
  const allowed = Boolean(authorization?.moduleEnabled && authorization.permissions.includes('person.read'));
  const canManage = Boolean(allowed && authorization?.permissions.includes('person.manage'));
  return (
    <PageShell className="tasks processes people">
      <header className="tasks-heading">
        <h1>Gestão de Pessoas · Painel</h1>
        <p>Contatos e partes processuais, pessoas físicas e jurídicas, cadastrados na unidade.</p>
      </header>
      {allowed ? <Board canManage={canManage} /> : (
        <section className="route-state fs-card" role="status">
          <h2>Sem permissão para ver as pessoas</h2>
          <p>Seu perfil não permite consultar o cadastro de pessoas. Fale com a chefia.</p>
        </section>
      )}
    </PageShell>
  );
}

function Board({ canManage }: { canManage: boolean }) {
  const [view, setView] = useState<View>({ status: 'loading' });
  useEffect(() => {
    let live = true;
    // Contagens de todo o cadastro da unidade, calculadas no servidor (REI-701).
    lawGet<LawPeopleSummary>('/people/summary')
      .then((summary) => { if (live) setView({ status: 'ready', summary }); })
      .catch(() => { if (live) setView({ status: 'failed' }); });
    return () => { live = false; };
  }, []);

  if (view.status === 'loading') return <section className="route-state fs-card" role="status">Carregando o painel…</section>;
  if (view.status === 'failed') return <section className="route-state fs-card" role="alert"><h2>Não foi possível carregar as pessoas</h2><p>Nenhuma informação foi alterada. Tente novamente em instantes.</p></section>;
  const { summary } = view;
  if (summary.total === 0) {
    return (
      <EmptyState title="Nenhuma pessoa cadastrada"
        action={canManage ? <Link href="/pessoas/lista?nova=pessoa" className="fs-btn fs-btn-primary">Cadastrar pessoa</Link> : undefined}>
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
            <article key={card.title} className="processes-kpi" style={stagger(index)}>
              <h2>{card.title}</h2>
              <p className="processes-kpi__num"><Count value={card.value} /><span className="processes-kpi__unit">{card.unit}</span></p>
            </article>
          ))}
        </div>
        {summary.byRole && (
          <section aria-label="Pessoas por papel nos processos">
            <h2>Pessoas por papel nos processos</h2>
            <p className="panel-note">O papel de cada pessoa é definido no vínculo com o processo. Cada pessoa tem um só papel por processo.</p>
            <ul className="people-roles">
              {LAW_PROCESS_PERSON_ROLES.map((role) => (
                <li key={role}><span>{LAW_PROCESS_PERSON_ROLE_LABELS[role]}</span><strong>{summary.byRole?.[role] ?? 0}</strong></li>
              ))}
            </ul>
          </section>
        )}
      </div>
      <p className="module-dashboard__note">
        Atualizado às {new Date(summary.generatedAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}.
      </p>
    </>
  );
}
