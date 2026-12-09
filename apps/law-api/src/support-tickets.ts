import type { Pool, RowDataPacket } from 'mysql2/promise';
import type { TenantContext } from '@fokus/auth';

/** ADR-0003: um chamado técnico admite ao menos 3 acessos (entrar, testar e voltar para confirmar a correção). */
export const MIN_SUPPORT_ACCESSES = 3;
export const DEFAULT_SUPPORT_ACCESSES = 5;

export function supportAccessLimit(configured: string | undefined): number {
  const value = Number(configured);
  return Number.isInteger(value) && value >= MIN_SUPPORT_ACCESSES && value <= 50 ? value : DEFAULT_SUPPORT_ACCESSES;
}

/**
 * Conta um acesso do chamado, de forma atômica. Devolve falso quando a pessoa já usou
 * todos os acessos do chamado naquela unidade.
 */
export function createSupportTicketGate(pool: Pool, limit: number) {
  return async (tenant: TenantContext, identity: { issuer: string; subject: string }, ticket: string): Promise<boolean> => {
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const key = [tenant.organizationId, tenant.unitId, ticket, identity.issuer, identity.subject];
      await connection.execute(`INSERT IGNORE INTO law_support_tickets
        (organization_id, unit_id, ticket_id, issuer, subject, access_count) VALUES (?, ?, ?, ?, ?, 0)`, key);
      const [rows] = await connection.execute<Array<RowDataPacket & { count: number }>>(`SELECT access_count AS count FROM law_support_tickets
        WHERE organization_id = ? AND unit_id = ? AND ticket_id = ? AND issuer = ? AND subject = ? FOR UPDATE`, key);
      if (!rows[0] || Number(rows[0].count) >= limit) {
        await connection.rollback();
        return false;
      }
      await connection.execute(`UPDATE law_support_tickets SET access_count = access_count + 1
        WHERE organization_id = ? AND unit_id = ? AND ticket_id = ? AND issuer = ? AND subject = ?`, key);
      await connection.commit();
      return true;
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  };
}
