'use client';

import type { LawProcessDailySeries, LawProcessSummary, LawTaskList } from '@fokus/contracts';
import { Button, LoadingState } from '@fokus/ui';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { formatCivilDay, todayInCourt } from '../../lib/dates';
import { LAW_LIVE_EVERY_MS, lawQuery } from '../../lib/law-query';
import { Pills } from '../analytics/charts';
import { taskHref } from '../command-palette-model';
import { fullTaskCode } from '../tasks/task-code-display';
import { TaskTitle } from '../tasks/task-title';
import { useCourtNow } from '../use-court-now';
import { DEADLINE_LABEL, deadlineTone, dueText, situationSlices } from './home-block-model';
import type { HomeBlockKind } from './home-catalog';
import { MovementChart } from './movement-chart';
import { SituationDonut } from './situation-donut';
import './home-blocks.css';

const EVERY_MS = 10 * 60_000;
const DEADLINES_SHOWN = 4;

function Frame({ heading, sub, actions, children }: { heading: ReactNode; sub?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  return (
    <>
      <header className="home-block__head home-card__handle">
        <div className="home-block__title">{heading}</div>
        {sub && <p className="home-block__sub">{sub}</p>}
        {actions && <div className="home-block__actions">{actions}</div>}
      </header>
      <div className="home-block__body">{children}</div>
    </>
  );
}

const Failure = ({ retry }: { retry: () => void }) => <div className="home-block__note" role="alert"><p>Não foi possível carregar.</p><Button action="retry" onClick={retry}>Tentar novamente</Button></div>;
const Waiting = () => <LoadingState variant="lines" label="Carregando…" count={4} />;
const Note = ({ children }: { children: ReactNode }) => <p className="home-block__note" role="status">{children}</p>;

type Range = '7' | '30' | '90';
const RANGES: { id: Range; name: string }[] = [{ id: '7', name: '7 dias' }, { id: '30', name: '30 dias' }, { id: '90', name: '90 dias' }];

/** Andamentos do DataJud por dia. O dia de hoje não entra: ele ainda não terminou. */
function Movements({ heading }: { heading: ReactNode }) {
  const [range, setRange] = useState<Range>('30');
  const query = useQuery({ ...lawQuery<LawProcessDailySeries>('/processes/daily-series?days=91'), refetchInterval: EVERY_MS });
  const days = (query.data?.days ?? []).slice(0, -1).slice(-Number(range)).map((item) => ({ day: item.day, value: item.movements }));
  const recorded = days.filter((item) => item.value !== null).length;
  return (
    <Frame heading={heading} sub={`Últimos ${range} dias`} actions={<Pills label="Período" value={range} onChange={setRange} options={RANGES} />}>
      {query.data ? (recorded > 1 ? <MovementChart days={days} />
        : <Note>Ainda não há andamentos registrados. O gráfico aparece depois da primeira consulta dos processos ao DataJud.</Note>)
        : query.isError ? <Failure retry={() => void query.refetch()} /> : <Waiting />}
    </Frame>
  );
}

function Situations({ heading }: { heading: ReactNode }) {
  const query = useQuery({ ...lawQuery<LawProcessSummary>('/processes/summary'), refetchInterval: LAW_LIVE_EVERY_MS });
  return (
    <Frame heading={heading} sub="Distribuição atual">
      {query.data ? (query.data.total > 0 ? <SituationDonut slices={situationSlices(query.data.situations)} total={query.data.total} /> : <Note>Nenhum processo cadastrado.</Note>)
        : query.isError ? <Failure retry={() => void query.refetch()} /> : <Waiting />}
    </Frame>
  );
}

/** As próximas tarefas abertas a vencer, de hoje em diante; as vencidas têm cartão próprio. O sigilo é aplicado pela API. */
function NextDeadlines({ heading, base }: { heading: ReactNode; base: string }) {
  const today = todayInCourt(useCourtNow());
  const query = useQuery({ ...lawQuery<LawTaskList>(`${base}/tasks?open=true&dueFrom=${today}&sort=nearest&pageSize=${DEADLINES_SHOWN}`), refetchInterval: EVERY_MS });
  const items = query.data?.items ?? [];
  return (
    <Frame heading={heading} actions={<Link className="home-block__link" href={`/expedicoes/tarefas?espaco=todos&abertas=1&de=${today}&ordem=prazo`}>Ver todos</Link>}>
      {query.data ? (items.length > 0 ? (
        <div className="home-deadlines">
          <table>
            <thead><tr><th scope="col">Processo</th><th scope="col">Ato</th><th scope="col">Vencimento</th><th scope="col">Situação</th></tr></thead>
            <tbody>
              {items.map((item) => {
                const tone = deadlineTone(item.daysUntilDue ?? 0);
                return (
                  <tr key={`${item.spaceId}/${item.id}`}>
                    <td className="home-deadlines__cnj">{item.cnj}</td>
                    <th scope="row" data-tip={item.title}><Link href={`${taskHref(fullTaskCode(item.title) ?? item.title, item.id)}&espaco=todos`}><TaskTitle title={item.title} /></Link></th>
                    <td>{dueText(item)}</td>
                    <td><span className={`home-deadlines__tag home-deadlines__tag--${tone}`}>{DEADLINE_LABEL[tone]}</span></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : <Note>Nenhuma tarefa aberta com prazo de hoje em diante.</Note>)
        : query.isError ? <Failure retry={() => void query.refetch()} /> : <Waiting />}
    </Frame>
  );
}

/** Sem cadastro de audiências na API (decisão de 21/12/2026): o bloco mantém título, data e tamanho, com o motivo no lugar da lista. */
function Agenda({ heading }: { heading: ReactNode }) {
  const date = formatCivilDay(todayInCourt(useCourtNow()), { weekday: 'long', day: 'numeric', month: 'long' });
  return (
    <Frame heading={heading} sub={<span suppressHydrationWarning>{date.charAt(0).toUpperCase() + date.slice(1)}</span>}>
      <div className="home-block__note"><strong className="home-block__off">Indisponível</strong><p>O Law ainda não tem cadastro de audiências.</p></div>
    </Frame>
  );
}

/** O conteúdo de um bloco central do modelo visual (REI-893), com os dados da API. */
export function BlockBody({ block, heading, base, baseNote }: { block: HomeBlockKind; heading: ReactNode; base: string | null; baseNote: string | null }) {
  if (block === 'movements') return <Movements heading={heading} />;
  if (block === 'situations') return <Situations heading={heading} />;
  if (block === 'agenda') return <Agenda heading={heading} />;
  return base ? <NextDeadlines heading={heading} base={base} /> : <Frame heading={heading}>{baseNote === null ? <Waiting /> : <Note>{baseNote}</Note>}</Frame>;
}
