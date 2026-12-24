'use client';

import { smoothPath } from '@fokus/ui';
import { useId, useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import { formatCivilDay } from '../../lib/dates';
import { FloatingTip } from '../analytics/floating-tip';
import { useDrawLine } from '../gsap/use-gsap';
import { axisTop, spread } from './home-block-model';
import type { SeriesDay } from './home-indicator-model';

const PAD = { left: 40, right: 10, top: 8, bottom: 26 };
const count = (value: number) => value.toLocaleString('pt-BR');
const dayMonth = (day: string) => formatCivilDay(day, { day: '2-digit', month: '2-digit' });

/** Desenha na medida real do cartão (e não numa escala fixa), para o texto do eixo não encolher em tela estreita. */
export function MovementChart({ days }: { days: readonly SeriesDay[] }) {
  const uid = useId();
  const host = useRef<HTMLDivElement>(null);
  const line = useRef<SVGPathElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [cursor, setCursor] = useState<number | null>(null);
  useLayoutEffect(() => {
    const element = host.current;
    if (!element) return;
    const observer = new ResizeObserver(() => setSize({ width: element.clientWidth, height: element.clientHeight }));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  useDrawLine(line, `${days.length}:${days.at(-1)?.day ?? ''}:${size.width > 0}`);

  const { width, height } = size;
  const known = days.flatMap((item, index) => (item.value === null ? [] : [{ index, day: item.day, value: item.value }]));
  const top = axisTop(Math.max(0, ...known.map((item) => item.value)));
  const right = width - PAD.right;
  const floor = height - PAD.bottom;
  const x = (index: number) => PAD.left + (index / Math.max(1, days.length - 1)) * (right - PAD.left);
  const y = (value: number) => floor - (value / top) * (floor - PAD.top);
  // Dia sem registro interrompe a curva em vez de virar zero.
  const runs: (readonly [number, number])[][] = [];
  known.forEach((item, position) => {
    if (position === 0 || known[position - 1]!.index !== item.index - 1) runs.push([]);
    runs.at(-1)!.push([x(item.index), y(item.value)]);
  });
  const curve = runs.map(smoothPath).join(' ');
  const area = runs.filter((run) => run.length > 1).map((run) => `${smoothPath(run)} L${run.at(-1)![0]} ${floor} L${run[0]![0]} ${floor} Z`).join(' ');
  const last = known.at(-1);
  const shown = known.find((item) => item.index === cursor) ?? null;
  const total = known.reduce((sum, item) => sum + item.value, 0);

  function move(event: PointerEvent<SVGSVGElement>) {
    const at = event.clientX - event.currentTarget.getBoundingClientRect().left;
    setCursor(Math.max(0, Math.min(days.length - 1, Math.round(((at - PAD.left) / (right - PAD.left)) * (days.length - 1)))));
  }

  return (
    <div className="home-flow" ref={host}>
      {width > 0 && last && (
        <svg width={width} height={height} role="img" onPointerMove={move} onPointerLeave={() => setCursor(null)}
          aria-label={`Andamentos por dia, de ${dayMonth(days[0]!.day)} a ${dayMonth(days.at(-1)!.day)}: ${count(total)} no período, ${count(last.value)} em ${dayMonth(last.day)}`}>
          <defs>
            {/* Em coordenadas do desenho: numa série toda igual a linha não tem altura, e o gradiente relativo sumiria. */}
            <linearGradient id={`${uid}-flow`} gradientUnits="userSpaceOnUse" x1={PAD.left} x2={right} y1="0" y2="0">
              <stop offset="0" stopColor="var(--home-flow-1)" /><stop offset=".5" stopColor="var(--home-flow-2)" /><stop offset="1" stopColor="var(--home-flow-3)" />
            </linearGradient>
            <linearGradient id={`${uid}-fade`} gradientUnits="userSpaceOnUse" x1="0" x2="0" y1={PAD.top} y2={floor}>
              <stop offset="0" stopColor="var(--home-mask)" stopOpacity="var(--home-flow-fill)" /><stop offset="1" stopColor="var(--home-mask)" stopOpacity=".04" />
            </linearGradient>
            <mask id={`${uid}-mask`} maskUnits="userSpaceOnUse" x="0" y="0" width={width} height={height}><rect width={width} height={height} fill={`url(#${uid}-fade)`} /></mask>
          </defs>
          {[0, 1, 2, 3, 4, 5].map((step) => {
            const value = (top / 5) * step;
            return <g key={step}><line x1={PAD.left} x2={right} y1={y(value)} y2={y(value)} /><text x={PAD.left - 10} y={y(value) + 4} textAnchor="end">{count(value)}</text></g>;
          })}
          {spread(days.length, 5).map((index) => (
            <g key={index}>
              <line x1={x(index)} x2={x(index)} y1={PAD.top} y2={floor} />
              <text x={x(index)} y={height - 8} textAnchor={index === 0 ? 'start' : index === days.length - 1 ? 'end' : 'middle'}>{dayMonth(days[index]!.day)}</text>
            </g>
          ))}
          <path d={area} fill={`url(#${uid}-flow)`} mask={`url(#${uid}-mask)`} />
          <path ref={line} d={curve} fill="none" stroke={`url(#${uid}-flow)`} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx={x((shown ?? last).index)} cy={y((shown ?? last).value)} r="5" />
        </svg>
      )}
      {shown && (
        <FloatingTip width={150} measure={() => {
          const box = host.current?.getBoundingClientRect();
          if (!box) return null;
          const [left, at] = [box.left + x(shown.index), box.top + y(shown.value)];
          return { top: at, bottom: at, left, right: left };
        }}>
          <b>{dayMonth(shown.day)}</b><span>Andamentos<em>{count(shown.value)}</em></span>
        </FloatingTip>
      )}
      <table className="visually-hidden">
        <caption>Andamentos por dia</caption>
        <thead><tr><th scope="col">Dia</th><th scope="col">Andamentos</th></tr></thead>
        <tbody>{days.map((item) => <tr key={item.day}><th scope="row">{dayMonth(item.day)}</th><td>{item.value === null ? 'Sem registro' : count(item.value)}</td></tr>)}</tbody>
      </table>
    </div>
  );
}
