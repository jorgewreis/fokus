'use client';

import { Field } from '@fokus/ui';
import { AnimatePresence } from 'motion/react';
import { useRef, useState, useSyncExternalStore, type RefObject } from 'react';
import { todayInCourt } from '../../../lib/dates';
import { DayPicker } from './day-picker';
import { dayAllowed, periodProblem, withStart, type Period } from './period';

const later = (left: string, right: string) => (left > right ? left : right);

const coarse = '(pointer: coarse)';
const subscribe = (changed: () => void) => {
  const query = window.matchMedia(coarse);
  query.addEventListener('change', changed);
  return () => query.removeEventListener('change', changed);
};
const useTouch = () => useSyncExternalStore(subscribe, () => window.matchMedia(coarse).matches, () => false);

type Options = { kept?: Period; endRequired?: boolean };

/** O período de um formulário: `check` diz se pode enviar e, se não, mostra o que falta e leva o foco ao campo. */
export function usePeriod(initial: Period, { kept, endRequired = false }: Options = {}) {
  const [period, setPeriod] = useState(initial);
  const [asked, setAsked] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const missing: Partial<Period> | null = !period.startsOn ? { startsOn: 'Escolha a data de início.' } : endRequired && !period.endsOn ? { endsOn: 'Escolha a data de fim.' } : null;
  function check() {
    const problem = missing ?? periodProblem(period, todayInCourt(), kept);
    if (!problem) return true;
    setAsked(true);
    box.current?.querySelectorAll('input')[problem.startsOn ? 0 : 1]?.focus();
    return false;
  }
  return { period, check, fields: { value: period, kept, endRequired, missing: asked ? missing : null, box, onChange: setPeriod } };
}

/**
 * Início e fim de um evento ou afastamento. O computador respeita o `min` do campo e já apaga os dias anteriores; o seletor do iPhone
 * o ignora, então em tela de toque o campo abre o nosso calendário. Data digitada no teclado ainda pode ser inválida: o erro é dito aqui.
 */
export function PeriodFields({ value, kept, endRequired, missing, box, onChange }: {
  value: Period; kept?: Period; endRequired: boolean; missing: Partial<Period> | null; box: RefObject<HTMLDivElement | null>; onChange: (next: Period) => void;
}) {
  const today = todayInCourt();
  const touch = useTouch();
  const [picking, setPicking] = useState<keyof Period | null>(null);
  const problem = missing ?? periodProblem(value, today, kept);
  const least = (stored?: string) => (stored && stored < today ? stored : today);
  const earliest = { startsOn: least(kept?.startsOn), endsOn: later(value.startsOn, least(kept?.endsOn)) };
  // `readOnly` impede o seletor do próprio aparelho; o campo continua com o foco e abre pelo toque, pelo Enter ou pelo espaço.
  const opens = (field: keyof Period) => (touch ? {
    readOnly: true, 'aria-haspopup': 'dialog' as const, onClick: () => setPicking(field),
    onKeyDown: (event: React.KeyboardEvent) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setPicking(field); } },
  } : {});
  const pick = (day: string) => {
    onChange(picking === 'startsOn' ? withStart(value, day) : { ...value, endsOn: day });
    setPicking(null);
  };
  return (
    <div className="ag-dates" ref={box}>
      <Field className="permissions-field" label="Início" announceError error={problem?.startsOn}>{(control) => <input {...control} type="date" required value={value.startsOn} min={earliest.startsOn} onChange={(changed) => onChange({ ...value, startsOn: changed.target.value })} {...opens('startsOn')} />}</Field>
      <Field className="permissions-field" label="Fim" announceError error={problem?.endsOn}>{(control) => <input {...control} type="date" required={endRequired} value={value.endsOn} min={earliest.endsOn} onChange={(changed) => onChange({ ...value, endsOn: changed.target.value })} {...opens('endsOn')} />}</Field>
      <AnimatePresence>
        {picking && <DayPicker key={picking} title={picking === 'startsOn' ? 'Escolher o início' : 'Escolher o fim'} value={value[picking]} today={today}
          opensOn={picking === 'endsOn' ? later(value.startsOn, today) : today} earliest={earliest[picking]} allowed={(day) => dayAllowed(picking, day, value, today, kept)} onPick={pick}
          onClear={picking === 'endsOn' && !endRequired ? () => pick('') : undefined} onClose={() => setPicking(null)} />}
      </AnimatePresence>
    </div>
  );
}
