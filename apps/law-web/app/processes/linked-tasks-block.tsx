'use client';

import type { LawTaskList } from '@fokus/contracts';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { fetchLaw, fetchWorkspaces } from '../../lib/law-query';
import { LoadingState } from '@fokus/ui';
import { DocumentNumber } from '../tasks/document-number';
import { shortPersonName } from '../tasks/format';
import { TaskTitle } from '../tasks/task-title';
import './linked-tasks-block.css';
import { isClosedTask, linkedTaskDue, LINKED_TASKS_NOTE, sortLinkedTasks } from './linked-tasks-model';

type View = { status: 'loading' } | { status: 'failed' } | { status: 'ready'; rows: LawTaskList['items']; total: number; spaces: number };

/** As tarefas do processo em todos os espaços: cada lista vem pelo cache, então reabrir o card não pede de novo. */
async function linkedTasks(cnj: string) {
  const spaces = await fetchWorkspaces();
  const lists = await Promise.all(spaces.map((space) =>
    fetchLaw<LawTaskList>(`/workspaces/${encodeURIComponent(space.id)}/tasks?q=${encodeURIComponent(cnj)}&pageSize=50&sort=due`)));
  const rows = sortLinkedTasks(lists.flatMap((list) => list.items).filter((row) => row.cnj === cnj));
  return { rows, total: rows.length, spaces: spaces.length };
}

/**
 * Tarefas ligadas ao processo, pela mesma lista do espaço de trabalho, que já aplica as regras de visibilidade e sigilo.
 * Só mostra: abrir, mover ou concluir a tarefa continua sendo feito na tela de Tarefas.
 */
export const tasksCountText = (count: number) => (count === 1 ? '1 tarefa vinculada' : `${count} tarefas vinculadas`);

export function LinkedTasksBlock({ cnj, onCount }: { cnj: string; onCount?: (count: number) => void }) {
  const query = useQuery({ queryKey: ['law-linked-tasks', cnj], queryFn: () => linkedTasks(cnj) });
  const view: View = query.isSuccess ? { status: 'ready', ...query.data } : query.isError ? { status: 'failed' } : { status: 'loading' };
  const count = query.data?.total;
  // Avisa o card do processo, que mostra a contagem no título da seção.
  useEffect(() => { if (count !== undefined) onCount?.(count); }, [count, onCount]);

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
              <span className="processes-linked-title"><i aria-hidden="true" className={isClosedTask(row) ? 'is-closed' : undefined} /><TaskTitle title={row.title} />{row.document && <> <DocumentNumber document={row.document} /></>}</span>
              <span className="processes-linked-stage">{row.stage.name}</span>
              <span className="processes-linked-meta" data-due={row.dueAt && !isClosedTask(row) ? row.dueStatus : undefined}>
                {linkedTaskDue(row)}{row.assignee?.displayName ? ` · ${shortPersonName(row.assignee)}` : ''}
              </span>
            </li>
          ))}
        </ul>
      )}
      {view.status === 'ready' && view.rows.some((row) => row.dueAt && !isClosedTask(row)) && <p className="panel-note" role="note">{LINKED_TASKS_NOTE}</p>}
      {view.status === 'ready' && view.rows.length > 0 && (
        <p className="panel-note">
          <Link href={`/expedicoes/tarefas?q=${encodeURIComponent(cnj)}`}>Abrir em Tarefas</Link>
          {' · '}
          <Link href="/sistema/agenda">Agenda da unidade</Link>
        </p>
      )}
    </section>
  );
}
