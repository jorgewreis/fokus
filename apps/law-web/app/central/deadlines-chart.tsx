'use client';

import type { CentralDeadlineDay } from './use-central-deadlines';

function label(day: string): string {
  return `${day.slice(8, 10)}/${day.slice(5, 7)}`;
}

/**
 * Barras dos prazos dos últimos dias: cada coluna é um dia, e a altura do preenchimento acompanha
 * quantas tarefas tinham prazo nele, em relação ao dia mais cheio. O rótulo aparece de dois em dois dias.
 * "Vencidas" são as abertas com prazo antes de hoje; "concluídas" são as que já saíram do fluxo.
 */
export function DeadlinesChart({ days }: { days: CentralDeadlineDay[] }) {
  if (!days.length) return null;
  const max = Math.max(1, ...days.map((entry) => entry.due));
  const today = days[days.length - 1].day;
  const overdue = days.filter((entry) => entry.day < today).reduce((sum, entry) => sum + entry.open, 0);
  const done = days.reduce((sum, entry) => sum + (entry.due - entry.open), 0);
  return (
    <figure className="deadlines-chart">
      <figcaption>Prazos dos últimos {days.length} dias</figcaption>
      <ol className="deadlines-chart__bars">
        {days.map((entry, index) => (
          <li key={entry.day} title={`${label(entry.day)}: ${entry.due} ${entry.due === 1 ? 'tarefa' : 'tarefas'}, ${entry.open} em aberto`}>
            <span className="deadlines-chart__track">
              <span className="deadlines-chart__fill" style={{ height: `${(entry.due / max) * 100}%` }} />
            </span>
            <span className="deadlines-chart__day">{index % 2 === 0 ? label(entry.day) : ''}</span>
          </li>
        ))}
      </ol>
      <p className="deadlines-chart__summary">
        {label(days[0].day)} a {label(today)} · {overdue} {overdue === 1 ? 'vencida' : 'vencidas'}, {done} {done === 1 ? 'concluída' : 'concluídas'}
      </p>
    </figure>
  );
}
