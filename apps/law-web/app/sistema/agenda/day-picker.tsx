'use client';

import { Dialog } from '@fokus/ui';
import { useState } from 'react';
import { addDays, formatCivilDay, monthStart, weekdayOf } from '../../../lib/dates';

const weekdays = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

/** Calendário para telas de toque: o dia que não pode ser escolhido aparece apagado e não responde ao toque. */
export function DayPicker({ title, value, opensOn, earliest, today, allowed, onPick, onClear, onClose }: {
  title: string; value: string; opensOn: string; earliest: string; today: string; allowed: (day: string) => boolean;
  onPick: (day: string) => void; onClear?: () => void; onClose: () => void;
}) {
  const [month, setMonth] = useState(monthStart(value || opensOn));
  const next = monthStart(month, 1);
  const days: string[] = [];
  for (let day = month; day < next; day = addDays(day, 1)) days.push(day);
  const previous = monthStart(month, -1);
  // Voltar só até onde ainda há dia permitido (na edição, o que já estava gravado pode estar meses atrás).
  const canGoBack = month > monthStart(earliest);
  return (
    <Dialog placement="center" className="ag-picker law-panel" aria-label={title} dismissOnBackdrop onDismiss={onClose}>
      <div className="ag-picker-head">
        <button type="button" aria-label="Mês anterior" disabled={!canGoBack} onClick={() => setMonth(previous)}>‹</button>
        <h2 aria-live="polite">{formatCivilDay(month, { month: 'long', year: 'numeric' })}</h2>
        <button type="button" aria-label="Próximo mês" onClick={() => setMonth(next)}>›</button>
      </div>
      <div className="ag-picker-grid">
        {weekdays.map((name) => <span key={name} className="ag-picker-weekday" aria-hidden="true">{name}</span>)}
        {days.map((day, index) => <button key={day} type="button" disabled={!allowed(day)} aria-pressed={day === value} aria-current={day === today ? 'date' : undefined}
          aria-label={formatCivilDay(day, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
          style={index === 0 ? { gridColumnStart: weekdayOf(day) + 1 } : undefined} onClick={() => onPick(day)}>{Number(day.slice(8))}</button>)}
      </div>
      <div className="permissions-form-actions">
        {onClear && value && <button type="button" className="fs-btn act-clear" onClick={onClear}>Limpar</button>}
        <button type="button" className="fs-btn act-cancel" onClick={onClose}>Cancelar</button>
      </div>
    </Dialog>
  );
}
