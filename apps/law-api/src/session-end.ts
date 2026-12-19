import type { Pool, PoolConnection, ResultSetHeader } from 'mysql2/promise';

type Queryable = Pick<Pool, 'execute'> | Pick<PoolConnection, 'execute'>;

/** Encerra as sessões de uma pessoa numa unidade. Usada pela suspensão, pela troca de perfil e pela projeção do Cloud. */
export async function endUnitSessions(db: Queryable, member: { issuer: string; subject: string; organizationId: string; unitId: string }): Promise<number> {
  const [result] = await db.execute<ResultSetHeader>(`DELETE FROM law_sessions WHERE issuer = ? AND subject = ? AND organization_id = ? AND unit_id = ?`,
    [member.issuer, member.subject, member.organizationId, member.unitId]);
  return result.affectedRows;
}
