import type { LawLegalPriorityCode, LawCompetenceCode } from '@fokus/contracts';
import { LAW_COMPETENCE_CODES, lawCompetenceForClass, lawProcessOffers } from '@fokus/contracts';
import type { Pool, RowDataPacket } from 'mysql2/promise';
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

/** A classe e as superiores, da cópia local da tabela do CNJ. O limite de níveis evita laço em dado corrompido. */
export async function classChain(db: Queryable, classCode: number | null | undefined): Promise<number[]> {
  if (classCode === null || classCode === undefined) return [];
  const [rows] = await db.execute<Array<RowDataPacket & { code: number }>>(`WITH RECURSIVE chain (code, parent_code, depth) AS (
      SELECT code, parent_code, 1 FROM law_cnj_table_items WHERE kind = 'class' AND code = ?
      UNION ALL
      SELECT i.code, i.parent_code, c.depth + 1 FROM chain AS c JOIN law_cnj_table_items AS i ON i.kind = 'class' AND i.code = c.parent_code WHERE c.depth < 12
    ) SELECT code FROM chain ORDER BY depth`, [classCode]);
  return rows.length ? rows.map((row) => Number(row.code)) : [classCode];
}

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
