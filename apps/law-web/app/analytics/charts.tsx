'use client';

import { tipProps } from '../hint-layer';
import type { LawAnalyticsCounts, LawAnalyticsReport, LawCentralHistoryDay } from '@fokus/contracts';
import { FloatingTip, type TipRect } from './floating-tip';
import { arcDash } from './arc-geometry';
import { PanelHeading } from '../gsap/panel-heading';
import { useDrawArcs, useDrawLine } from '../gsap/use-gsap';
import { KpiNumber } from '@fokus/ui';
import { useId, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import './charts.css';

export type Tone = 'overdue' | 'soon' | 'ok' | 'done';
export type Scope = 'all' | 'open';
export type Segment = { tone: Tone; label: string; value: number };

/** Cores de situação de prazo: papéis de status reservados (chart-tokens.css), sempre ao lado do nome. */
export const toneColor: Record<Tone, string> = {
  overdue: 'var(--law-chart-status-critical)', soon: 'var(--law-chart-status-warning)', ok: 'var(--law-chart-status-good)', done: 'var(--law-chart-status-done)',
};
export const stagger = (index: number): CSSProperties => ({ '--i': index } as CSSProperties);
const fmt = (n: number) => n.toLocaleString('pt-BR');
export const percent = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0);

/** Situação do prazo das tarefas de um grupo. Vencidas e "em breve" são subconjuntos das abertas. */
export function segmentsOf(counts: LawAnalyticsCounts, dueSoonDays: number, scope: Scope = 'all'): Segment[] {
  const open = counts.open;
  const list: Segment[] = [
    { tone: 'overdue', label: 'Vencidas', value: counts.overdue },
    { tone: 'soon', label: `Em até ${dueSoonDays} dias`, value: counts.dueSoon },
    { tone: 'ok', label: 'No prazo', value: Math.max(0, open - counts.overdue - counts.dueSoon) },
  ];
  if (scope === 'all') list.push({ tone: 'done', label: 'Concluídas', value: Math.max(0, counts.total - open) });
  return list;
}

/** Número animado do módulo (NumberFlow via @fokus/ui), com o valor real em texto acessível. */
export function Count({ value }: { value: number }) {
  return <KpiNumber value={value} className="analytics__count" />;
}

