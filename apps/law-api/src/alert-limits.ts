import type { FastifyInstance } from 'fastify';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import type { LawSession } from '@fokus/auth';
import { areLawAlertLimitsOrdered, LAW_ALERT_LIMITS, lawAlertLimitsInputSchema, lawAlertLimitsSchema, type LawAlertLimits } from '@fokus/contracts';
import { recordAudit } from './audit-log.js';
import { hasLawPermission } from './authorization.js';
import { lawContext } from './permission-gate.js';
import { lockOrganizationUnit } from './production-policy-lock.js';

/**
 * Prazos dos alertas processuais da unidade (Jorge, 28/12/2026). A chefia ou a magistrada os altera quando a norma muda; sem alteração,
 * valem os padrões do contrato. Só o que difere do padrão fica gravado, para que um padrão novo alcance quem nunca escolheu outro.
 */
type LimitRow = RowDataPacket & { code: string; days: number };
type Queryable = Pick<Pool, 'execute'>;
type Tenant = { organizationId: string; unitId: string };

export const DEFAULT_ALERT_LIMITS = Object.freeze(Object.fromEntries(LAW_ALERT_LIMITS.map((entry) => [entry.code, entry.defaultDays]))) as Readonly<LawAlertLimits>;

export async function readAlertLimits(db: Queryable, tenant: Tenant, lock = false): Promise<LawAlertLimits> {
  const [rows] = await db.execute<LimitRow[]>(`SELECT limit_code AS code, days FROM law_unit_alert_limits
    WHERE organization_id = ? AND unit_id = ?${lock ? ' FOR UPDATE' : ''}`, [tenant.organizationId, tenant.unitId]);
  const stored = new Map(rows.map((row) => [row.code, Number(row.days)]));
  return Object.fromEntries(LAW_ALERT_LIMITS.map((entry) => [entry.code, stored.get(entry.code) ?? entry.defaultDays])) as LawAlertLimits;
}

/** Grava os prazos e registra na auditoria o valor anterior e o novo de cada um que mudou. */
export async function changeAlertLimits(pool: Pool, session: LawSession, next: LawAlertLimits): Promise<void> {
  const { organizationId, unitId } = session.tenant;
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await lockOrganizationUnit(connection, organizationId, unitId);
    const current = await readAlertLimits(connection, session.tenant, true);
    const changed = LAW_ALERT_LIMITS.filter((entry) => current[entry.code] !== next[entry.code]);
    for (const { code, defaultDays } of changed) {
      if (next[code] === defaultDays) {
        await connection.execute('DELETE FROM law_unit_alert_limits WHERE organization_id = ? AND unit_id = ? AND limit_code = ?', [organizationId, unitId, code]);
      } else {
        await connection.execute(`INSERT INTO law_unit_alert_limits (organization_id, unit_id, limit_code, days) VALUES (?, ?, ?, ?)
          ON DUPLICATE KEY UPDATE days = VALUES(days)`, [organizationId, unitId, code, next[code]]);
      }
    }
    if (changed.length > 0) {
      const pick = (limits: LawAlertLimits) => Object.fromEntries(changed.map((entry) => [entry.code, limits[entry.code]]));
      await recordAudit(connection, session, {
        action: 'unit.policy.alert_limits_changed', resourceType: 'unit_policy', resourceId: 'alert_limits', before: pick(current), after: pick(next),
      });
    }
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally { connection.release(); }
}

export function registerAlertLimitRoutes(app: FastifyInstance, pool: Pool): void {
  const response = { 200: lawAlertLimitsSchema };
  app.get('/unit/alert-limits', { schema: { response }, config: { permission: 'process.read' } }, async (request) => {
    const { session, authorization } = lawContext(request);
    return { limits: await readAlertLimits(pool, session.tenant), canManage: hasLawPermission(authorization, 'process.alerts.manage') };
  });

  app.put<{ Body: { limits: LawAlertLimits } }>('/unit/alert-limits', {
    schema: { body: lawAlertLimitsInputSchema, response }, config: { permission: ['process.read', 'process.alerts.manage'] },
  }, async (request, reply) => {
    const { session } = lawContext(request);
    if (!areLawAlertLimitsOrdered(request.body.limits)) return reply.code(422).send({ error: 'invalid_alert_limits' });
    await changeAlertLimits(pool, session, request.body.limits);
    return { limits: await readAlertLimits(pool, session.tenant), canManage: true };
  });
}
