'use client';

import { LAW_PERSON_KINDS, type LawPeopleSummary } from '@fokus/contracts';
import { EmptyState, PageShell } from '@fokus/ui';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { lawGet } from '../../lib/law-api';
import { Count, percent, stagger } from '../analytics/charts';
import { tipProps } from '../hint-layer';
import { useLawSession } from '../session-context';
import { personKindColor, personKindPlural } from './kinds';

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
        <p>Contatos e partes processuais cadastrados na unidade.</p>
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
      <EmptyState title="Nenhuma pessoa cadastrada">
        <p>Réus, vítimas, testemunhas e advogados cadastrados na unidade aparecem aqui.</p>
        {canManage && <Link href="/pessoas/lista?nova=pessoa" className="fs-btn fs-btn-primary">Cadastrar pessoa</Link>}
      </EmptyState>
    );
  }
  const cards = [
    { title: 'Pessoas cadastradas', value: summary.total, unit: summary.recent > 0 ? `+${summary.recent} no mês` : 'na unidade' },
    { title: personKindPlural.defendant, value: summary.byKind.defendant, unit: 'no cadastro' },
    { title: personKindPlural.victim, value: summary.byKind.victim, unit: 'no cadastro' },
  ];
  const slices = [...LAW_PERSON_KINDS]
    .map((kind) => ({ kind, label: personKindPlural[kind], value: summary.byKind[kind] }))
    .sort((a, b) => b.value - a.value);
  const max = Math.max(1, ...slices.map((slice) => slice.value));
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
        <div className="processes-charts people-charts">
          <section className="processes-card" style={stagger(3)} aria-labelledby="people-kind-title">
            <header className="processes-card__head"><div><h2 id="people-kind-title">Pessoas por tipo</h2><p>Sobre as {summary.total.toLocaleString('pt-BR')} pessoas do cadastro</p></div></header>
            <ul className="processes-bars">
              {slices.map((slice) => (
                <li key={slice.kind} {...tipProps(`${slice.label}: ${slice.value} (${percent(slice.value, summary.total)}%)`)}>
                  <span><Link href={`/pessoas/lista?tipo=${slice.kind}`}>{slice.label}</Link></span>
                  <span className="processes-bars__track"><i style={{ width: `${(slice.value / max) * 100}%`, background: personKindColor[slice.kind] }} /></span>
                  <b>{slice.value}</b>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
      <p className="module-dashboard__note">
        Atualizado às {new Date(summary.generatedAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}.{' '}
        <Link href="/pessoas/lista">Abrir a lista de contatos e partes</Link>
      </p>
    </>
  );
}
