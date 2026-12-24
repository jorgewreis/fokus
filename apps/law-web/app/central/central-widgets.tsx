'use client';

import { PanelHeading } from '../gsap/panel-heading';
import type { LawCentralWidgetId, LawNotification, LawTaskList } from '@fokus/contracts';
import Link from 'next/link';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { useNotifications } from '../tasks/use-notifications';
import { useSignatures } from '../tasks/use-signatures';
import { useTaskList } from '../tasks/use-task-list';
import { Button, KpiChange, LoadingState, Icon, StateCard } from '@fokus/ui';
import { Count, Pills, Ring } from '../analytics/charts';
import { CubeMatrix } from './cube-matrix';
import { DeadlinesChart } from './deadlines-chart';
import { CENTRAL_WIDGET_SUBTITLES, CENTRAL_WIDGET_TITLES } from './grid-layout';
import { CENTRAL_LIVE_EVERY_MS, useCentralDeadlines } from './use-central-deadlines';
import { useCentralHistory, type CentralHistoryDay } from './use-central-history';
import { formatCourtDayMonth } from '../../lib/dates';

type KpiId = 'mine' | 'overdue' | 'dueToday' | 'pendingConfirmation';
const KPI_IDS: readonly LawCentralWidgetId[] = ['mine', 'overdue', 'dueToday', 'pendingConfirmation'];

/** The card around every widget. Its header is the only drag handle, so the content keeps its own clicks and scrolling. */
export function WidgetCard({ id, children }: { id: LawCentralWidgetId; children: ReactNode }) {
  return (
    <article className={`central-widget law-glass${KPI_IDS.includes(id) ? ' central-widget--kpi' : ''}`} aria-labelledby={`central-${id}`}>
      <header className="central-widget__handle">
        <PanelHeading id={`central-${id}`} text={CENTRAL_WIDGET_TITLES[id]} />
        <p className="central-widget__sub">{CENTRAL_WIDGET_SUBTITLES[id]}</p>
      </header>
      <div className="central-widget__body">{children}</div>
    </article>
  );
}

type WidgetProps = { base: string };

type TaskData = { list: LawTaskList | null; error: 'forbidden' | 'failed' | null; days: CentralHistoryDay[] };
const TaskDataContext = createContext<TaskData | null>(null);

/** One read of the task list and of the 70-day history, shared by the four indicators and the expeditions card. */
export function TaskDataProvider({ base, children }: { base: string; children: ReactNode }) {
  const { list, error, reload } = useTaskList(`${base}/tasks?pageSize=1`);
  const history = useCentralHistory(base);
  // Tempo real: a cada 30 s a listagem é lida de novo; os números transitam até o novo valor.
  useEffect(() => {
    const timer = setInterval(() => { if (document.visibilityState === 'visible') reload(); }, CENTRAL_LIVE_EVERY_MS);
    return () => clearInterval(timer);
  }, [reload]);
  if (error === 'failed' && !list) {
    return <StateCard tone="alert" title="Não foi possível carregar as tarefas da central">
      <p>O serviço não respondeu. Nenhuma informação foi alterada.</p>
      <Button action="retry" onClick={reload}>Tentar novamente</Button>
    </StateCard>;
  }
  return <TaskDataContext.Provider value={{ list, error, days: history.days ?? [] }}>{children}</TaskDataContext.Provider>;
}

function useTaskData(): TaskData {
  const value = useContext(TaskDataContext);
  if (!value) throw new Error('Task data is missing: render the widget inside TaskDataProvider.');
  return value;
}

const KPI_SERIES: Record<KpiId, {
  label: string; unit: string; context: string; badUp: boolean;
  value: (counts: LawTaskList['quickCounts']) => number; series: (day: CentralHistoryDay) => number | null;
}> = {
  mine: { label: 'Minhas tarefas', unit: 'abertas', context: 'sob sua responsabilidade', badUp: false, value: (c) => c.mine, series: (day) => day.person?.open ?? null },
  overdue: { label: 'Vencidas', unit: 'vencidas', context: 'com prazo antes de hoje', badUp: true, value: (c) => c.overdue, series: (day) => day.unit?.overdue ?? null },
  dueToday: { label: 'Vencem hoje', unit: 'hoje', context: 'com prazo no dia', badUp: true, value: (c) => c.dueToday, series: (day) => day.unit?.dueToday ?? null },
  pendingConfirmation: { label: 'Responsável a confirmar', unit: 'a aceitar', context: 'atribuições pendentes', badUp: true, value: (c) => c.pendingConfirmation, series: (day) => day.unit?.pendingConfirmation ?? null },
};

