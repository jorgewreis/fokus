'use client';

import { PanelHeading } from '../gsap/panel-heading';
import { tipProps } from '../hint-layer';
import type { LawProcessSummary, LawProcessSummaryCount } from '@fokus/contracts';
import Link from 'next/link';
import { useState } from 'react';
import { KpiTile } from '@fokus/ui';
import { percent, stagger } from '../analytics/chart-basics';
import { plural } from '../tasks/format';
import { acervoHrefForKpi, type ProcessKpiKind } from './processes-kpi-links';
import './processes-overview.css';

const NO_SITUATION = 'Sem situação';
const NO_CLASS = 'Classe não informada';
/** Situações por tamanho: um matiz, do mais escuro (maior) ao mais claro. */
const SITUATION_SHADES = ['var(--law-chart-seq-purple-4)', 'var(--law-chart-seq-purple-3)', 'var(--law-chart-seq-purple-2)', 'var(--law-chart-seq-purple-1)'];
/** Classes: identidade, não situação. Antes usava vermelho, amarelo e verde, que são as cores de prazo; agora os três
 *  primeiros tons categóricos, que se distinguem par a par também para daltonismo. */
const CLASS_COLORS = ['var(--law-chart-cat-1)', 'var(--law-chart-cat-2)', 'var(--law-chart-cat-3)'];

type Slice = { label: string; value: number; color: string };

/** Mantém as `top` maiores contagens do servidor e junta o restante do total em "Outras". */
function topWithRest(counts: readonly LawProcessSummaryCount[], total: number, top: number, empty: string): { label: string; value: number }[] {
  const shown = counts.slice(0, top).map((count) => ({ label: count.label ?? empty, value: count.value }));
  const rest = total - shown.reduce((sum, item) => sum + item.value, 0);
  return rest > 0 ? [...shown, { label: 'Outras', value: rest }] : shown;
}

/** Fatias e indicadores do painel a partir do resumo calculado no servidor (REI-700). */
export function overviewOf(summary: LawProcessSummary) {
  const situations = topWithRest(summary.situations, summary.total, 5, NO_SITUATION).map((slice, index): Slice => ({
    ...slice, color: slice.label === NO_SITUATION || slice.label === 'Outras' ? 'var(--law-chart-neutral)' : SITUATION_SHADES[Math.min(index, SITUATION_SHADES.length - 1)]!,
  }));
  const classes = topWithRest(summary.classes, summary.total, 3, NO_CLASS).map((slice, index): Slice => ({ ...slice, color: slice.label === NO_CLASS || slice.label === 'Outras' ? 'var(--law-chart-neutral)' : CLASS_COLORS[index] ?? 'var(--law-chart-neutral)' }));
  return { total: summary.total, withNews: summary.withNews, noSituation: summary.noSituation, restricted: summary.restricted, recent: summary.recent, situations, classes };
}

/** Frase de leitura calculada do resumo: o que merece atenção primeiro. */
export function insightOf(overview: ReturnType<typeof overviewOf>): string {
  const parts: string[] = [];
  if (overview.withNews > 0) parts.push(`${plural(overview.withNews, 'processo tem', 'processos têm')} movimentação nova desde a última visita`);
  if (overview.noSituation > 0) parts.push(`${plural(overview.noSituation, 'processo está', 'processos estão')} sem situação`);
  if (overview.restricted > 0) parts.push(`${plural(overview.restricted, 'é restrito', 'são restritos')} e ${overview.restricted === 1 ? 'não recebe' : 'não recebem'} consulta externa`);
  if (parts.length === 0) return 'Nenhum processo pede atenção agora: todos têm situação e nenhum traz novidade não vista.';
  return `${parts.join('; ')}. Comece pelos que têm novidade.`;
}

