'use client';

import { useRef } from 'react';
import { arcDash } from '../analytics/arc-geometry';
import { PanelHeading } from '../gsap/panel-heading';
import { useDrawArcs } from '../gsap/use-gsap';
import type { LawTaskListGroup, LawTaskListRow } from '@fokus/contracts';
import { formatCourtDate } from '../../lib/dates';
import { Count, percent, stagger } from '../analytics/chart-basics';
import { plural } from './format';
import { overviewScope } from './overview-scope';
import { deadlinesSummary, expeditionTypes } from './overview-types';
import './overview-panel.css';

type Props = { groups: readonly LawTaskListGroup[]; rows: readonly LawTaskListRow[]; total: number; shown?: number };

const situationColors = { overdue: 'var(--law-chart-status-critical)', soon: 'var(--law-chart-status-warning)', ok: 'var(--law-chart-status-good)' };

/** Painel da Gestão de Expedições: indicadores, resumo dos prazos e gráficos calculados das expedições da consulta. */
export function ExpeditionsOverview({ groups, rows, total, shown = total }: Props) {
  const donutRef = useRef<SVGSVGElement>(null);
  useDrawArcs(donutRef);
  const scope = overviewScope(total, shown);
  const expeditions = groups.filter((group) => group.expeditionId !== null);
  const overdue = groups.reduce((sum, group) => sum + group.overdue, 0);
  const dueToday = groups.reduce((sum, group) => sum + group.dueToday, 0);
  const onTrack = Math.max(0, scope.base - overdue - dueToday);
  const lateExpeditions = expeditions.filter((group) => group.overdue > 0).length;
  const overduePct = percent(overdue, scope.base);
  const onTrackPct = scope.base === 0 ? 0 : Math.max(0, 100 - overduePct - percent(dueToday, scope.base));
  const types = expeditionTypes(groups, rows);

  return (
    <section className="ov-panel" aria-label="Resumo das expedições">
      <div className="ov-kpis">
        <article className="ov-card law-glass ov-kpi" style={stagger(0)}>
          <span>Expedições</span>
          <strong><Count value={expeditions.length} /></strong>
          <small>{lateExpeditions} com tarefa vencida</small>
        </article>
        <article className="ov-card law-glass ov-kpi" style={stagger(1)}>
          <span>Tarefas na consulta</span>
          <strong><Count value={total} /></strong>
          <small>avulsas e de expedição</small>
        </article>
        <article className="ov-card law-glass ov-kpi ov-kpi--danger" style={stagger(2)}>
          <span>Vencidas</span>
          <strong><Count value={overdue} /></strong>
          <small>{overduePct}% das tarefas</small>
        </article>
        <article className="ov-card law-glass ov-kpi ov-kpi--soon" style={stagger(3)}>
          <span>Vencendo hoje</span>
          <strong><Count value={dueToday} /></strong>
          <small>prazo termina hoje</small>
        </article>
      </div>

      {scope.note && <p className="ov-scope">{scope.note}</p>}

      <p className="ov-insight" role="note" style={stagger(4)}>
        {deadlinesSummary(overdue, dueToday, lateExpeditions)}
      </p>

      <div className="ov-charts">
        <article className="ov-card law-glass" style={stagger(5)} aria-labelledby="ov-progress-title">
          <header className="ov-card__head"><div><PanelHeading id="ov-progress-title" text="Andamento por tipo de expedição" /><p>Etapas concluídas, na média das abertas</p></div></header>
          {types.length === 0
            ? <p className="ov-empty">Nenhuma expedição nesta consulta.</p>
            : <ul className="ov-bars">
                {types.map((type) => (
                  <li key={type.title}>
                    <span className="ov-bars__label">{type.title}
                      <small>{plural(type.count, 'aberta', 'abertas')}{type.nextDueAt ? ` · ${type.late > 0 ? 'venceu' : 'vence'} em ${formatCourtDate(type.nextDueAt)}` : ''}</small></span>
                    <span className="ov-bars__track" aria-hidden="true">
                      <span className={`ov-bars__fill${type.late > 0 ? ' is-late' : ''}`} style={{ width: `${Math.min(100, type.progress)}%` }} />
                    </span>
                    <b>{type.progress}%</b>
                  </li>
                ))}
              </ul>}
        </article>

        <article className="ov-card law-glass ov-situation" style={stagger(6)} aria-labelledby="ov-situation-title">
          <header className="ov-card__head"><div><PanelHeading id="ov-situation-title" text="Situação dos prazos" /><p>{scope.partial ? `Sobre ${scope.base} de ${total} tarefas desta consulta` : `Sobre ${total} tarefas desta consulta`}</p></div></header>
          <div className="ov-donut">
            <div className="ov-donut__chart">
              <svg ref={donutRef} viewBox="0 0 42 42" width="132" height="132" role="img" aria-label={`${onTrackPct}% das tarefas no prazo`}>
                <circle cx="21" cy="21" r="15.9155" className="ov-donut__track" />
                {(() => {
                  // Sem tarefas na base, a rosca fica só no trilho: antes o "no prazo" ocupava 100% e pintava o anel de verde.
                  const parts = scope.base === 0 ? [] : [
                    { color: situationColors.overdue, value: percent(overdue, scope.base) },
                    { color: situationColors.soon, value: percent(dueToday, scope.base) },
                    { color: situationColors.ok, value: Math.max(0, 100 - percent(overdue, scope.base) - percent(dueToday, scope.base)) },
                  ];
                  let offset = 0;
                  return parts.filter((part) => part.value > 0).map((part) => {
                    // Raio de circunferência 100: o percentual é o próprio comprimento do traço.
                    const dash = arcDash(15.9155, offset, part.value);
                    const node = (
                      <circle key={part.color} cx="21" cy="21" r="15.9155" fill="none" style={{ stroke: part.color }}
                        strokeWidth="4" strokeDasharray={dash.strokeDasharray} strokeDashoffset={dash.strokeDashoffset}
                        data-arc-start={offset} data-arc-end={offset + part.value}
                        transform="rotate(-90 21 21)" className="ov-donut__segment" />
                    );
                    offset += part.value;
                    return node;
                  });
                })()}
              </svg>
              <strong className="ov-donut__value" aria-hidden="true">{onTrackPct}%<small>no prazo</small></strong>
            </div>
            <ul className="ov-legend">
              <li><i style={{ background: situationColors.overdue }} aria-hidden="true" />Vencidas<b>{overdue}</b></li>
              <li><i style={{ background: situationColors.soon }} aria-hidden="true" />Vencem hoje<b>{dueToday}</b></li>
              <li><i style={{ background: situationColors.ok }} aria-hidden="true" />No prazo<b>{onTrack}</b></li>
            </ul>
          </div>
        </article>
      </div>
    </section>
  );
}
