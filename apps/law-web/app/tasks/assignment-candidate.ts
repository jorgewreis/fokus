import type { LawUnitMember } from '@fokus/contracts';

/**
 * The candidate endpoint also permits magistrates, unlike the historical members contract, and reports how many
 * open tasks each person holds. A response from an older API may not carry that count.
 */
export type AssignmentCandidate = Omit<LawUnitMember, 'role'> & { role: LawUnitMember['role'] | 'judge'; openTasks?: number };
