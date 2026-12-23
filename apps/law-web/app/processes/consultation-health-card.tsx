'use client';

import type { LawConsultationHealth } from '@fokus/contracts';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { lawQuery } from '../../lib/law-query';
import { formatCourtMoment } from '../../lib/dates';
import { PanelHeading } from '../gsap/panel-heading';
import { useLawSession } from '../session-context';
import { consultationHealthInsight } from './consultation-health-model';
import './processes-overview.css';

const ROWS: Array<{ key: 'pending' | 'running' | 'failed'; label: string; color: string }> = [
  { key: 'pending', label: 'Na fila', color: 'var(--law-chart-seq-purple-2)' },
  { key: 'running', label: 'Em execução', color: 'var(--law-chart-cat-1)' },
  { key: 'failed', label: 'Esgotadas', color: 'var(--law-chart-cat-3)' },
];

/**
 * Card no painel de Processos (REI-853): pendências e falhas da fila DataJud/DJEN, com atalho para Integrações
 * quando o perfil administra a unidade.
 */
export function ConsultationHealthCard() {
  const { authorization } = useLawSession();
  const canManage = Boolean(authorization?.permissions.includes('unit.policies.manage'));
  const query = useQuery({
    ...lawQuery<LawConsultationHealth>('/processes/consultation-health'),
    refetchInterval: 60_000,
  });

  if (query.isPending || query.isError || !query.data) return null;
  const health = query.data;
  const max = Math.max(1, health.pending, health.running, health.failed);

  return (
    <section className="processes-card law-glass processes-consultation-health" aria-labelledby="processes-consultation-health-title">
      <header className="processes-card__head">
        <div>
          <PanelHeading id="processes-consultation-health-title" text="Consultas externas" />
          <p>Fila do DataJud e do DJEN na unidade</p>
        </div>
      </header>
      <p className="analytics__insight processes-insight" role="status">{consultationHealthInsight(health)}</p>
      <ul className="processes-bars">
        {ROWS.map((row) => {
          const value = health[row.key];
          return (
            <li key={row.key}>
              <span>{row.label}</span>
              <span className="processes-bars__track"><i style={{ width: `${(value / max) * 100}%`, background: row.color }} /></span>
              <b>{value}</b>
            </li>
          );
        })}
      </ul>
      {health.oldestPendingAt && (
        <p className="processes-consultation-health__next">Próxima da fila: {formatCourtMoment(health.oldestPendingAt)}.</p>
      )}
      {canManage && (
        <p className="processes-consultation-health__link">
          <Link href="/sistema/integracoes" className="fs-btn act-open">Abrir Integrações</Link>
        </p>
      )}
    </section>
  );
}
