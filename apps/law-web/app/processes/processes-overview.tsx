'use client';

import { tipProps } from '../hint-layer';
import type { LawProcessListItem } from '@fokus/contracts';
import { useState } from 'react';
import { Count, percent, stagger } from '../analytics/charts';
import { plural } from '../tasks/format';

const NO_SITUATION = 'Sem situação';
const NO_CLASS = 'Classe não informada';
const SITUATION_SHADES = ['#3B1F5C', '#6B4A91', '#9C84BA', '#C7B9D9'];
const CLASS_COLORS = ['#B0463A', '#D9A62E', '#5F6D1A', '#B7BE7E'];
const DAY = 24 * 60 * 60 * 1000;

type Slice = { label: string; value: number; color: string };

/** Agrupa por rótulo, ordena do maior para o menor e junta o que passa de `top` em "Outras". */
function tally(labels: string[], top: number): { label: string; value: number }[] {
  const counts = new Map<string, number>();
  for (const label of labels) counts.set(label, (counts.get(label) ?? 0) + 1);
  const ordered = [...counts].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value || a.label.localeCompare(b.label, 'pt-BR'));
  if (ordered.length <= top) return ordered;
  const rest = ordered.slice(top).reduce((sum, item) => sum + item.value, 0);
  return [...ordered.slice(0, top), { label: 'Outras', value: rest }];
}

export function overviewOf(items: LawProcessListItem[], now = Date.now()) {
  const withNews = items.filter((item) => item.hasNews).length;
  const noSituation = items.filter((item) => !item.situation).length;
  const restricted = items.filter((item) => item.confidentialityLevel >= 2).length;
  const recent = items.filter((item) => now - new Date(item.createdAt).getTime() <= 30 * DAY).length;
  const situations = tally(items.map((item) => item.situation?.text ?? NO_SITUATION), 5).map((slice, index): Slice => ({
    ...slice, color: slice.label === NO_SITUATION ? '#B7BE7E' : slice.label === 'Outras' ? '#E6E3EA' : SITUATION_SHADES[Math.min(index, SITUATION_SHADES.length - 1)]!,
  }));
  const classes = tally(items.map((item) => item.className ?? NO_CLASS), 3).map((slice, index): Slice => ({ ...slice, color: CLASS_COLORS[index] ?? '#B7BE7E' }));
  return { total: items.length, withNews, noSituation, restricted, recent, situations, classes };
}

/** Frase de leitura calculada da lista: o que merece atenção primeiro. */
export function insightOf(overview: ReturnType<typeof overviewOf>): string {
  const parts: string[] = [];
  if (overview.withNews > 0) parts.push(`${plural(overview.withNews, 'processo tem', 'processos têm')} movimentação nova desde a última visita`);
  if (overview.noSituation > 0) parts.push(`${plural(overview.noSituation, 'processo está', 'processos estão')} sem situação`);
  if (overview.restricted > 0) parts.push(`${plural(overview.restricted, 'é restrito', 'são restritos')} e ${overview.restricted === 1 ? 'não recebe' : 'não recebem'} consulta externa`);
  if (parts.length === 0) return 'Nenhum processo pede atenção agora: todos têm situação e nenhum traz novidade não vista.';
  return `${parts.join('; ')}. Comece pelos que têm novidade.`;
}

export function ProcessesOverview({ items }: { items: LawProcessListItem[] }) {
  const overview = overviewOf(items);
  const kpis = [
    { title: 'Processos cadastrados', value: overview.total, unit: overview.recent > 0 ? `+${overview.recent} no mês` : 'na unidade' },
    { title: 'Com novidade', value: overview.withNews, unit: 'não vistos', alert: overview.withNews > 0 },
    { title: 'Sem situação', value: overview.noSituation, unit: 'a consultar' },
    { title: 'Restritos', value: overview.restricted, unit: 'sem consulta externa' },
  ];
  return (
    <div className="processes-overview">
      <div className="processes-kpis">
        {kpis.map((card, index) => (
          <article key={card.title} className="processes-kpi" style={stagger(index)}>
            <h2>{card.title}</h2>
            <p className={card.alert ? 'processes-kpi__num processes-kpi__num--alert' : 'processes-kpi__num'}><Count value={card.value} /><span className="processes-kpi__unit">{card.unit}</span></p>
          </article>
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
  return <header className="processes-card__head"><div><h2 id={id}>{title}</h2><p>{subtitle}</p></div></header>;
}

function SituationBars({ slices, total, index }: { slices: Slice[]; total: number; index: number }) {
  const max = Math.max(1, ...slices.map((slice) => slice.value));
  return (
    <section className="processes-card" style={stagger(index)} aria-labelledby="processes-situation-title">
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
    <section className="processes-card" style={stagger(index)} aria-labelledby="processes-class-title">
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
                <circle key={slice.label} cx="70" cy="70" r={R} pathLength="100" stroke={slice.color} tabIndex={0}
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
