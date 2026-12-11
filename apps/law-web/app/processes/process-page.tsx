'use client';

import type { LawProcess, LawProcessListItem } from '@fokus/contracts';
import { PageShell } from '@fokus/ui';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { lawGet } from '../../lib/law-api';
import { useLawSession } from '../session-context';
import { applyPanelPatch, ProcessDetailBody, type PanelPatch } from './process-detail';
import { secrecyLabel } from './labels';

type View = { status: 'loading' } | { status: 'failed' } | { status: 'missing' } | { status: 'ready'; item: LawProcessListItem };

/** Página própria do processo (REI-736): o trabalho completo, com endereço por número CNJ. */
export function ProcessPage({ cnj }: { cnj: string }) {
  const { authorization } = useLawSession();
  const allowed = Boolean(authorization?.moduleEnabled && authorization.permissions.includes('process.read'));
  const canCreate = Boolean(authorization?.permissions.includes('process.create'));
  const canManageInclusions = Boolean(authorization?.permissions.includes('process.inclusions.manage'));
  const [view, setView] = useState<View>({ status: 'loading' });
  const [reloads, setReloads] = useState(0);
  const [patch, setPatch] = useState<PanelPatch | null>(null);

  useEffect(() => {
    if (!allowed) return;
    let live = true;
    // A lista já devolve o processo com setor e situação; o número CNJ inteiro identifica um só.
    lawGet<{ processes: LawProcessListItem[] }>(`/processes?q=${encodeURIComponent(cnj)}`)
      .then((result) => {
        if (!live) return;
        const item = result.processes.find((candidate) => candidate.cnj === cnj);
        setView(item ? { status: 'ready', item } : { status: 'missing' });
      })
      .catch(() => { if (live) setView({ status: 'failed' }); });
    return () => { live = false; };
  }, [allowed, cnj, reloads]);

  const item = view.status === 'ready' ? applyPanelPatch(view.item, patch) : null;
  return (
    <PageShell className="tasks processes">
      <header className="tasks-heading">
        <h1>{item ? `Processo ${item.cnj}` : 'Processo'}</h1>
        <p>{item ? `${item.className ?? 'Classe não informada'} · ${secrecyLabel(item.confidentialityLevel)}` : 'Consulta e trabalho completo do processo.'}</p>
        <Link href="/processos/acervo" className="fs-btn">Voltar ao Acervo</Link>
      </header>
      {!allowed && (
        <section className="route-state fs-card" role="status">
          <h2>Sem permissão para ver este processo</h2>
          <p>Seu perfil não permite ler processos. Fale com a chefia.</p>
        </section>
      )}
      {allowed && view.status === 'loading' && <section className="route-state fs-card" role="status">Carregando o processo…</section>}
      {allowed && view.status === 'failed' && (
        <section className="route-state fs-card" role="alert">
          <h2>Não foi possível carregar o processo</h2>
          <p>Nenhuma informação foi alterada. Tente novamente em instantes.</p>
          <button type="button" className="fs-btn" onClick={() => { setView({ status: 'loading' }); setReloads((count) => count + 1); }}>Tentar de novo</button>
        </section>
      )}
      {allowed && view.status === 'missing' && (
        <section className="route-state fs-card" role="status">
          <h2>Processo não encontrado</h2>
          <p>O número {cnj} não está no Acervo da unidade ou o seu perfil não lê o grau de sigilo dele.</p>
        </section>
      )}
      {item && (
        <section className="tasks-panel processes-page" aria-label="Detalhe do processo">
          <ProcessDetailBody
            canRegisterPeople={Boolean(authorization?.permissions.includes('person.manage'))}
            item={item}
            canCreate={canCreate}
            canManageInclusions={canManageInclusions}
            onMetadataSaved={(process: LawProcess) => {
              setPatch((current) => ({ ...current, className: process.className, subjects: process.subjects, confidentialityLevel: process.confidentialityLevel }));
              setReloads((count) => count + 1);
            }}
            onSituationSaved={(situation) => {
              setPatch((current) => ({ ...current, situation }));
              setReloads((count) => count + 1);
            }}
          />
        </section>
      )}
    </PageShell>
  );
}
