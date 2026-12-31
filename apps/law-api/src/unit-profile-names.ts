import type { Pool, RowDataPacket } from 'mysql2/promise';

/** Nome dos perfis criados na unidade, pelo código. */
export async function unitProfileNames(pool: Pool, scope: { organizationId: string; unitId: string }): Promise<Map<string, string>> {
  const [rows] = await pool.execute<Array<RowDataPacket & { code: string; name: string }>>(
    'SELECT profile_code AS code, display_name AS name FROM law_unit_role_profiles WHERE organization_id = ? AND unit_id = ?', [scope.organizationId, scope.unitId]);
  return new Map(rows.map((row) => [row.code, row.name]));
}