export function ProcessesOverview({ summary }: { summary: LawProcessSummary }) {
  const overview = overviewOf(summary);
  const kpis: Array<{ kind: ProcessKpiKind; title: string; value: number; unit: string; alert?: boolean }> = [
    { kind: 'total', title: 'Processos cadastrados', value: overview.total, unit: overview.recent > 0 ? `+${overview.recent} no mês` : 'na unidade' },
    { kind: 'withNews', title: 'Com novidade', value: overview.withNews, unit: 'não vistos', alert: overview.withNews > 0 },
    { kind: 'noSituation', title: 'Sem situação', value: overview.noSituation, unit: 'a consultar' },
    { kind: 'restricted', title: 'Restritos', value: overview.restricted, unit: 'sem consulta externa' },
  ];
  return (
    <div className="processes-overview">
      <div className="processes-kpis">
        {kpis.map((card, index) => (
          <Link
            key={card.title}
            href={acervoHrefForKpi(card.kind)}
            className="processes-kpi-link"
            aria-label={`${card.title}: ${card.value}. Abrir no acervo`}
          >
            <KpiTile title={card.title} value={card.value} unit={card.unit} alert={card.alert} index={index} />
          </Link>
        ))}
      </div>
      <p className="analytics__insight processes-insight" role="status">{insightOf(overview)}</p>
      <div className="processes-charts">
        <SituationBars slices={overview.situations} total={overview.total} index={4} />
        <ClassDonut slices={overview.classes} total={overview.total} index={5} />
      </div>
    </div>
  );
}

function CardTitle({ id, title, subtitle }: { id: string; title: string; subtitle: string }) {
  return <header className="processes-card__head"><div><PanelHeading id={id} text={title} /><p>{subtitle}</p></div></header>;
}

function SituationBars({ slices, total, index }: { slices: Slice[]; total: number; index: number }) {
  const max = Math.max(1, ...slices.map((slice) => slice.value));
  return (
    <section className="processes-card law-glass" style={stagger(index)} aria-labelledby="processes-situation-title">
      <CardTitle id="processes-situation-title" title="Situação dos processos" subtitle="Quantidade por situação atual" />
      <ul className="processes-bars">
        {slices.map((slice) => (
          <li key={slice.label} {...tipProps(`${slice.label}: ${slice.value} (${percent(slice.value, total)}%)`)}>
            <span>{slice.label}</span>
            <span className="processes-bars__track"><i style={{ width: `${(slice.value / max) * 100}%`, background: slice.color }} /></span>
            <b>{slice.value}</b>
          </li>
        ))}
      </ul>
    </section>
  );
}

const R = 52;

function ClassDonut({ slices, total, index }: { slices: Slice[]; total: number; index: number }) {
  const [hot, setHot] = useState<string | null>(null);
  let offset = 0;
  const lead = slices[0];
  const shown = slices.find((slice) => slice.label === hot) ?? lead;
  return (
    <section className="processes-card law-glass" style={stagger(index)} aria-labelledby="processes-class-title">
      <CardTitle id="processes-class-title" title="Classes mais frequentes" subtitle={`Sobre os ${total.toLocaleString('pt-BR')} processos`} />
      <div className="processes-donut">
        <div className="processes-donut__box">
          <svg viewBox="0 0 140 140" role="img" aria-label={slices.map((slice) => `${slice.label} ${percent(slice.value, total)}%`).join(', ')}>
            <circle cx="70" cy="70" r={R} className="processes-donut__track" />
            {total > 0 && slices.map((slice) => {
              const share = (slice.value / total) * 100;
              const start = offset;
              offset += share;
              return (
                <circle key={slice.label} cx="70" cy="70" r={R} pathLength="100" style={{ stroke: slice.color }} tabIndex={0}
                  className={hot && hot !== slice.label ? 'processes-donut__arc processes-donut__arc--dim' : 'processes-donut__arc'}
                  strokeDasharray={`${Math.max(0, share - 0.8)} ${100 - Math.max(0, share - 0.8)}`} strokeDashoffset={-start} transform="rotate(-90 70 70)"
                  aria-label={`${slice.label}: ${slice.value}`}
                  onMouseEnter={() => setHot(slice.label)} onMouseLeave={() => setHot(null)} onFocus={() => setHot(slice.label)} onBlur={() => setHot(null)} />
              );
            })}
          </svg>
          <div className="processes-donut__center" aria-hidden="true">
            <span>{total > 0 && shown ? `${percent(shown.value, total)}%` : '—'}</span>
            <small>{shown ? shown.label.toLowerCase() : ''}</small>
          </div>
        </div>
        <ul className="processes-donut__legend">
          {slices.map((slice) => (
            <li key={slice.label} onMouseEnter={() => setHot(slice.label)} onMouseLeave={() => setHot(null)}>
              <i style={{ background: slice.color }} aria-hidden="true" />{slice.label}<b>{percent(slice.value, total)}%</b>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
