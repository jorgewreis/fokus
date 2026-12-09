'use client';

import { useState } from 'react';
import { Legend, stagger, toneColor, type Tone } from '../analytics/charts';
import { FloatingTip, type TipRect } from '../analytics/floating-tip';
import type { CentralDeadlineDay } from './use-central-deadlines';

function label(day: string): string {
  return `${day.slice(8, 10)}/${day.slice(5, 7)}`;
}

type Part = { tone: Tone; label: string; value: number };

/** Cada dia em três partes: abertas que já venceram, abertas que ainda vencem e concluídas. */
function partsOf(entry: CentralDeadlineDay, today: string, scope: 'all' | 'open'): Part[] {
  const late = entry.day < today;
  const parts: Part[] = [
    { tone: 'overdue', label: 'Vencidas', value: late ? entry.open : 0 },
    { tone: 'ok', label: 'Em aberto no prazo', value: late ? 0 : entry.open },
  ];
  if (scope === 'all') parts.push({ tone: 'done', label: 'Concluídas', value: Math.max(0, entry.due - entry.open) });
  return parts;
}

function tipFor(key: string, element: HTMLElement) {
  return { key, measure: () => element.getBoundingClientRect() as TipRect };
}

/**
 * Barras empilhadas dos prazos dos últimos dias: cada coluna é um dia, e a altura acompanha quantas tarefas
 * tinham prazo nele, em relação ao dia mais cheio. "Vencidas" são as abertas com prazo antes de hoje;
 * "concluídas" são as que já saíram do fluxo. Passar ou focar uma coluna mostra o detalhe do dia.
 */
export function DeadlinesChart({ days, scope }: { days: CentralDeadlineDay[]; scope: 'all' | 'open' }) {
  const [active, setActive] = useState<{ key: string; measure: () => TipRect | null } | null>(null);
  if (!days.length) return null;
  const today = days[days.length - 1].day;
  const rows = days.map((entry) => {
    const parts = partsOf(entry, today, scope);
    return { entry, parts, total: parts.reduce((sum, part) => sum + part.value, 0) };
  });
  const max = Math.max(1, ...rows.map((row) => row.total));
  const peak = rows.reduce((best, row) => (row.total > best.total ? row : best), rows[0]);
  const totals = (['overdue', 'ok', 'done'] as Tone[]).filter((tone) => scope === 'all' || tone !== 'done').map((tone) => ({
    tone,
    label: tone === 'overdue' ? 'Vencidas' : tone === 'ok' ? 'Em aberto no prazo' : 'Concluídas',
    value: rows.reduce((sum, row) => sum + (row.parts.find((part) => part.tone === tone)?.value ?? 0), 0),
  }));
  return (
    <figure className="deadlines-chart">
      <Legend items={totals} />
      <ol className="deadlines-chart__bars">
        {rows.map(({ entry, parts, total }, index) => (
          <li key={entry.day} style={stagger(index)} tabIndex={0}
            onMouseEnter={(event) => setActive(tipFor(entry.day, event.currentTarget))} onMouseLeave={() => setActive((current) => (current?.key === entry.day ? null : current))}
            onFocus={(event) => setActive(tipFor(entry.day, event.currentTarget))} onBlur={() => setActive((current) => (current?.key === entry.day ? null : current))}
            aria-label={`${label(entry.day)}: ${entry.due} ${entry.due === 1 ? 'tarefa' : 'tarefas'}, ${entry.open} em aberto`}>
            <span className={peak === rows[index] && total > 0 ? 'deadlines-chart__value deadlines-chart__value--peak' : 'deadlines-chart__value'}>{total > 0 ? total : ''}</span>
            <span className="deadlines-chart__track">
              <span className="analytics__stack" style={{ height: `${(total / max) * 100}%` }}>
                {parts.filter((part) => part.value > 0).map((part) => (
                  <span key={part.tone} className="analytics__seg" style={{ flexGrow: part.value, background: toneColor[part.tone] }} />
                ))}
              </span>
            </span>
            <span className="deadlines-chart__day">{index % 2 === 0 ? label(entry.day) : ''}</span>
            {active?.key === entry.day && (
              <FloatingTip measure={active.measure} width={190}>
                <b>{label(entry.day)}</b>
                {parts.map((part) => <span key={part.tone}><i style={{ background: toneColor[part.tone] }} />{part.label}<em>{part.value}</em></span>)}
              </FloatingTip>
            )}
          </li>
        ))}
      </ol>
      <p className="deadlines-chart__summary">{label(days[0].day)} a {label(today)}. Altura proporcional ao dia mais cheio.</p>
    </figure>
  );
}
