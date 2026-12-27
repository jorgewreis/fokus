'use client';

import { Field } from '@fokus/ui';
import { todayInCourt } from '../../../lib/dates';
import { periodProblem, type Period } from './period';

const later = (left: string, right: string) => (left > right ? left : right);

/**
 * Início e fim de um evento ou afastamento. O `min` do campo só ajuda onde o seletor de data o respeita, e o do iPhone deixa escolher
 * qualquer dia: por isso o erro é dito aqui, assim que a data é escolhida, e o formulário não envia enquanto ele existir.
 */
export function PeriodFields({ value, kept, endRequired = false, onChange }: { value: Period; kept?: Period; endRequired?: boolean; onChange: (next: Period) => void }) {
  const today = todayInCourt();
  const problem = periodProblem(value, today, kept);
  const least = (stored?: string) => (stored && stored < today ? stored : today);
  return (
    <div className="ag-dates">
      <Field className="permissions-field" label="Início" announceError error={problem?.startsOn}>{(control) => <input {...control} type="date" required value={value.startsOn} min={least(kept?.startsOn)} onChange={(changed) => onChange({ ...value, startsOn: changed.target.value })} />}</Field>
      <Field className="permissions-field" label="Fim" announceError error={problem?.endsOn}>{(control) => <input {...control} type="date" required={endRequired} value={value.endsOn} min={later(value.startsOn, least(kept?.endsOn))} onChange={(changed) => onChange({ ...value, endsOn: changed.target.value })} />}</Field>
    </div>
  );
}
