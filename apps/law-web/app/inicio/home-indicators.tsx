'use client';

import type { LawProcessDailySeries, LawProcessSummary, LawSignatureCount, LawTaskList } from '@fokus/contracts';
import { KpiNumber, Skeleton, Sparkline } from '@fokus/ui';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { LAW_LIVE_EVERY_MS, lawQuery } from '../../lib/law-query';
import { useLawSession } from '../session-context';
import { useCourtNow } from '../use-court-now';
import type { HomeIndicator } from './home-catalog';
import { activeProcesses, changeText, dueSoonRange, recorded, seriesChange, type SeriesDay } from './home-indicator-model';

const SERIES_DAYS = 30;
/** A série ganha um dia por noite: a tela que fica aberta a encontra em até 10 minutos. */
const SERIES_EVERY_MS = 10 * 60_000;

type Reading = { value: number | null; failed: boolean; retry: () => void; href: string; series?: readonly SeriesDay[]; change?: boolean };

/** Lê o caminho e relê a cada 30 s, só com a aba visível. Uma falha passageira mantém o número que já está na tela. */
function useReading<T>(path: string, pick: (value: T) => number): Pick<Reading, 'value' | 'failed' | 'retry'> {
  const query = useQuery({ ...lawQuery<T>(path), refetchInterval: LAW_LIVE_EVERY_MS });
  return { value: query.data === undefined ? null : pick(query.data), failed: query.isError && query.data === undefined, retry: () => void query.refetch() };
}

/** A série por dia dos indicadores. Sem ela (perfil sem leitura de processos, falha) o cartão só perde o minigráfico. */
function useSeries(key: 'activeProcesses' | 'dueSoonTasks'): readonly SeriesDay[] {
  const { authorization } = useLawSession();
  const query = useQuery({ ...lawQuery<LawProcessDailySeries>(`/processes/daily-series?days=${SERIES_DAYS}`), refetchInterval: SERIES_EVERY_MS, enabled: Boolean(authorization?.permissions.includes('process.read')) });
  return recorded((query.data?.days ?? []).map((item) => ({ day: item.day, value: item[key] })));
}

function ActiveIndicator({ title }: { title: string }) {
  const reading = useReading<LawProcessSummary>('/processes/summary', activeProcesses);
  return <Indicator title={title} {...reading} series={useSeries('activeProcesses')} change href="/processos/acervo" />;
}

function DueSoonIndicator({ title, base }: { title: string; base: string }) {
  const { from, to } = dueSoonRange(useCourtNow());
  const reading = useReading<LawTaskList>(`${base}/tasks?open=true&dueFrom=${from}&dueTo=${to}&pageSize=1`, (list) => list.total);
  return <Indicator title={title} {...reading} series={useSeries('dueSoonTasks')} href={`/expedicoes/tarefas?espaco=todos&abertas=1&de=${from}&ate=${to}`} />;
}

function SignaturesIndicator({ title, base }: { title: string; base: string }) {
  const reading = useReading<LawSignatureCount>(`${base}/signatures/count`, (count) => count.total);
  return <Indicator title={title} {...reading} href="/expedicoes/tarefas?espaco=todos&visao=assinaturas" />;
}

function Indicator({ title, value, failed, retry, series = [], change = false, href }: Reading & { title: string }) {
  if (failed) {
    return (
      <p className="home-kpi__state" role="alert">Não foi possível carregar.{' '}
        <button type="button" className="fs-btn act-retry act-sm central-display__reset" onClick={retry}>Tentar de novo</button>
      </p>
    );
  }
  if (value === null) return <p className="home-kpi__state" role="status"><span className="visually-hidden">Carregando…</span><Skeleton width={40} height={34} /></p>;
  const variation = change ? seriesChange(series) : null;
  const text = variation && changeText(variation);
  return (
    <>
      {text && (
        <p className={`home-kpi__change${variation.percent > 0 ? ' home-kpi__change--up' : ''}`}>
          <span aria-hidden="true">{text.short}</span><span className="visually-hidden">{text.full}</span>
        </p>
      )}
      <p className="home-kpi__value"><KpiNumber value={value} /></p>
      <Sparkline area values={series.map((item) => item.value)} label={`${title} por dia`} />
      <Link className="home-kpi__link" href={href} aria-label={`Abrir ${title}`} />
    </>
  );
}

/** O conteúdo de um indicador do modelo visual (REI-892): número, minigráfico, variação e o link que cobre o cartão. */
export function IndicatorBody({ indicator, title, base, baseNote }: { indicator: HomeIndicator; title: string; base: string | null; baseNote: string | null }) {
  if (indicator === 'active') return <ActiveIndicator title={title} />;
  // Sem cadastro de audiências na API (decisão de 21/12/2026): nem número, nem variação, nem minigráfico.
  if (indicator === 'hearings') return <p className="home-kpi__state">Indisponível</p>;
  if (!base) return <p className="home-kpi__state" role="status">{baseNote ?? 'Carregando…'}</p>;
  return indicator === 'dueSoon' ? <DueSoonIndicator title={title} base={base} /> : <SignaturesIndicator title={title} base={base} />;
}