export function Pills<T extends string>({ label, value, options, onChange }: {
  label: string; value: T; options: { id: T; name: string }[]; onChange: (next: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className="analytics__pills">
      {options.map((option) => (
        <button type="button" key={option.id} aria-pressed={value === option.id} onClick={() => onChange(option.id)}>{option.name}</button>
      ))}
    </div>
  );
}

export function CardHead({ id, title, subtitle, children }: { id: string; title: string; subtitle: string; children?: ReactNode }) {
  return (
    <header className="analytics__head">
      <div>
        <PanelHeading id={id} text={title} />
        <p className="analytics__sub">{subtitle}</p>
      </div>
      {children && <div className="analytics__head-actions">{children}</div>}
    </header>
  );
}

export function Legend({ items }: { items: { tone: Tone; label: string; value?: number }[] }) {
  return (
    <ul className="analytics__legend">
      {items.map((item) => (
        <li key={item.tone}>
          <i style={{ background: toneColor[item.tone] }} aria-hidden="true" />{item.label}
          {item.value !== undefined && <b>{fmt(item.value)}</b>}
        </li>
      ))}
    </ul>
  );
}

/** Anel de progresso pequeno: a parte das abertas que ainda está no prazo. */
export function Ring({ value, large }: { value: number; large?: boolean }) {
  const ref = useRef<SVGSVGElement>(null);
  useDrawArcs(ref);
  const size = large ? 56 : 24;
  const tone = value >= 80 ? toneColor.ok : value >= 50 ? toneColor.soon : toneColor.overdue;
  const shown = Math.max(0, Math.min(100, value));
  return (
    <svg ref={ref} className="analytics__ring" viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
      <circle cx="12" cy="12" r="9" className="analytics__ring-track" />
      <circle cx="12" cy="12" r="9" className="analytics__ring-fill" style={{ stroke: tone }}
        strokeDasharray={arcDash(9, 0, shown).strokeDasharray} transform="rotate(-90 12 12)" data-arc-start="0" data-arc-end={shown} />
    </svg>
  );
}

/** Mede a coluna (ou o elemento) que recebeu foco ou passagem, para o tooltip flutuar sobre ela. */
function tipFor(key: string, element: HTMLElement) {
  return { key, measure: () => element.getBoundingClientRect() as TipRect };
}

/** Colunas empilhadas por situação, com legenda, destaque do maior grupo e tooltip em foco ou passagem. */
export function StackedColumns({ report, scope, count }: { report: LawAnalyticsReport; scope: Scope; count: (value: number) => ReactNode }) {
  const [active, setActive] = useState<{ key: string; measure: () => TipRect | null } | null>(null);
  const rows = report.groups.map((group) => {
    const segments = group.counts ? segmentsOf(group.counts, report.dueSoonDays, scope) : null;
    return { group, segments, total: segments ? segments.reduce((sum, s) => sum + s.value, 0) : 0 };
  });
  const largest = Math.max(1, ...rows.map((row) => row.total));
  const peak = rows.reduce((best, row) => (row.total > best.total ? row : best), rows[0]);
  const legend = (['overdue', 'soon', 'ok', 'done'] as Tone[])
    .filter((tone) => scope === 'all' || tone !== 'done')
    .map((tone) => {
      const first = rows.find((row) => row.segments)?.segments?.find((s) => s.tone === tone);
      const sum = rows.reduce((acc, row) => acc + (row.segments?.find((s) => s.tone === tone)?.value ?? 0), 0);
      return { tone, label: first?.label ?? '', value: sum };
    });
  return (
    <div className="analytics__chart">
      <Legend items={legend} />
      <ul className="analytics__columns">
        {rows.map(({ group, segments, total }, index) => (
          <li key={group.key} style={stagger(index)} tabIndex={0}
            onMouseEnter={(event) => setActive(tipFor(group.key, event.currentTarget))} onMouseLeave={() => setActive((c) => (c?.key === group.key ? null : c))}
            onFocus={(event) => setActive(tipFor(group.key, event.currentTarget))} onBlur={() => setActive((c) => (c?.key === group.key ? null : c))}
            aria-label={segments ? `${group.label}: ${segments.map((s) => `${s.label} ${s.value}`).join(', ')}` : `${group.label}: oculto, menos de ${report.minimumGroupSize} tarefas`}>
            <span className={peak === rows[index] && total > 0 ? 'analytics__column-value analytics__column-value--peak' : 'analytics__column-value'}>
              {segments ? count(total) : '—'}
            </span>
            <span className="analytics__column-track" {...tipProps(segments ? undefined : `Menos de ${report.minimumGroupSize} tarefas (oculto)`)}>
              {segments && (
                <span className="analytics__stack" style={{ height: `${Math.max(4, (total / largest) * 100)}%` }}>
                  {segments.filter((s) => s.value > 0).map((s) => (
                    <span key={s.tone} className="analytics__seg" style={{ flexGrow: s.value, background: toneColor[s.tone] }} />
                  ))}
                </span>
              )}
            </span>
            <span className="analytics__column-label">{group.label}</span>
            {segments && active?.key === group.key && (
              <FloatingTip measure={active.measure} width={190}>
                <b>{group.label}</b>
                {segments.map((s) => <span key={s.tone}><i style={{ background: toneColor[s.tone] }} />{s.label}<em>{fmt(s.value)}</em></span>)}
              </FloatingTip>
            )}
            {!segments && <span className="analytics__sr">Menos de {report.minimumGroupSize} tarefas (oculto)</span>}
          </li>
        ))}
      </ul>
      <p className="analytics__note">Altura proporcional ao maior grupo. Grupos com menos de {report.minimumGroupSize} tarefas ficam ocultos.</p>
    </div>
  );
}

const DONUT_R = 54;

/** Rosca com a proporção de cada situação; o centro mostra a parte que importa e troca ao apontar um trecho. */
export function Donut({ counts, dueSoonDays, scope }: { counts: LawAnalyticsCounts; dueSoonDays: number; scope: Scope }) {
  const [hot, setHot] = useState<Tone | null>(null);
  const ref = useRef<SVGSVGElement>(null);
  useDrawArcs(ref);
  const segments = segmentsOf(counts, dueSoonDays, scope);
  const whole = segments.reduce((sum, s) => sum + s.value, 0);
  const lead = segments.find((s) => s.tone === (scope === 'all' ? 'done' : 'ok'))!;
  const shown = hot ? segments.find((s) => s.tone === hot)! : lead;
  let offset = 0;
  return (
    <div className="analytics__donut-wrap">
      <div className="analytics__donut-box">
      <svg ref={ref} className="analytics__donut" viewBox="0 0 140 140" role="img"
        aria-label={`${segments.map((s) => `${s.label} ${percent(s.value, whole)}%`).join(', ')}`}>
        <circle cx="70" cy="70" r={DONUT_R} className="analytics__donut-track" />
        {whole > 0 && segments.filter((s) => s.value > 0).map((s) => {
          const share = (s.value / whole) * 100;
          const start = offset;
          offset += share;
          // 0,8% a menos em cada arco: a fresta entre um trecho e outro.
          const drawn = Math.max(0, share - 0.8);
          const dash = arcDash(DONUT_R, start, drawn);
          return (
            <circle key={s.tone} cx="70" cy="70" r={DONUT_R} className={hot && hot !== s.tone ? 'analytics__arc analytics__arc--dim' : 'analytics__arc'}
              style={{ stroke: toneColor[s.tone] }} strokeDasharray={dash.strokeDasharray} strokeDashoffset={dash.strokeDashoffset}
              data-arc-start={start} data-arc-end={start + drawn}
              transform="rotate(-90 70 70)" tabIndex={0} aria-label={`${s.label}: ${fmt(s.value)}`}
              onMouseEnter={() => setHot(s.tone)} onMouseLeave={() => setHot(null)} onFocus={() => setHot(s.tone)} onBlur={() => setHot(null)} />
          );
        })}
      </svg>
      <div className="analytics__donut-center" aria-hidden="true">
        <span className="analytics__donut-num">{whole > 0 ? `${percent(shown.value, whole)}%` : '—'}</span>
        <span className="analytics__donut-lab">{shown.label.toLowerCase()}</span>
      </div>
      </div>
      <ul className="analytics__donut-list">
        {segments.map((s) => (
          <li key={s.tone} onMouseEnter={() => setHot(s.tone)} onMouseLeave={() => setHot(null)}>
            <i style={{ background: toneColor[s.tone] }} aria-hidden="true" />
            <span>{s.label}</span>
            <b>{fmt(s.value)}</b>
            <em>{percent(s.value, whole)}%</em>
          </li>
        ))}
      </ul>
    </div>
  );
}

type Point = { day: string; value: number | null };

function dayLabel(day: string): string {
  const [, month, date] = day.split('-');
  return `${date}/${month}`;
}

const W = 640;
const H = 210;
const PAD = { left: 34, right: 10, top: 12, bottom: 26 };

/** Linha das vencidas no período, com o período anterior tracejado, grade, tooltip e leitura por teclado. */
export function Trend({ days, range }: { days: LawCentralHistoryDay[]; range: 14 | 30 }) {
  const uid = useId();
  const [cursor, setCursor] = useState<number | null>(null);
  const plotRef = useRef<HTMLDivElement>(null);
  const lineRef = useRef<SVGPathElement>(null);
  // Desenha de novo ao trocar o período ou ao chegar um dia novo (antes do retorno antecipado: regra dos hooks).
  useDrawLine(lineRef, `${range}:${days.length}:${days.at(-1)?.day ?? ''}`);
  const all: Point[] = days.map((d) => ({ day: d.day, value: d.unit ? d.unit.overdue : null }));
  const current = all.slice(-range);
  const previous = all.slice(-range * 2, -range);
  const filled = current.filter((p) => p.value !== null);
  if (filled.length < 2) {
    return <p className="analytics__note">Ainda há poucos dias gravados. O retrato diário da unidade é feito às 00:05 e a linha aparece com pelo menos dois dias.</p>;
  }
  const values = [...current, ...previous].map((p) => p.value).filter((v): v is number => v !== null);
  const top = Math.max(2, Math.ceil(Math.max(...values) * 1.2));
  const innerW = W - PAD.left - PAD.right;
  const innerH = H - PAD.top - PAD.bottom;
  const x = (i: number) => PAD.left + (current.length === 1 ? 0 : (i / (current.length - 1)) * innerW);
  const y = (v: number) => PAD.top + innerH - (v / top) * innerH;
  const offset = current.length - previous.length;
  const path = (points: Point[], shift: number) => points.map((p, i) => (p.value === null ? null : `${x(i + shift)},${y(p.value)}`))
    .reduce<string[]>((acc, point, i, arr) => { if (point) acc.push(`${i > 0 && arr[i - 1] ? 'L' : 'M'}${point}`); return acc; }, []).join(' ');
  const area = (() => {
    const runs: string[] = [];
    let run: { i: number; v: number }[] = [];
    const flush = () => {
      if (run.length > 1) runs.push(`M${x(run[0].i)},${y(0)} ${run.map((r) => `L${x(r.i)},${y(r.v)}`).join(' ')} L${x(run[run.length - 1].i)},${y(0)} Z`);
      run = [];
    };
    current.forEach((p, i) => { if (p.value === null) flush(); else run.push({ i, v: p.value }); });
    flush();
    return runs.join(' ');
  })();
  const last = [...current].reverse().find((p) => p.value !== null)!;
  const lastIndex = current.indexOf(last);
  const compare = previous[lastIndex - offset]?.value ?? null;
  const delta = compare === null ? null : (last.value as number) - compare;
  const shownIndex = cursor ?? lastIndex;
  const shown = current[shownIndex];
  const shownPrev = previous[shownIndex - offset]?.value ?? null;
  const ticks = [0, Math.round(top / 2), top];

  function move(event: PointerEvent<SVGSVGElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    const ratio = (event.clientX - box.left) / box.width;
    const index = Math.round(((ratio * W - PAD.left) / innerW) * (current.length - 1));
    setCursor(Math.max(0, Math.min(current.length - 1, index)));
  }
  function key(event: KeyboardEvent<SVGSVGElement>) {
    if (event.key === 'ArrowLeft') { event.preventDefault(); setCursor(Math.max(0, shownIndex - 1)); }
    if (event.key === 'ArrowRight') { event.preventDefault(); setCursor(Math.min(current.length - 1, shownIndex + 1)); }
    if (event.key === 'Escape') setCursor(null);
  }

  return (
    <div className="analytics__trend">
      <dl className="analytics__trend-stats">
        <div><dt>Vencidas em {dayLabel(last.day)}</dt><dd>{fmt(last.value as number)}</dd></div>
        <div><dt>{compare === null ? 'Período anterior' : `Em ${dayLabel(previous[lastIndex - offset].day)}`}</dt><dd>{compare === null ? '—' : fmt(compare)}</dd></div>
        <div><dt>Variação</dt>
          <dd className={delta === null ? undefined : delta > 0 ? 'analytics__delta analytics__delta--up' : delta < 0 ? 'analytics__delta analytics__delta--down' : 'analytics__delta'}>
            {delta === null ? '—' : `${delta > 0 ? '+' : delta < 0 ? '−' : ''}${fmt(Math.abs(delta))}`}
          </dd>
        </div>
      </dl>
      <ul className="analytics__legend">
        <li><i className="analytics__line-sample" style={{ background: 'var(--law-chart-line)' }} aria-hidden="true" />Vencidas</li>
        <li><i className="analytics__line-sample analytics__line-sample--dash" aria-hidden="true" />Período anterior</li>
      </ul>
      <div className="analytics__plot" ref={plotRef}>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" tabIndex={0} onPointerMove={move} onPointerLeave={() => setCursor(null)} onKeyDown={key} onBlur={() => setCursor(null)}
          aria-label={`Vencidas por dia nos últimos ${range} dias. Use as setas para ler cada dia.`}>
          <defs>
            <linearGradient id={`${uid}-fill`} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" style={{ stopColor: 'var(--law-chart-line)' }} stopOpacity=".22" />
              <stop offset="1" style={{ stopColor: 'var(--law-chart-line)' }} stopOpacity="0" />
            </linearGradient>
          </defs>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={PAD.left} x2={W - PAD.right} y1={y(t)} y2={y(t)} className="analytics__grid" />
              <text x={PAD.left - 6} y={y(t) + 4} textAnchor="end" className="analytics__axis">{t}</text>
            </g>
          ))}
          <path d={area} fill={`url(#${uid}-fill)`} className="analytics__area" />
          {previous.length > 1 && <path d={path(previous, offset)} className="analytics__line analytics__line--prev" pathLength="1" />}
          <path ref={lineRef} d={path(current, 0)} className="analytics__line" />
          {[0, Math.floor((current.length - 1) / 2), current.length - 1].map((i) => (
            <text key={i} x={x(i)} y={H - 6} textAnchor={i === 0 ? 'start' : i === current.length - 1 ? 'end' : 'middle'} className="analytics__axis">{dayLabel(current[i].day)}</text>
          ))}
          {cursor !== null && shown.value !== null && (
            <g>
              <line x1={x(shownIndex)} x2={x(shownIndex)} y1={PAD.top} y2={H - PAD.bottom} className="analytics__cursor" />
              <circle cx={x(shownIndex)} cy={y(shown.value)} r="4.5" className="analytics__dot" />
              {shownPrev !== null && <circle cx={x(shownIndex)} cy={y(shownPrev)} r="3.5" className="analytics__dot analytics__dot--prev" />}
            </g>
          )}
        </svg>
        {cursor !== null && (
          <FloatingTip width={190} measure={() => {
            const svg = plotRef.current?.querySelector('svg');
            if (!svg) return null;
            const box = svg.getBoundingClientRect();
            const px = box.left + (x(shownIndex) / W) * box.width;
            const py = box.top + ((shown.value === null ? 0 : y(shown.value)) / H) * box.height;
            return { top: py, bottom: py, left: px, right: px };
          }}>
            <b>{dayLabel(shown.day)}</b>
            <span><i style={{ background: 'var(--law-chart-line)' }} />Vencidas<em>{shown.value === null ? '—' : fmt(shown.value)}</em></span>
            <span><i className="analytics__line-sample--dash-dot" />Período anterior<em>{shownPrev === null ? '—' : fmt(shownPrev)}</em></span>
          </FloatingTip>
        )}
        <p className="analytics__sr" aria-live="polite">{cursor !== null ? `${dayLabel(shown.day)}: ${shown.value ?? 'sem registro'} vencidas` : ''}</p>
      </div>
    </div>
  );
}
