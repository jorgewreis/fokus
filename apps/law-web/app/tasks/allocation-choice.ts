import type { LawAllocationCreationMode } from '@fokus/contracts';
import type { AssignmentCandidate } from './assignment-candidate';
import { shortPersonName } from './format';

/** automatic = regra se houver, senão sorteio; manual = só chefia/admin. */
export type AllocationChoice = {
  mode: 'automatic' | 'manual';
  assignee: string;
  /** No cadastro da tarefa: permite autoalocação mesmo com outro responsável. */
  allowSelfClaimWhenAllocated: boolean;
};

export const allocationLabels: Record<'automatic' | 'manual' | LawAllocationCreationMode, string> = {
  automatic: 'Automática (regra, senão sorteio)',
  manual: 'Manual (chefia ou administrador)',
  rule: 'Pela regra da tarefa',
  lottery: 'Sorteio',
  self_claim: 'Auto-alocação (quem executar)',
};

export function allocationSummary(choice: AllocationChoice, members: readonly AssignmentCandidate[] | null): string {
  if (choice.mode === 'manual') {
    const member = members?.find((item) => item.subject === choice.assignee);
    return `${allocationLabels.manual} · ${shortPersonName(member ?? { displayName: null })}`;
  }
  return allocationLabels.automatic;
}

/** Converte a escolha da UI no payload aceito pela API (inclui política REI-671). */
export function allocationPayload(choice: AllocationChoice): {
  assigneeSubject?: string;
  allocation?: LawAllocationCreationMode;
  allowSelfClaimWhenAllocated?: boolean;
} {
  const policy = choice.allowSelfClaimWhenAllocated ? { allowSelfClaimWhenAllocated: true as const } : {};
  if (choice.mode === 'manual' && choice.assignee) return { assigneeSubject: choice.assignee, ...policy };
  // Sem modo explícito: a API aplica a regra da tarefa; se não houver, o fluxo operacional sorteia.
  return { ...policy };
}
