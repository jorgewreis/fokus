'use client';

import { LAW_FULFILMENT_PERIODS, type LawFulfilmentReport } from '@fokus/contracts';
import { LoadingState } from '@fokus/ui';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { lawApiBaseUrl } from '../../lib/law-api';
import { lawQuery } from '../../lib/law-query';
import { CardHead, Pills, stagger } from './charts';
import { daysOr, fulfilmentNotes } from './fulfilment-model';
import './fulfilment-card.css';

type Period = '30' | '90' | '365';
const periods = LAW_FULFILMENT_PERIODS.map((days) => ({ id: String(days) as Period, name: days === 365 ? '12 meses' : `${days} dias` }));

/** Cartão dos Relatórios: quanto tempo passa da decisão ao cumprimento, e em que parte do caminho ele é gasto. */
export function FulfilmentCard({ spaceId, index }: { spaceId: string; index: number }) {
  const [period, setPeriod] = useState<Period>('90');
  const path = `/workspaces/${encodeURIComponent(spaceId)}/analytics/fulfilment`;
  const query = useQuery({ ...lawQuery<LawFulfilmentReport>(`${path}?days=${period}`), placeholderData: keepPreviousData });
  const report = query.data;
  const head = 'analytics-fulfilment';
  return (
    <section className="analytics__card law-glass fs-card analytics__card--fulfilment" style={stagger(index)} aria-labelledby={head}>
      <CardHead id={head} title="Da decisão ao cumprimento" subtitle="Dias corridos, pelas expedições cumpridas no período">
        <Pills label="Período do cumprimento" value={period} onChange={setPeriod} options={periods} />
      </CardHead>
      {!report ? (query.isError ? <p className="analytics__note" role="alert">Não foi possível carregar o tempo de cumprimento.</p> : <LoadingState variant="lines" count={4} label="Carregando o tempo de cumprimento…" />)
        : report.overall.completed === 0 && report.waiting.count === 0 && report.unfulfilled === 0 ? <p className="analytics__note">Nenhuma expedição cumprida no período.</p>
          : <Times report={report} href={lawApiBaseUrl ? `${lawApiBaseUrl}${path}.csv?days=${period}` : null} stale={query.isPlaceholderData} />}
    </section>
  );
}

function Times({ report, href, stale }: { report: LawFulfilmentReport; href: string | null; stale: boolean }) {
  const { overall, groups } = report;
  return (
    <div aria-busy={stale || undefined}>
      <dl className="fulfilment__steps">
        <div data-main><dt>Da decisão ao cumprimento</dt><dd>{daysOr(overall.total)}</dd></div>
        <div><dt>Da decisão à abertura da expedição</dt><dd>{daysOr(overall.opening)}</dd></div>
        <div><dt>Da abertura ao cumprimento</dt><dd>{daysOr(overall.execution)}</dd></div>
      </dl>
      {groups.length > 0 && <table className="analytics__table fulfilment__table">
        <caption className="analytics__sr">Mediana de dias por modelo de expedição, da mais demorada à mais rápida</caption>
        <thead><tr><th scope="col">Modelo</th><th scope="col">Cumpridas</th><th scope="col">Da decisão ao cumprimento</th><th scope="col">Até abrir</th><th scope="col">Da abertura</th></tr></thead>
        <tbody>
          {groups.map((group) => (
            <tr key={group.id ?? 'sem-modelo'}>
              <th scope="row">{group.name}</th>
              <td data-label="Cumpridas">{group.completed}</td>
              <td data-label="Da decisão ao cumprimento">{daysOr(group.total)}</td>
              <td data-label="Até abrir">{daysOr(group.opening)}</td>
              <td data-label="Da abertura">{daysOr(group.execution)}</td>
            </tr>
          ))}
        </tbody>
      </table>}
      <ul className="fulfilment__notes">{fulfilmentNotes(report).map((note) => <li key={note}>{note}</li>)}</ul>
      {href && <a className="fs-btn act-export" href={href} download>Exportar CSV auditado</a>}
    </div>
  );
}