/** Variação do último dia gravado contra sete dias antes. Nulo se o histórico não cobre o intervalo. */
function weekChange(days: CentralHistoryDay[], series: (day: CentralHistoryDay) => number | null): number | null {
  const values = days.map(series).filter((value): value is number => value !== null);
  if (values.length < 2) return null;
  return values[values.length - 1] - values[Math.max(0, values.length - 8)];
}

/** Today's number, from the same listing as the Gestão de Expedições page, with the last 70 days as cubes. */
export function KpiWidget({ kind }: { kind: KpiId }) {
  const { list, error, days } = useTaskData();
  if (error === 'forbidden') return <p className="central-note">Sem permissão.</p>;
  if (error === 'failed' && !list) return <p className="central-note" role="alert">Não foi possível carregar.</p>;
  if (!list) return <LoadingState variant="lines" label="Carregando…" />;
  const { label, unit, context, badUp, value, series } = KPI_SERIES[kind];
  const total = value(list.quickCounts);
  const change = weekChange(days, series);
  return (
    <div className="central-kpi">
      <div className="central-kpi__main">
        <p className={`central-kpi__value${kind === 'overdue' && total > 0 ? ' central-kpi__value--alert' : ''}`}>
          <Count value={total} /><small>{unit}</small>
        </p>
        <p className="central-kpi__ctx">
          {change !== null ? <KpiChange delta={change} period="7 dias" worseWhenUp={badUp} /> : <span>{context}</span>}
        </p>
      </div>
      <CubeMatrix label={`${label} nos últimos 70 dias`} values={days.map(series)} />
    </div>
  );
}

/** Bars with the tasks due on each of the last 15 days, counted live by the API. */
export function DeadlinesWidget({ base }: WidgetProps) {
  const { days, failed, reload } = useCentralDeadlines(base);
  const [scope, setScope] = useState<'all' | 'open'>('all');
  if (failed) return <div className="central-note" role="alert"><p>Não foi possível carregar os prazos.</p><Button action="retry" onClick={reload}>Tentar novamente</Button></div>;
  if (!days) return <LoadingState variant="lines" label="Carregando…" />;
  return (
    <>
      <div className="central-widget__tools">
        <Pills label="Tarefas exibidas" value={scope} onChange={setScope} options={[{ id: 'all', name: 'Todas' }, { id: 'open', name: 'Em aberto' }]} />
      </div>
      <DeadlinesChart days={days} scope={scope} />
    </>
  );
}

const dayMonth = (iso: string | null) => (iso
  ? formatCourtDayMonth(iso)
  : '');

function pendency(item: LawNotification): { dot: string; meta: string } {
  if (item.type === 'overdue') return { dot: 'central-dot--alert', meta: `Prazo vencido · ${dayMonth(item.dueAt)}` };
  if (item.type === 'due_soon') return { dot: 'central-dot--soon', meta: `Prazo próximo · ${dayMonth(item.dueAt)}` };
  return { dot: 'central-dot--soon', meta: 'Atribuição' };
}

