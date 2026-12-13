import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import type { LawSession } from '@fokus/auth';
import type { LawRole } from './authorization.js';

/** Perfis que respondem por mais de um setor: chefia e magistrado (REI-738). Os demais atuam em um setor só. */
export const MULTI_SECTOR_ROLES: readonly LawRole[] = ['judge', 'lead'];

/** A troca de perfil recusada porque deixaria a pessoa em mais de um setor sem ser chefia nem magistrado. */
export class ProfileLeavesManySectorsError extends Error {
  constructor(readonly sectors: readonly string[]) { super('profile_leaves_many_sectors'); }
}

/** Nomes dos setores que impedem a troca: vazio quando algum perfil novo é isento ou a pessoa atua em até um setor. */
export function sectorsBlockingProfileChange(targetRoles: readonly LawRole[], sectorNames: readonly string[]): string[] {
  if (targetRoles.some((role) => MULTI_SECTOR_ROLES.includes(role))) return [];
  return sectorNames.length > 1 ? [...sectorNames] : [];
}

/** Setores ativos da unidade em que a pessoa é responsável, suplente ou está na fila, de todos os espaços. */
export async function activeSectorNamesOf(connection: PoolConnection, session: LawSession, subject: string): Promise<string[]> {
  const scope = [session.tenant.organizationId, session.tenant.unitId];
  const [rows] = await connection.execute<Array<RowDataPacket & { id: string; name: string }>>(`
    SELECT sector_id AS id, name FROM law_sectors WHERE organization_id = ? AND unit_id = ? AND status = 'active' AND responsible_subject = ?
    UNION SELECT sector_id, name FROM law_sectors WHERE organization_id = ? AND unit_id = ? AND status = 'active' AND deputy_subject = ?
    UNION SELECT s.sector_id, s.name FROM law_sector_queue AS q
      JOIN law_sectors AS s ON s.organization_id = q.organization_id AND s.unit_id = q.unit_id AND s.space_id = q.space_id AND s.sector_id = q.sector_id
      WHERE s.organization_id = ? AND s.unit_id = ? AND s.status = 'active' AND q.subject = ?`,
  [...scope, subject, ...scope, subject, ...scope, subject]);
  return [...new Set(rows.map((row) => row.name))];
}
