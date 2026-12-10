'use client';

import type { LawTaskList, LawWorkSpaceSummary } from '@fokus/contracts';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { lawGet } from '../../lib/law-api';

type View = { status: 'loading' } | { status: 'failed' } | { status: 'ready'; rows: LawTaskList['items']; total: number; spaces: number };

const dueLabel = (value: string | null): string => {
  if (!value) return 'sem prazo';
  return new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeZone: 'America/Bahia' }).format(new Date(value));
};

/**
 * Tarefas ligadas ao processo, pela mesma lista do espaço de trabalho, que já aplica as regras de visibilidade e sigilo.
 * Só mostra: abrir, mover ou concluir a tarefa continua sendo feito na tela de Tarefas.
 */
export function LinkedTasksBlock({ cnj }: { cnj: string }) {
  const [view, setView] = useState<View>({ status: 'loading' });

  useEffect(() => {
    let live = true;
    (async () => {
      const spaces = await lawGet<LawWorkSpaceSummary[]>('/workspaces');
      const lists = await Promise.all(spaces.map((space) =>
        lawGet<LawTaskList>(`/workspaces/${encodeURIComponent(space.id)}/tasks?q=${encodeURIComponent(cnj)}&pageSize=20&sort=due`)));
      const rows = lists.flatMap((list) => list.items).filter((row) => row.cnj === cnj);
      if (live) setView({ status: 'ready', rows, total: rows.length, spaces: spaces.length });
    })().catch(() => { if (live) setView({ status: 'failed' }); });
    return () => { live = false; };
  }, [cnj]);

  return (
    <section aria-label="Tarefas vinculadas" className="processes-linked">
      <h3>Tarefas vinculadas</h3>
      {view.status === 'loading' && <p className="panel-note" role="status">Carregando as tarefas…</p>}
      {view.status === 'failed' && <p className="panel-note" role="status">Não foi possível carregar as tarefas deste processo.</p>}
      {view.status === 'ready' && view.rows.length === 0 && (
        <p className="panel-note">{view.spaces === 0 ? 'A unidade ainda não tem espaço de trabalho ativo.' : 'Nenhuma tarefa vinculada a este processo.'}</p>
      )}
      {view.status === 'ready' && view.rows.length > 0 && (
        <ul className="processes-linked-list">
          {view.rows.map((row) => (
            <li key={row.id}>
              <span className="processes-linked-title">{row.title}</span>
              <span className="processes-linked-meta">
                <span className="panel-source-tag">{row.stage.name}</span>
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
