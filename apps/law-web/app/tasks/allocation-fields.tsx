'use client';

import type { AssignmentCandidate } from './assignment-candidate';
import {
  type AllocationChoice,
  allocationLabels,
  allocationPayload,
  allocationSummary,
} from './allocation-choice';
import { personName } from './format';
import { useAbsentToday, withAbsence } from './absent-today';
import './allocation-fields.css';

export type { AllocationChoice };
export { allocationLabels, allocationPayload, allocationSummary };

export type AllocationFieldsProps = {
  name: string;
  legend: string;
  value: AllocationChoice;
  /** Null when the user cannot name the assignee: directed manual allocation is not offered. */
  members: readonly AssignmentCandidate[] | null;
  /** Mostra o ajuste de autoalocação do cadastro da tarefa. */
  showSelfClaimPolicy?: boolean;
  error?: string;
  onChange: (value: AllocationChoice) => void;
};

export function AllocationFields({ name, legend, value, members, showSelfClaimPolicy = false, error, onChange }: AllocationFieldsProps) {
  const errorId = `${name}-error`;
  const directed = Boolean(members) && value.mode === 'manual';
  const absent = useAbsentToday();
  return (
    <fieldset className="panel-allocation" aria-describedby={error ? errorId : undefined}>
      <legend>{legend}</legend>
      <p className="panel-note">
        O sistema verifica primeiro se a tarefa tem regra de alocação; se não tiver, sorteia pelos critérios já estabelecidos.
        Se outro usuário executar a tarefa, ela é autoalocada para essa pessoa.
      </p>
      {members ? (
        <label className="panel-allocation__check">
          <input
            type="checkbox"
            checked={value.mode === 'manual'}
            onChange={(event) => onChange({
              ...value,
              mode: event.target.checked ? 'manual' : 'automatic',
              assignee: event.target.checked ? value.assignee : '',
            })}
          />
          Direcionar manualmente (somente chefia ou administrador)
        </label>
      ) : (
        <p className="panel-note">A alocação manual direcionada fica restrita à chefia e ao administrador.</p>
      )}
      {directed && members && (
        <label>Pessoa responsável
          <select
            value={value.assignee}
            aria-label="Pessoa responsável"
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? errorId : undefined}
            onChange={(event) => onChange({ ...value, mode: 'manual', assignee: event.target.value })}
          >
            <option value="">Escolher…</option>
            {members.map((member) => <option key={member.subject} value={member.subject}>{withAbsence(personName(member), member.subject, absent)}</option>)}
          </select>
        </label>
      )}
      {showSelfClaimPolicy && (
        <label className="panel-allocation__check">
          <input
            type="checkbox"
            checked={value.allowSelfClaimWhenAllocated}
            onChange={(event) => onChange({ ...value, allowSelfClaimWhenAllocated: event.target.checked })}
          />
          Permitir autoalocação se a tarefa já estiver alocada a outro usuário
        </label>
      )}
      {!showSelfClaimPolicy && (
        <p className="panel-note">A autoalocação ao executar permanece disponível quando a tarefa estiver sem responsável.</p>
      )}
      {error && <span className="panel-error" id={errorId}>{error}</span>}
    </fieldset>
  );
}
