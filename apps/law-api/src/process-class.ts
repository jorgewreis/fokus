import { lawRoleLabelsForClass, type LawProcessPersonRole } from '@fokus/contracts';
import type { Pool, RowDataPacket } from 'mysql2/promise';

type Queryable = Pick<Pool, 'execute'>;
export type RoleLabels = Record<LawProcessPersonRole, string>;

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

/** Nome dos papéis por processo, pela classe de cada um. Cada classe é lida uma vez, ainda que se repita na lista. */
export async function roleLabelsOf(db: Queryable, tenant: { organizationId: string; unitId: string }, processIds: readonly string[]): Promise<Map<string, RoleLabels>> {
  const byClass = new Map<number | null, RoleLabels>();
  const labels = new Map<string, RoleLabels>();
  const ids = [...new Set(processIds)];
  for (let start = 0; start < ids.length; start += 1000) {
    const batch = ids.slice(start, start + 1000);
    const [rows] = await db.execute<Array<RowDataPacket & { processId: string; classCode: number | null }>>(`SELECT process_id AS processId, class_code AS classCode FROM law_processes
      WHERE organization_id = ? AND unit_id = ? AND process_id IN (${batch.map(() => '?').join(', ')})`, [tenant.organizationId, tenant.unitId, ...batch]);
    for (const { processId, classCode } of rows) {
      const code = classCode === null ? null : Number(classCode);
      if (!byClass.has(code)) byClass.set(code, lawRoleLabelsForClass(await classChain(db, code)));
      labels.set(processId, byClass.get(code)!);
    }
  }
  return labels;
}
