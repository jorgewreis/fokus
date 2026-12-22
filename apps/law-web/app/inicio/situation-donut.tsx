'use client';

import { useRef } from 'react';
import { arcDash, circumference } from '../analytics/arc-geometry';
import { useDrawArcs } from '../gsap/use-gsap';
import type { SituationSlice } from './home-block-model';

const SIZE = 150;
/** Furo de 54% do diâmetro: o anel ocupa o resto. */
const THICKNESS = (SIZE * (1 - 0.54)) / 2;
const RADIUS = (SIZE - THICKNESS) / 2;
const GAP = (3 / circumference(RADIUS)) * 100;

/** Rosca de anel grosso com a legenda ao lado; nome e percentual ficam sempre à vista, sem depender da cor. */
export function SituationDonut({ slices, total }: { slices: readonly SituationSlice[]; total: number }) {
  const ref = useRef<SVGSVGElement>(null);
  useDrawArcs(ref);
  const whole = slices.reduce((sum, item) => sum + item.value, 0);
  const middle = SIZE / 2;
  const starts = slices.map((_, index) => slices.slice(0, index).reduce((sum, item) => sum + (item.value / whole) * 100, 0));
  return (
    <div className="home-donut">
      <div className="home-donut__ring">
        <svg ref={ref} viewBox={`0 0 ${SIZE} ${SIZE}`} aria-hidden="true">
          {slices.map((item, index) => {
            const start = starts[index]!;
            const share = (item.value / whole) * 100;
            // Uma situação só fecha o anel; uma fatia menor que a fresta ainda aparece, bem fina.
            const drawn = slices.length === 1 ? 100 : Math.max(share - GAP, Math.min(share, 0.4));
            const dash = arcDash(RADIUS, start, drawn);
            return (
              <circle key={item.label} data-tone={item.tone} cx={middle} cy={middle} r={RADIUS} fill="none" strokeWidth={THICKNESS} transform={`rotate(-90 ${middle} ${middle})`}
                strokeDasharray={dash.strokeDasharray} strokeDashoffset={dash.strokeDashoffset} data-arc-start={start} data-arc-end={start + drawn} />
            );
          })}
        </svg>
        <p><strong>{total.toLocaleString('pt-BR')}</strong><span>{total === 1 ? 'processo' : 'processos'}</span></p>
      </div>
      <ul>
        {slices.map((item) => (
          <li key={item.label}><i data-tone={item.tone} aria-hidden="true" /><span data-tip={`${item.label}: ${item.value.toLocaleString('pt-BR')}`}>{item.label}</span><b>{item.percent === 0 ? '<1' : item.percent}%</b></li>
        ))}
      </ul>
    </div>
  );
}
