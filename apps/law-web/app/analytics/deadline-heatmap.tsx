'use client';

import { Group } from '@visx/group';
import { scaleBand } from '@visx/scale';
import { LoadingState } from '@fokus/ui';
import { useId, useState } from 'react';
import { useCentralDeadlines, type CentralDeadlineDay } from '../central/use-central-deadlines';
import { WEEKDAYS, cellLabel, dayMonth, heatCells, heatSteps, heatTone, plural, type HeatCell } from './heatmap-model';
import { ChartExportMenu } from './chart-export-menu';
import { CardHead, stagger } from './charts';
import './heatmap.css';

const CELL = 26;
const GAP = 2;
const LEFT = 34;
const TOP = 20;


/**
 * Mapa de prazos dos últimos dias: uma coluna por semana, uma linha por dia da semana, o tom pela quantidade de
 * prazos. Um ponto vermelho marca os dias que passaram com tarefa ainda aberta. Cada dia recebe foco e diz em
 * texto o que mostra; a tabela ao lado traz os mesmos números para quem não lê a cor.
 */
export function DeadlineHeatmap({ days, labelledBy }: { days: CentralDeadlineDay[]; labelledBy: string }) {
  const [hot, setHot] = useState<HeatCell | null>(null);
  const [table, setTable] = useState(false);
  const tableId = useId();
  const cells = heatCells(days);
  const weeks = Math.max(1, ...cells.map((cell) => cell.week + 1));
  const max = Math.max(0, ...cells.map((cell) => cell.due));
  const width = LEFT + weeks * CELL;
  const height = TOP + WEEKDAYS.length * CELL;
  const x = scaleBand<number>({ domain: Array.from({ length: weeks }, (_, index) => index), range: [0, weeks * CELL], paddingInner: GAP / CELL });
  const y = scaleBand<number>({ domain: WEEKDAYS.map((_, index) => index), range: [0, WEEKDAYS.length * CELL], paddingInner: GAP / CELL });
  const tone = heatTone(max);
  const total = cells.reduce((sum, cell) => sum + cell.due, 0);
  const late = cells.filter((cell) => cell.past && cell.open > 0).length;
  const steps = heatSteps(max);

  return (
    <div className="heatmap">
      <div className="heatmap__plot">
        <svg viewBox={`0 0 ${width} ${height}`} width={width} height={height} role="group" aria-labelledby={labelledBy}
          aria-describedby={`${tableId}-sum`} className="heatmap__svg">
          <Group left={LEFT} top={0}>
            {cells.filter((cell) => cell.weekday === 0).map((cell) => (
              <text key={cell.day} x={(x(cell.week) ?? 0) + x.bandwidth() / 2} y={12} className="heatmap__axis" textAnchor="middle">{dayMonth(cell.day)}</text>
            ))}
          </Group>
          <Group top={TOP}>
            {WEEKDAYS.map((name, index) => (
              <text key={name} x={LEFT - 6} y={(y(index) ?? 0) + y.bandwidth() / 2} dy="0.35em" textAnchor="end" className="heatmap__axis">{name}</text>
            ))}
            <Group left={LEFT}>
              {cells.map((cell) => {
                const cx = x(cell.week) ?? 0;
                const cy = y(cell.weekday) ?? 0;
                const size = x.bandwidth();
                return (
                  <g key={cell.day} className={hot && hot.day !== cell.day ? 'heatmap__cell heatmap__cell--dim' : 'heatmap__cell'}
                    tabIndex={0} role="img" aria-label={cellLabel(cell)}
                    onMouseEnter={() => setHot(cell)} onMouseLeave={() => setHot(null)} onFocus={() => setHot(cell)} onBlur={() => setHot(null)}>
                    <rect x={cx} y={cy} width={size} height={y.bandwidth()} rx={4}
                      style={{ fill: cell.due === 0 ? 'var(--law-chart-track)' : tone(cell.due) }} />
                    {cell.past && cell.open > 0 && <circle cx={cx + size - 6} cy={cy + 6} r={3.5} className="heatmap__late" />}
                  </g>
                );
              })}
            </Group>
          </Group>
        </svg>
        <p className="heatmap__readout" aria-hidden="true">{hot ? cellLabel(hot) : 'Aponte ou foque um dia para ver os números.'}</p>
      </div>
      <div className="heatmap__side">
        <p id={`${tableId}-sum`} className="heatmap__summary">
          {plural(total, 'prazo', 'prazos')} em {plural(cells.length, 'dia', 'dias')}; {late === 0 ? 'nenhum dia passou com tarefa aberta' : `${plural(late, 'dia passou', 'dias passaram')} com tarefa ainda aberta`}.
        </p>
        <ul className="analytics__legend heatmap__legend" aria-label="Legenda do mapa de prazos">
          <li><i className="heatmap__empty-sample" style={{ background: 'var(--law-chart-track)' }} aria-hidden="true" />Sem prazo</li>
          {steps.map((step) => <li key={step.label}><i style={{ background: step.color }} aria-hidden="true" />{step.label} {step.label === '1' ? 'prazo' : 'prazos'}</li>)}
          <li><i className="heatmap__late-sample" style={{ background: 'var(--law-chart-status-critical)' }} aria-hidden="true" />Prazo passou com tarefa aberta</li>
        </ul>
        <button type="button" className="fs-btn act-step heatmap__toggle" aria-expanded={table} aria-controls={tableId} onClick={() => setTable((open) => !open)}>
          {table ? 'Ocultar tabela' : 'Ver em tabela'}
        </button>
      </div>
      {table && (
        <table id={tableId} className="analytics__table heatmap__table">
          <caption className="analytics__sr">Prazos por dia</caption>
          <thead><tr><th scope="col">Dia</th><th scope="col">Prazos</th><th scope="col">Ainda abertas</th></tr></thead>
          <tbody>
            {[...cells].reverse().map((cell) => (
              <tr key={cell.day}><th scope="row">{WEEKDAYS[cell.weekday]}, {dayMonth(cell.day)}</th><td>{cell.due}</td><td>{cell.open}</td></tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

const MAP_DAYS = 31;
const MAP_TITLE = 'Mapa de prazos';

/** Cartão do mapa de prazos nos Relatórios. Lê os últimos 31 dias da Central, ao vivo, e não depende do período de criação. */
export function DeadlineMapCard({ spaceId, index }: { spaceId: string; index: number }) {
  const { days, failed } = useCentralDeadlines(`/workspaces/${encodeURIComponent(spaceId)}`, MAP_DAYS);
  const head = 'analytics-deadline-map';
  return (
    <section className="analytics__card law-glass fs-card analytics__card--heatmap" style={stagger(index)} aria-labelledby={head}>
      <CardHead id={head} title={MAP_TITLE} subtitle={`Tarefas com prazo em cada dia dos últimos ${MAP_DAYS} dias, hoje incluído`}>
        {days && <ChartExportMenu title={MAP_TITLE} />}
      </CardHead>
      {days ? <DeadlineHeatmap days={days} labelledBy={head} />
        : failed ? <p className="analytics__note" role="alert">Não foi possível carregar o mapa de prazos.</p>
          : <LoadingState variant="lines" count={4} label="Carregando o mapa de prazos…" />}
    </section>
  );
}
