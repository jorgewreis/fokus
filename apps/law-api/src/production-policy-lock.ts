import type { PoolConnection, RowDataPacket } from 'mysql2/promise';

/**
 * Shared lock order for Law-owned authorization changes and production policy writes.
 * All participating writers must take these anchors before identity/profile rows.
 * This does not coordinate Cloud storage or external SQL writers that do not use it.
 */
export async function lockOrganizationUnit(connection: PoolConnection, organizationId: string, unitId: string): Promise<boolean> {
  const [organizations] = await connection.execute<RowDataPacket[]>(`SELECT 1 FROM law_organizations
    WHERE organization_id = ? LIMIT 1 FOR UPDATE`, [organizationId]);
  if (organizations.length !== 1) return false;
  const [units] = await connection.execute<RowDataPacket[]>(`SELECT 1 FROM law_units
    WHERE organization_id = ? AND unit_id = ? LIMIT 1 FOR UPDATE`, [organizationId, unitId]);
  return units.length === 1;
}