import type { LawUnitMember } from '@fokus/contracts';

/** The candidate endpoint also permits magistrates, unlike the historical members contract. */
export type AssignmentCandidate = Omit<LawUnitMember, 'role'> & { role: LawUnitMember['role'] | 'judge' };
