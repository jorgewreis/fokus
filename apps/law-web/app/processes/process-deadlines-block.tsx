'use client';

/**
 * Prazos gerenciais do processo na ficha (REI-862). Vêm das tarefas abertas com data-limite; o vencimento
 * já foi ajustado pela Agenda da unidade na listagem.
 */
import type { LawTaskList, LawTaskListRow } from '@fokus/contracts';
import { LoadingState } from '@fokus/ui';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { formatCourtDate } from '../../lib/dates';
import { fetchLaw, fetchWorkspaces } from '../../lib/law-query';
import { DocumentNumber } from '../tasks/document-number';
import { dueLabel, shortPersonName } from '../tasks/format';
import { TaskTitle } from '../tasks/task-title';
import {
  deadlinesCountText,
  PROCESS_DEADLINES_NOTE,
  processDeadlinesFromTasks,
  dueStatusLabels,
} from './process-deadlines-model';
import './linked-tasks-block.css';

type View =
  | { status: 'loading' }
  | { status: 'failed' }
  | { status: 'ready'; rows: LawTaskListRow[]; total: number; spaces: number };

async function loadDeadlines(cnj: string) {
  const spaces = await fetchWorkspaces();
  const lists = await Promise.all(spaces.map((space) =>
    fetchLaw<LawTaskList>(
      `/workspaces/${encodeURIComponent(space.id)}/tasks?q=${encodeURIComponent(cnj)}&open=true&sort=due&pageSize=50`,
    )));
  const rows = processDeadlinesFromTasks(lists.flatMap((list) => list.items).filter((item) => item.cnj === cnj));
  return { rows, total: rows.length, spaces: spaces.length };
}

export function ProcessDeadlinesBlock({ cnj, onCount }: { cnj: string; onCount?: (count: number) => void }) {
  const query = useQuery({ queryKey: ['law-process-deadlines', cnj], queryFn: () => loadDeadlines(cnj) });
  const view: View = query.isSuccess
    ? { status: 'ready', ...query.data }
    : query.isError ? { status: 'failed' } : { status: 'loading' };
  const count = query.data?.total;
  useEffect(() => { if (count !== undefined) onCount?.(count); }, [count, onCount]);

  return (
    <section aria-label="Prazos do processo" className="processes-linked">
      {view.status === 'loading' && <LoadingState variant="lines" label="Carregando os prazos…" />}
      {view.status === 'failed' && <p className="panel-note" role="status">Não foi possível carregar os prazos deste processo.</p>}
      {view.status === 'ready' && (
        <p className="panel-note" role="note">{PROCESS_DEADLINES_NOTE}</p>
      )}
      {view.status === 'ready' && view.rows.length === 0 && (
        <p className="panel-note">
          {view.spaces === 0
            ? 'A unidade ainda não tem espaço de trabalho ativo.'
            : 'Nenhum prazo gerencial aberto vinculado a este processo.'}
        </p>
      )}
      {view.status === 'ready' && view.rows.length > 0 && <p className="pd-count">{deadlinesCountText(view.rows.length)}</p>}
      {view.status === 'ready' && view.rows.length > 0 && (
        <ul className="processes-linked-list">
          {view.rows.map((row) => (
            <li key={row.id}>
              <span className="processes-linked-title"><TaskTitle title={row.title} />{row.document && <> <DocumentNumber document={row.document} /></>}</span>
              <span className="processes-linked-stage">{dueStatusLabels[row.dueStatus]}</span>
              <span className="processes-linked-meta">
                {row.type.name} · {formatCourtDate(row.dueAt!)} · {dueLabel(row)}
                {row.assignee?.displayName ? ` · ${shortPersonName(row.assignee)}` : ''}
              </span>
            </li>
          ))}
        </ul>
      )}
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
