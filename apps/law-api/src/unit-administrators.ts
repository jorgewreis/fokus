import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';

/**
 * Toda unidade mantém ao menos um administrador ativo: ninguém perde a administração, por troca de perfil, suspensão
 * ou projeção do Cloud, sem que outra pessoa ativa continue administradora.
 *
 * Administrador ativo é quem tem lotação e papel ativos na unidade e o perfil de administrador: numa linha de
 * `law_user_unit_role_profiles` ou, nas lotações antigas sem linhas de perfil, no papel principal (mesma regra de
 * `AuthorizationService.resolve`).
 */
const ACTIVE_ADMINISTRATOR = `a.status = 'active' AND r.status = 'active' AND (
    EXISTS (SELECT 1 FROM law_user_unit_role_profiles AS p WHERE p.issuer = r.issuer AND p.subject = r.subject
      AND p.organization_id = r.organization_id AND p.unit_id = r.unit_id AND p.role_code = 'administrator')
    OR (r.role_code = 'administrator' AND NOT EXISTS (SELECT 1 FROM law_user_unit_role_profiles AS q WHERE q.issuer = r.issuer
      AND q.subject = r.subject AND q.organization_id = r.organization_id AND q.unit_id = r.unit_id)))`;

const FROM_MEMBERS = `FROM law_user_unit_roles AS r JOIN law_user_unit_assignments AS a ON a.issuer = r.issuer AND a.subject = r.subject
  AND a.organization_id = r.organization_id AND a.unit_id = r.unit_id`;

export type UnitMember = { issuer: string; subject: string; organizationId: string; unitId: string };

/** A pessoa é hoje administradora ativa da unidade. */
export async function isActiveAdministrator(executor: Pool | PoolConnection, member: UnitMember): Promise<boolean> {
  const [rows] = await executor.execute<RowDataPacket[]>(`SELECT 1 ${FROM_MEMBERS}
    WHERE r.issuer = ? AND r.subject = ? AND r.organization_id = ? AND r.unit_id = ? AND ${ACTIVE_ADMINISTRATOR} LIMIT 1`,
  [member.issuer, member.subject, member.organizationId, member.unitId]);
  return rows.length > 0;
}

/**
 * Outra pessoa, além de `member`, continua administradora ativa da unidade. Chamar dentro da transação, depois da trava
 * da unidade (`lockOrganizationUnit`), que serializa as mudanças de lotação e perfil; `FOR UPDATE` trava a linha achada.
 */
export async function hasOtherActiveAdministrator(connection: PoolConnection, member: UnitMember): Promise<boolean> {
  const [rows] = await connection.execute<RowDataPacket[]>(`SELECT r.subject ${FROM_MEMBERS}
    WHERE r.organization_id = ? AND r.unit_id = ? AND NOT (r.issuer = ? AND r.subject = ?) AND ${ACTIVE_ADMINISTRATOR}
    LIMIT 1 FOR UPDATE`, [member.organizationId, member.unitId, member.issuer, member.subject]);
  return rows.length > 0;
}
