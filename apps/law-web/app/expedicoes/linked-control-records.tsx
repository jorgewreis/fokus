'use client';

import type { LawProcessControlRecords } from '@fokus/contracts';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { formatCivilDay } from '../../lib/dates';
import { lawQuery } from '../../lib/law-query';
import { useLawSession } from '../session-context';

/** Registros do processo nas listas de controle. Só mostra: incluir, alterar e encerrar ficam na própria lista. */
export function LinkedControlRecords({ cnj }: { cnj: string }) {
  const { authorization } = useLawSession();
  const permissions = (authorization?.permissions ?? []) as readonly string[];
  const query = useQuery({ ...lawQuery<LawProcessControlRecords>(`/processes/${encodeURIComponent(cnj)}/control-records`), enabled: ['work.read', 'person.read'].every((item) => permissions.includes(item)) });
  if (query.isError) return <p className="panel-note" role="status">Não foi possível carregar as listas de controle deste processo.</p>;
  if (!query.data?.records.length) return null;
  const { today, records } = query.data;
  return (
    <section aria-label="Listas de controle do processo" className="processes-linked">
      <h3>Listas de controle</h3>
      <ul className="processes-linked-list">
        {records.map((record) => (
          <li key={record.id}>
            <span className="processes-linked-title"><i aria-hidden="true" className={record.closedOn ? 'is-closed' : undefined} />{record.personName}</span>
            <span className="processes-linked-stage">{record.closedOn ? 'Encerrado' : 'Ativo'}</span>
            <span className="processes-linked-meta"><span>
              {record.archived ? record.list : <Link href={`/expedicoes/listas?lista=${encodeURIComponent(record.listId)}`}>{record.list}</Link>}
              {` · ${record.closedOn ? `encerrado em ${formatCivilDay(record.closedOn)}, ${record.closeReason}`
                : record.nextReviewOn ? `revisão ${record.nextReviewOn < today ? 'vencida' : 'prevista'} em ${formatCivilDay(record.nextReviewOn)}` : `desde ${formatCivilDay(record.baseOn)}`}`}
            </span></span>
          </li>
        ))}
      </ul>
    </section>
  );
}
