'use client';

import type { AssignmentCandidate } from './assignment-candidate';

import type { LawAllocationCreationMode } from '@fokus/contracts';
import { personName } from './format';

export type AllocationChoice = { mode: LawAllocationCreationMode | 'manual'; assignee: string };

export const allocationLabels: Record<AllocationChoice['mode'], string> = {
  manual: 'Manual',
  rule: 'Pela regra da tarefa',
  lottery: 'Sorteio',
  self_claim: 'Auto-alocação (quem executar)',
};

export type AllocationFieldsProps = {
  name: string;
  legend: string;
  value: AllocationChoice;
  /** Null when the user cannot name the assignee: the manual option is not offered. */
  members: readonly AssignmentCandidate[] | null;
  error?: string;
  onChange: (value: AllocationChoice) => void;
};

export function AllocationFields({ name, legend, value, members, error, onChange }: AllocationFieldsProps) {
  const modes = (Object.keys(allocationLabels) as AllocationChoice['mode'][]).filter((mode) => mode !== 'manual' || members);
  const errorId = `${name}-error`;
  return (
    <fieldset className="panel-allocation" aria-describedby={error ? errorId : undefined}>
      <legend>{legend}</legend>
      {modes.map((mode) => (
        <label key={mode}>
          <input type="radio" name={name} value={mode} checked={value.mode === mode} onChange={() => onChange({ mode, assignee: '' })} />
          {allocationLabels[mode]}
        </label>
      ))}
      {value.mode === 'manual' && members && (
        <label>Pessoa responsável
          <select value={value.assignee} aria-invalid={error ? true : undefined} aria-describedby={error ? errorId : undefined}
            onChange={(event) => onChange({ mode: 'manual', assignee: event.target.value })}>
            <option value="">Escolher…</option>
            {members.map((member) => <option key={member.subject} value={member.subject}>{personName(member)}</option>)}
          </select>
        </label>
      )}
      {(value.mode === 'rule' || value.mode === 'lottery') && <p className="panel-note">A indicação aguarda a confirmação da chefia.</p>}
      {error && <span className="panel-error" id={errorId}>{error}</span>}
    </fieldset>
  );
}
