'use client';

import type { LawProcess } from '@fokus/contracts';
import { useEffect, useState } from 'react';
import { lawGet } from '../../lib/law-api';
import { legalPriorityLabels } from './legal-priorities';

type View =
  | { status: 'loading' }
  | { status: 'failed' }
  | { status: 'ready'; priorities: LawProcess['legalPriorities'] };

/** Leitura das prioridades legais gravadas no processo (cadastro REI-546 / REI-664). */
export function LegalPrioritiesBlock({ cnj }: { cnj: string }) {
  const [view, setView] = useState<View>({ status: 'loading' });

  useEffect(() => {
    let live = true;
    lawGet<LawProcess>(`/processes/${encodeURIComponent(cnj)}`)
      .then((process) => { if (live) setView({ status: 'ready', priorities: process.legalPriorities }); })
      .catch(() => { if (live) setView({ status: 'failed' }); });
    return () => { live = false; };
  }, [cnj]);

  return (
    <section aria-label="Prioridades legais">
      <h3>Prioridades legais</h3>
      {view.status === 'loading' && <p className="panel-note" role="status">Carregando as prioridades…</p>}
      {view.status === 'failed' && <p className="panel-note" role="status">Não foi possível carregar as prioridades.</p>}
      {view.status === 'ready' && (view.priorities.length === 0
        ? <p className="panel-note">Nenhuma prioridade legal cadastrada.</p>
        : (
          <ul className="processes-priority-tags">
            {view.priorities.map((priority) => (
              <li key={priority.code}>{legalPriorityLabels[priority.code]}</li>
            ))}
          </ul>
        ))}
    </section>
  );
}
