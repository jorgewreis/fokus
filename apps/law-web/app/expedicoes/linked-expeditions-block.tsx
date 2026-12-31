'use client';

import type { LawExpeditionList } from '@fokus/contracts';
import { LoadingState } from '@fokus/ui';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { formatCourtDate } from '../../lib/dates';
import { fetchLaw, fetchWorkspaces } from '../../lib/law-query';
import '../processes/linked-tasks-block.css';
import { expeditionsCountText } from './linked-expeditions-model';

export { expeditionsCountText };

type View =
  | { status: 'loading' }
  | { status: 'failed' }
  | { status: 'ready'; rows: LawExpeditionList['items']; total: number; spaces: number };

/** Expedições do processo em todos os espaços, pela lista que já aplica visibilidade e sigilo. */
async function linkedExpeditions(cnj: string) {
  const spaces = await fetchWorkspaces();
  const lists = await Promise.all(spaces.map((space) =>
    fetchLaw<LawExpeditionList>(
      `/workspaces/${encodeURIComponent(space.id)}/expedition-list?q=${encodeURIComponent(cnj)}&pageSize=20&sort=due`,
    )));
  const rows = lists.flatMap((list) => list.items).filter((row) => row.cnj === cnj);
  return { rows, total: rows.length, spaces: spaces.length };
}

const dueLabel = (value: string | null): string => {
  if (!value) return 'sem próximo prazo';
  return `próximo prazo ${formatCourtDate(value)}`;
};

/**
 * Expedições ligadas ao processo (REI-857). Só mostra: abrir ou alterar continua na tela de Expedições.
 */
export function LinkedExpeditionsBlock({ cnj, onCount }: { cnj: string; onCount?: (count: number) => void }) {
  const query = useQuery({ queryKey: ['law-linked-expeditions', cnj], queryFn: () => linkedExpeditions(cnj) });
  const view: View = query.isSuccess ? { status: 'ready', ...query.data } : query.isError ? { status: 'failed' } : { status: 'loading' };
  const count = query.data?.total;
  useEffect(() => { if (count !== undefined) onCount?.(count); }, [count, onCount]);

  return (
    <section aria-label="Expedições vinculadas" className="processes-linked">
      {view.status === 'loading' && <LoadingState variant="lines" label="Carregando as expedições…" />}
      {view.status === 'failed' && <p className="panel-note" role="status">Não foi possível carregar as expedições deste processo.</p>}
      {view.status === 'ready' && view.rows.length === 0 && (
        <p className="panel-note">
          {view.spaces === 0
            ? 'A unidade ainda não tem espaço de trabalho ativo.'
            : 'Nenhuma expedição vinculada a este processo.'}
        </p>
      )}
      {view.status === 'ready' && view.rows.length > 0 && <p className="pd-count">{expeditionsCountText(view.rows.length)}</p>}
      {view.status === 'ready' && view.rows.length > 0 && (
        <ul className="processes-linked-list">
          {view.rows.map((row) => (
            <li key={row.id}>
              <span className="processes-linked-title">
                <i aria-hidden="true" className={row.stage.category === 'completed' || row.stage.category === 'cancelled' ? 'is-closed' : undefined} />
                {row.title}{row.document?.number && <> <span className="task-tag">{row.document.type} {row.document.number}</span></>}
              </span>
              <span className="processes-linked-stage">{row.stage.name}</span>
              <span className="processes-linked-meta">
                {row.origin} · {dueLabel(row.nextDueAt)}
                {row.tasks > 0 ? ` · ${row.completed} de ${row.tasks} tarefas concluídas` : ''}
              </span>
            </li>
          ))}
        </ul>
      )}
      {view.status === 'ready' && view.rows.length > 0 && (
        <p className="panel-note">
          <Link href={`/expedicoes/tarefas?visao=expedicoes&q=${encodeURIComponent(cnj)}`}>Abrir em Expedições</Link>
        </p>
      )}
    </section>
  );
}
