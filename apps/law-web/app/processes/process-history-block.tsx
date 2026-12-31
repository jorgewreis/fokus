'use client';

/**
 * Histórico de sigilo, situação, classe e inclusões na ficha (REI-858). Lê a trilha já emitida em law_audit_events.
 */
import type { LawProcessHistory } from '@fokus/contracts';
import { LoadingState } from '@fokus/ui';
import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { formatCourtMoment } from '../../lib/dates';
import { lawQuery } from '../../lib/law-query';
import { historyChangeLine, historyCountText } from './process-history-model';
import './linked-tasks-block.css';

type View =
  | { status: 'loading' }
  | { status: 'failed' }
  | { status: 'ready'; events: LawProcessHistory['events'] };

export function ProcessHistoryBlock({ cnj, onCount }: { cnj: string; onCount?: (count: number) => void }) {
  const path = `/processes/${encodeURIComponent(cnj)}/history`;
  const query = useQuery({ ...lawQuery<LawProcessHistory>(path) });
  const view: View = query.isSuccess
    ? { status: 'ready', events: query.data.events }
    : query.isError ? { status: 'failed' } : { status: 'loading' };
  const count = query.data?.events.length;
  useEffect(() => { if (count !== undefined) onCount?.(count); }, [count, onCount]);

  return (
    <section aria-label="Histórico do processo" className="processes-linked">
      {view.status === 'loading' && <LoadingState variant="lines" label="Carregando o histórico…" />}
      {view.status === 'failed' && <p className="panel-note" role="status">Não foi possível carregar o histórico deste processo.</p>}
      {view.status === 'ready' && view.events.length === 0 && (
        <p className="panel-note">Ainda não há alterações de sigilo, situação, classe ou inclusões neste processo.</p>
      )}
      {view.status === 'ready' && view.events.length > 0 && <p className="pd-count">{historyCountText(view.events.length)}</p>}
      {view.status === 'ready' && view.events.length > 0 && (
        <ul className="processes-linked-list">
          {view.events.map((event) => (
            <li key={event.id}>
              <span className="processes-linked-title">{event.text}</span>
              <span className="processes-linked-meta">
                {formatCourtMoment(event.occurredAt)}{event.text.includes(event.actor.name) ? '' : ` · ${event.actor.name}`}
              </span>
              {event.changes.length > 0 && (
                <span className="processes-linked-meta">
                  {event.changes.map(historyChangeLine).join(' · ')}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
