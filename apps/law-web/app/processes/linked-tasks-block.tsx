'use client';

import type { LawTaskList } from '@fokus/contracts';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { lawGet } from '../../lib/law-api';
import { fetchWorkspaces } from '../../lib/law-query';
import { LoadingState } from '@fokus/ui';
import './linked-tasks-block.css';

type View = { status: 'loading' } | { status: 'failed' } | { status: 'ready'; rows: LawTaskList['items']; total: number; spaces: number };

const dueLabel = (value: string | null): string => {
  if (!value) return 'sem prazo';
  return new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeZone: 'America/Bahia' }).format(new Date(value));
};

/**
 * Tarefas ligadas ao processo, pela mesma lista do espaço de trabalho, que já aplica as regras de visibilidade e sigilo.
 * Só mostra: abrir, mover ou concluir a tarefa continua sendo feito na tela de Tarefas.
 */
export const tasksCountText = (count: number) => (count === 1 ? '1 tarefa vinculada' : `${count} tarefas vinculadas`);

export function LinkedTasksBlock({ cnj, onCount }: { cnj: string; onCount?: (count: number) => void }) {
  const [view, setView] = useState<View>({ status: 'loading' });

  useEffect(() => {
    let live = true;
    (async () => {
      const spaces = await fetchWorkspaces();
      const lists = await Promise.all(spaces.map((space) =>
        lawGet<LawTaskList>(`/workspaces/${encodeURIComponent(space.id)}/tasks?q=${encodeURIComponent(cnj)}&pageSize=20&sort=due`)));
      const rows = lists.flatMap((list) => list.items).filter((row) => row.cnj === cnj);
      if (live) { setView({ status: 'ready', rows, total: rows.length, spaces: spaces.length }); onCount?.(rows.length); }
    })().catch(() => { if (live) setView({ status: 'failed' }); });
    return () => { live = false; };
  }, [cnj, onCount]);

  return (
    <section aria-label="Tarefas vinculadas" className="processes-linked">
      {view.status === 'loading' && <LoadingState variant="lines" label="Carregando as tarefas…" />}
      {view.status === 'failed' && <p className="panel-note" role="status">Não foi possível carregar as tarefas deste processo.</p>}
      {view.status === 'ready' && view.rows.length === 0 && (
        <p className="panel-note">{view.spaces === 0 ? 'A unidade ainda não tem espaço de trabalho ativo.' : 'Nenhuma tarefa vinculada a este processo.'}</p>
      )}
      {view.status === 'ready' && view.rows.length > 0 && <p className="pd-count">{tasksCountText(view.rows.length)}</p>}
      {view.status === 'ready' && view.rows.length > 0 && (
        <ul className="processes-linked-list">
          {view.rows.map((row) => (
            <li key={row.id}>
              <span className="processes-linked-title"><i aria-hidden="true" className={row.stage.category === 'completed' || row.stage.category === 'cancelled' ? 'is-closed' : undefined} />{row.title}</span>
              <span className="processes-linked-stage">{row.stage.name}</span>
              <span className="processes-linked-meta">
                {row.type.name} · {dueLabel(row.dueAt)}{row.assignee?.displayName ? ` · ${row.assignee.displayName}` : ''}
              </span>
            </li>
          ))}
        </ul>
      )}
      {view.status === 'ready' && view.rows.length > 0 && (
        <p className="panel-note">
          <Link href={`/expedicoes/tarefas?q=${encodeURIComponent(cnj)}`}>Abrir em Tarefas</Link>
        </p>
      )}
    </section>
  );
}
