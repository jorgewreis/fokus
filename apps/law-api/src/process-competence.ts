import type { LawLegalPriorityCode, LawCompetenceCode } from '@fokus/contracts';
import { LAW_COMPETENCE_CODES, lawCompetenceDeadlineRule, lawCompetenceForClass, lawProcessOffers } from '@fokus/contracts';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import type { DeadlineRule } from './deadline-engine.js';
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

/** A regra de contagem do processo. Sem processo, ou com ele ainda sem competência, decide o conjunto das competências da unidade. */
export async function processDeadlineRule(db: Queryable, tenant: Tenant, processId: string | null): Promise<DeadlineRule> {
  const [rows] = processId ? await db.execute<Array<RowDataPacket & { competence: string | null }>>(`SELECT competence_code AS competence FROM law_processes
    WHERE organization_id = ? AND unit_id = ? AND process_id = ? LIMIT 1`, [tenant.organizationId, tenant.unitId, processId]) : [[]];
  const competence = knownCompetence(rows[0]?.competence);
  return lawCompetenceDeadlineRule(competence, competence ? [] : await unitActiveCompetences(db, tenant));
}
