'use client';

import type { LawProcessListItem } from '@fokus/contracts';
import { EmptyState, PageShell } from '@fokus/ui';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { lawGet } from '../../lib/law-api';
import { ProcessesOverview } from '../processes/processes-overview';
import { useLawSession } from '../session-context';

/** Limite da API de processos; a consolidação no servidor, sem esse teto, é a etapa 2 (REI-700). */
const SAMPLE = 100;

type View = { status: 'loading' } | { status: 'failed' } | { status: 'ready'; items: LawProcessListItem[] };

/** Painel de Gestão de Processos (REI-699): a situação dos processos cadastrados na unidade. */
export function ProcessesDashboard() {
  const { authorization } = useLawSession();
  const allowed = Boolean(authorization?.moduleEnabled && authorization.permissions.includes('process.read'));
  const canCreate = Boolean(allowed && authorization?.permissions.includes('process.create'));
  return (
    <PageShell className="tasks processes">
      <header className="tasks-heading">
        <h1>Gestão de Processos · Painel</h1>
        <p>Situação dos processos cadastrados na unidade.</p>
      </header>
      {allowed ? <Board canCreate={canCreate} /> : (
        <section className="route-state fs-card" role="status">
          <h2>Sem permissão para ver os processos</h2>
          <p>Seu perfil não permite ler processos. Fale com a chefia.</p>
        </section>
      )}
    </PageShell>
  );
}

function Board({ canCreate }: { canCreate: boolean }) {
  const [view, setView] = useState<View>({ status: 'loading' });
  useEffect(() => {
    let live = true;
    lawGet<{ processes: LawProcessListItem[] }>(`/processes?limit=${SAMPLE}`)
      .then((result) => { if (live) setView({ status: 'ready', items: result.processes }); })
      .catch(() => { if (live) setView({ status: 'failed' }); });
    return () => { live = false; };
  }, []);

  if (view.status === 'loading') return <section className="route-state fs-card" role="status">Carregando o painel…</section>;
  if (view.status === 'failed') return <section className="route-state fs-card" role="alert"><h2>Não foi possível carregar os processos</h2><p>Nenhuma informação foi alterada. Tente novamente em instantes.</p></section>;
  if (view.items.length === 0) {
    return (
      <EmptyState title="Nenhum processo cadastrado">
        <p>Os processos cadastrados na unidade aparecem aqui, com a situação e as novidades das consultas externas.</p>
        {canCreate && <Link href="/processos/novo" className="fs-btn fs-btn-primary">Cadastrar processo</Link>}
      </EmptyState>
    );
  }
  return (
    <>
      <ProcessesOverview items={view.items} />
      <p className="module-dashboard__note">
        {view.items.length >= SAMPLE ? `Indicadores calculados sobre os ${SAMPLE} processos mais recentes. ` : ''}
        <Link href="/processos/lista">Abrir a lista de processos</Link>
      </p>
    </>
  );
}
