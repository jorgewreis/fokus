import type { LawLegalPriorityCode, LawCompetenceCode } from '@fokus/contracts';
import { LAW_COMPETENCE_CODES, lawCompetenceForClass, lawProcessOffers } from '@fokus/contracts';
import type { Pool } from 'mysql2/promise';
import { classChain } from './process-class.js';
import { activeCompetences, readUnitCompetences } from './unit-competences.js';

/**
 * Competência do processo (Jorge, 29/12/2026). A regra jurídica é decidida em cada processo; o catálogo da unidade soma as competências.
 * Com uma só competência, o processo a recebe sem pergunta. Com mais de uma, a classe do CNJ sugere, e a unidade pode corrigir.
 */
type Tenant = { organizationId: string; unitId: string };
type Queryable = Pick<Pool, 'execute'>;

/** A competência pedida não está em uso na unidade. */
export class ProcessCompetenceError extends Error {}
/** A prioridade é própria de uma competência que o processo não tem. */
export class ProcessPriorityCompetenceError extends Error {}

/** Código gravado que esta versão não conhece é tratado como não definido. */
export const knownCompetence = (value: unknown): LawCompetenceCode | null =>
  (LAW_COMPETENCE_CODES as readonly unknown[]).includes(value) ? value as LawCompetenceCode : null;

export async function unitActiveCompetences(db: Queryable, tenant: Tenant): Promise<LawCompetenceCode[]> {
  return activeCompetences(await readUnitCompetences(db, tenant));
}

export async function competenceForClass(db: Queryable, active: readonly LawCompetenceCode[], classCode: number | null | undefined): Promise<LawCompetenceCode | null> {
  return lawCompetenceForClass(active.length > 1 ? await classChain(db, classCode) : [], active);
}

/** Prioridade nova precisa ser do modelo genérico ou da competência do processo. */
export function assertOfferedPriorities(codes: readonly LawLegalPriorityCode[], competence: LawCompetenceCode | null, active: readonly LawCompetenceCode[]): void {
  if (codes.some((code) => !lawProcessOffers('legalPriorities', code, competence, active))) throw new ProcessPriorityCompetenceError();
}
