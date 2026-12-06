'use client';

import type { LawCentralWidgetId } from '@fokus/contracts';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { useNotifications } from '../tasks/use-notifications';
import { useSignatures } from '../tasks/use-signatures';
import { useTaskList } from '../tasks/use-task-list';
import { CENTRAL_WIDGET_TITLES } from './grid-layout';

/** The card around every widget. Its header is the only drag handle, so the content keeps its own clicks and scrolling. */
export function WidgetCard({ id, children }: { id: LawCentralWidgetId; children: ReactNode }) {
  return (
    <article className="central-widget" aria-labelledby={`central-${id}`}>
      <header className="central-widget__handle">
        <h2 id={`central-${id}`}>{CENTRAL_WIDGET_TITLES[id]}</h2>
      </header>
      <div className="central-widget__body">{children}</div>
    </article>
  );
}

type WidgetProps = { base: string };

function Count({ label, value }: { label: string; value: number }) {
  return <div className="central-count"><dt>{label}</dt><dd>{value}</dd></div>;
}

/** Quick counts of the tasks the user can see, read from the same listing as the Gestão de Expedições page. */
export function TasksWidget({ base }: WidgetProps) {
  const { list, error } = useTaskList(`${base}/tasks?pageSize=1`);
  if (error === 'forbidden') return <p className="central-note">Sem permissão para consultar tarefas.</p>;
  if (error === 'failed' && !list) return <p className="central-note" role="alert">Não foi possível carregar as tarefas.</p>;
  if (!list) return <p className="central-note" role="status">Carregando…</p>;
  const counts = list.quickCounts;
  return (
    <>
      <dl className="central-counts">
        <Count label="Minhas" value={counts.mine} />
        <Count label="Vencidas" value={counts.overdue} />
        <Count label="Vencem hoje" value={counts.dueToday} />
        <Count label="Aguardando confirmação" value={counts.pendingConfirmation} />
      </dl>
      <Link className="central-link" href="/tasks">Abrir Gestão de Expedições</Link>
    </>
  );
}

/** Signatures waiting for the user. */
export function SignaturesWidget({ base }: WidgetProps) {
  const { items, failed } = useSignatures(base, null);
  if (failed && !items) return <p className="central-note" role="alert">Não foi possível carregar as assinaturas.</p>;
  if (!items) return <p className="central-note" role="status">Carregando…</p>;
  if (!items.length) return <p className="central-note">Nenhuma assinatura pendente.</p>;
  return (
    <>
      <p className="central-figure"><strong>{items.length}</strong> {items.length === 1 ? 'assinatura aguardando' : 'assinaturas aguardando'} você.</p>
      <Link className="central-link" href="/tasks">Revisar em Gestão de Expedições</Link>
    </>
  );
}

/** Notices of the user, with the number not yet read. */
export function NotificationsWidget({ base }: WidgetProps) {
  const { list, failed } = useNotifications(base, null);
  if (failed && !list) return <p className="central-note" role="alert">Não foi possível carregar os avisos.</p>;
  if (!list) return <p className="central-note" role="status">Carregando…</p>;
  if (!list.items.length) return <p className="central-note">Nenhum aviso.</p>;
  return (
    <>
      <p className="central-figure"><strong>{list.unread}</strong> {list.unread === 1 ? 'aviso não lido' : 'avisos não lidos'}.</p>
      <Link className="central-link" href="/tasks">Ver avisos</Link>
    </>
  );
}

/** Entry point to the expeditions, which have their own list, board and calendar. */
export function ExpeditionsWidget() {
  return (
    <>
      <p className="central-note">Expedições, quadro e calendário de prazos ficam na Gestão de Expedições.</p>
      <Link className="central-link" href="/tasks">Abrir expedições</Link>
    </>
  );
}
