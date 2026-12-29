'use client';

import { LAW_PENALTY_MAX_DAYS, lawPenaltyDays, lawPenaltyParts } from '@fokus/contracts';
import { useState } from 'react';

/** Pena em anos, meses e dias, no ano de 360 dias e no mês de 30. Zero é o mesmo que não informada. */
export function PenaltyField({ legend, value, onChange }: { legend: string; value: number | null; onChange: (value: number | null) => void }) {
  const [parts, setParts] = useState(() => { const { years, months, days } = lawPenaltyParts(value ?? 0); return value === null ? { years: '', months: '', days: '' } : { years: String(years), months: String(months), days: String(days) }; });
  const type = (field: keyof typeof parts, text: string) => {
    const next = { ...parts, [field]: text };
    setParts(next);
    const total = lawPenaltyDays({ years: Number(next.years) || 0, months: Number(next.months) || 0, days: Number(next.days) || 0 });
    onChange(total > 0 ? Math.min(total, LAW_PENALTY_MAX_DAYS) : null);
  };
  return (
    <fieldset><legend>{legend}</legend>
      <div className="pd-charge-penalty">
        {([['years', 'Anos', 40], ['months', 'Meses', 11], ['days', 'Dias', 29]] as const).map(([field, label, max]) => (
          <label key={field}>{label}<input type="number" inputMode="numeric" min={0} max={max} step={1} value={parts[field]} onChange={(event) => type(field, event.target.value)} /></label>
        ))}
      </div>
    </fieldset>
  );
}
