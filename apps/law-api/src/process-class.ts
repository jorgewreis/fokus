import { LAW_COMPETENCE_CODES, lawProcessMatter, lawRoleLabelsForClass, type LawCompetenceCode, type LawProcessMatter, type LawRoleLabels } from '@fokus/contracts';
import type { Pool, RowDataPacket } from 'mysql2/promise';

type Queryable = Pick<Pool, 'execute'>;
const known = (value: string | null | undefined): LawCompetenceCode | null => (LAW_COMPETENCE_CODES as readonly unknown[]).includes(value) ? value as LawCompetenceCode : null;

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

type Tenant = { organizationId: string; unitId: string };

/** O que a classe e a competência de cada processo dizem. Cada classe é lida uma vez, ainda que se repita na lista. */
async function byClassOf<T>(db: Queryable, tenant: Tenant, processIds: readonly string[], read: (chain: number[], competence: LawCompetenceCode | null) => T): Promise<Map<string, T>> {
  const byClass = new Map<string, T>();
  const found = new Map<string, T>();
  const ids = [...new Set(processIds)];
  for (let start = 0; start < ids.length; start += 1000) {
    const batch = ids.slice(start, start + 1000);
    const [rows] = await db.execute<Array<RowDataPacket & { processId: string; classCode: number | null; competence: string | null }>>(`SELECT process_id AS processId, class_code AS classCode, competence_code AS competence FROM law_processes
      WHERE organization_id = ? AND unit_id = ? AND process_id IN (${batch.map(() => '?').join(', ')})`, [tenant.organizationId, tenant.unitId, ...batch]);
    for (const { processId, classCode, competence } of rows) {
      const code = classCode === null ? null : Number(classCode);
      const key = `${code} ${competence}`;
      if (!byClass.has(key)) byClass.set(key, read(await classChain(db, code), known(competence)));
      found.set(processId, byClass.get(key)!);
    }
  }
  return found;
}

/** Nome dos papéis por processo, pela classe de cada um. */
export const roleLabelsOf = (db: Queryable, tenant: Tenant, processIds: readonly string[]): Promise<Map<string, LawRoleLabels>> => byClassOf(db, tenant, processIds, lawRoleLabelsForClass);

/** A matéria de vários processos de uma vez. */
export const mattersOf = (db: Queryable, tenant: Tenant, processIds: readonly string[]): Promise<Map<string, LawProcessMatter>> => byClassOf(db, tenant, processIds, lawProcessMatter);

/** Matéria do processo, pela classe e, sem ela, pela competência. */
export async function processMatter(db: Queryable, tenant: { organizationId: string; unitId: string }, processId: string): Promise<LawProcessMatter> {
  const [rows] = await db.execute<Array<RowDataPacket & { classCode: number | null; competence: string | null }>>(
    'SELECT class_code AS classCode, competence_code AS competence FROM law_processes WHERE organization_id = ? AND unit_id = ? AND process_id = ?', [tenant.organizationId, tenant.unitId, processId]);
  const row = rows[0];
  return lawProcessMatter(await classChain(db, row?.classCode === null || row?.classCode === undefined ? null : Number(row.classCode)), known(row?.competence));
}
