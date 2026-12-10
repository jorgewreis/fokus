'use client';

import { LAW_PERSON_KINDS, type LawPerson, type LawPersonKind } from '@fokus/contracts';
import { EmptyState, PageShell } from '@fokus/ui';
import { useEffect, useState } from 'react';
import { lawGet } from '../../lib/law-api';
import { Count, stagger } from '../analytics/charts';
import { useLawSession } from '../session-context';

const kindLabels: Record<LawPersonKind, string> = {
  defendant: 'Réus',
  witness: 'Testemunhas',
  victim: 'Vítimas',
  lawyer: 'Advogados',
  other: 'Outros',
};

type View = { status: 'loading' } | { status: 'failed' } | { status: 'ready'; people: LawPerson[] };

/** Painel de Gestão de Pessoas (REI-699): contatos e partes processuais cadastrados na unidade. */
export function PeopleDashboard() {
  const { authorization } = useLawSession();
  const allowed = Boolean(authorization?.moduleEnabled && authorization.permissions.includes('person.read'));
  return (
    <PageShell className="tasks processes">
      <header className="tasks-heading">
        <h1>Gestão de Pessoas · Painel</h1>
        <p>Contatos e partes processuais cadastrados na unidade. A lista e o cadastro completo chegam na próxima etapa.</p>
      </header>
      {allowed ? <Board /> : (
        <section className="route-state fs-card" role="status">
          <h2>Sem permissão para ver as pessoas</h2>
          <p>Seu perfil não permite consultar o cadastro de pessoas. Fale com a chefia.</p>
        </section>
      )}
    </PageShell>
  );
}

function Board() {
  const [view, setView] = useState<View>({ status: 'loading' });
  useEffect(() => {
    let live = true;
    lawGet<{ people: LawPerson[] }>('/people')
      .then((result) => { if (live) setView({ status: 'ready', people: result.people }); })
      .catch(() => { if (live) setView({ status: 'failed' }); });
    return () => { live = false; };
  }, []);

  if (view.status === 'loading') return <section className="route-state fs-card" role="status">Carregando o painel…</section>;
  if (view.status === 'failed') return <section className="route-state fs-card" role="alert"><h2>Não foi possível carregar as pessoas</h2><p>Nenhuma informação foi alterada. Tente novamente em instantes.</p></section>;
  if (view.people.length === 0) {
    return <EmptyState title="Nenhuma pessoa cadastrada"><p>Réus, vítimas, testemunhas e advogados cadastrados na unidade aparecem aqui.</p></EmptyState>;
  }
  const cards = [
    { title: 'Pessoas cadastradas', value: view.people.length },
    ...LAW_PERSON_KINDS.map((kind) => ({ title: kindLabels[kind], value: view.people.filter((person) => person.kind === kind).length })),
  ];
  return (
    <div className="processes-overview">
      <div className="processes-kpis module-dashboard__kpis">
        {cards.map((card, index) => (
          <article key={card.title} className="processes-kpi" style={stagger(index)}>
            <h2>{card.title}</h2>
            <p className="processes-kpi__num"><Count value={card.value} /></p>
          </article>
        ))}
      </div>
    </div>
  );
}