/** What needs the user now: the most urgent notices and the signatures waiting. */
export function PendenciesWidget({ base }: WidgetProps) {
  const notices = useNotifications(base, null);
  const signatures = useSignatures(base, null);
  if (!notices.list && !notices.failed) return <LoadingState variant="lines" label="Carregando…" />;
  if (!signatures.items && !signatures.failed) return <LoadingState variant="lines" label="Carregando…" />;
  const urgent = (notices.list?.items ?? []).filter((item) => item.type !== 'signature').slice(0, 2);
  const waiting = signatures.items?.length ?? 0;
  return (
    <ul className="central-pendencies">
      {notices.failed && !notices.list && <li role="alert">
        <span className="central-pendencies__text"><strong>Não foi possível carregar as pendências</strong><small>Nenhuma informação foi alterada.</small></span>
        <Button action="retry" onClick={notices.reload}>Tentar novamente</Button>
      </li>}
      {urgent.map((item) => {
        const { dot, meta } = pendency(item);
        return (
          <li key={item.key}>
            <span className={`central-dot ${dot}`} aria-hidden="true" />
            <span className="central-pendencies__text"><strong>{item.title}</strong><small>{meta}</small></span>
            <Link className="central-open" href="/expedicoes/tarefas">Abrir</Link>
          </li>
        );
      })}
      {signatures.failed && !signatures.items
        ? <li role="alert">
          <span className="central-pendencies__text"><strong>Não foi possível carregar as assinaturas</strong><small>O resumo das assinaturas está indisponível.</small></span>
          <Button action="retry" onClick={signatures.reload}>Tentar novamente</Button>
        </li>
        : <li>
          <span className={`central-dot ${waiting ? 'central-dot--soon' : ''}`} aria-hidden="true" />
          <span className="central-pendencies__text">
            <strong>{waiting ? `${waiting} ${waiting === 1 ? 'assinatura pendente' : 'assinaturas pendentes'}` : 'Sem assinaturas pendentes'}</strong>
            <small>Assinaturas</small>
          </span>
          {waiting > 0 && <Link className="central-open" href="/expedicoes/tarefas">Abrir</Link>}
        </li>}
    </ul>
  );
}

/** The most urgent expedition with its progress; the full list, board and calendar are in Gestão de Expedições. */
export function ExpeditionsWidget() {
  const { list, error } = useTaskData();
  if (error === 'forbidden') return <p className="central-note">Sem permissão para consultar expedições.</p>;
  if (error === 'failed' && !list) return <p className="central-note" role="alert">Não foi possível carregar as expedições.</p>;
  if (!list) return <LoadingState variant="lines" label="Carregando…" />;
  const group = list.groups.find((item) => item.expeditionId !== null);
  if (!group) return <><p className="central-note">Nenhuma expedição em andamento.</p><Link className="central-link" href="/expedicoes/tarefas">Abrir expedições</Link></>;
  return (
    <div className="central-expedition">
      <Ring value={group.progress} large />
      <div className="central-expedition__text">
        <p className="central-expedition__head"><strong>{group.title ?? 'Expedição'}</strong></p>
        <span className="central-expedition__bar" aria-hidden="true"><i style={{ width: `${group.progress}%` }} /></span>
        <small>
          {group.progress}% concluída · {group.total} {group.total === 1 ? 'tarefa' : 'tarefas'}
          {group.overdue > 0 ? ` · ${group.overdue} ${group.overdue === 1 ? 'atraso' : 'atrasos'}` : ''}
        </small>
      </div>
    </div>
  );
}

/** Frase calculada dos números do dia, sem texto fixo sobre pessoas. */
export function CentralInsight() {
  const { list, days } = useTaskData();
  if (!list) return null;
  const { overdue, dueToday, pendingConfirmation, mine } = list.quickCounts;
  const parts: string[] = [];
  parts.push(overdue === 0 ? 'Nenhuma tarefa vencida na unidade.' : `${overdue} ${overdue === 1 ? 'tarefa vencida' : 'tarefas vencidas'} na unidade.`);
  if (dueToday > 0) parts.push(`${dueToday} ${dueToday === 1 ? 'vence' : 'vencem'} hoje.`);
  if (pendingConfirmation > 0) parts.push(`${pendingConfirmation} ${pendingConfirmation === 1 ? 'atribuição aguarda' : 'atribuições aguardam'} confirmação.`);
  if (mine > 0) parts.push(`Você tem ${mine} ${mine === 1 ? 'tarefa aberta' : 'tarefas abertas'}.`);
  const change = weekChange(days, (day) => day.unit?.overdue ?? null);
  if (change !== null && change !== 0) parts.push(`As vencidas ${change > 0 ? 'subiram' : 'caíram'} ${Math.abs(change)} em 7 dias.`);
  return (
    <p className="analytics__insight" role="note">
      <Icon name="info" size={16} />
      {parts.join(' ')}
    </p>
  );
}
