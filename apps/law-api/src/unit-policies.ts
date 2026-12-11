import { randomUUID } from 'node:crypto';
import type { Pool, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { LawSession } from '@fokus/auth';
import { hasLawPermission } from './authorization.js';
import { lockOrganizationUnit } from './production-policy-lock.js';

/**
 * Políticas da unidade (REI-720). O código de cada política é o mesmo que as regras de distribuição já leem em
 * authorization.ts, com o valor padrão usado quando a unidade ainda não gravou nada. Nomes decididos por Jorge em 11/12/2026.
 */
export const UNIT_POLICIES = [
  {
    code: 'assignment_changes_enabled', name: 'Permitir trocar o responsável da tarefa', defaultEnabled: true,
    description: 'Quando desligada, o responsável de uma tarefa já distribuída não pode ser trocado, nem por quem distribui nem por quem assume a tarefa.',
  },
  {
    code: 'assignments_require_confirmation', name: 'Exigir confirmação ao trocar o responsável', defaultEnabled: false,
    description: 'Quando ligada, a troca de responsável só vale depois que quem a faz confirma o aviso mostrado na tela.',
  },
  {
    code: 'substitute_assignment_enabled', name: 'Substituto pode distribuir tarefas', defaultEnabled: true,
    description: 'Quando desligada, o substituto designado para a chefia em afastamento não distribui nem redistribui tarefas.',
  },
] as const;

export type UnitPolicyCode = (typeof UNIT_POLICIES)[number]['code'];
export type UnitPolicyView = { code: UnitPolicyCode; name: string; description: string; enabled: boolean };

type PolicyRow = RowDataPacket & { policyCode: string; enabled: number };

export async function readUnitPolicies(pool: Pool, scope: { organizationId: string; unitId: string }): Promise<UnitPolicyView[]> {
  const [rows] = await pool.execute<PolicyRow[]>(`SELECT policy_code AS policyCode, enabled FROM law_unit_policies
    WHERE organization_id = ? AND unit_id = ?`, [scope.organizationId, scope.unitId]);
  const stored = new Map(rows.map((row) => [row.policyCode, Boolean(row.enabled)]));
  return UNIT_POLICIES.map((policy) => ({
    code: policy.code, name: policy.name, description: policy.description, enabled: stored.get(policy.code) ?? policy.defaultEnabled,
  }));
}

/** Liga ou desliga uma política e registra na auditoria quem fez, quando e o valor anterior. Retorna o valor anterior. */
export async function changeUnitPolicy(pool: Pool, session: LawSession, code: UnitPolicyCode, enabled: boolean): Promise<boolean> {
  const policy = UNIT_POLICIES.find((item) => item.code === code);
  if (!policy) throw new Error('unknown_policy');
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await lockOrganizationUnit(connection, session.tenant.organizationId, session.tenant.unitId);
    const [rows] = await connection.execute<PolicyRow[]>(`SELECT policy_code AS policyCode, enabled FROM law_unit_policies
      WHERE organization_id = ? AND unit_id = ? AND policy_code = ? FOR UPDATE`, [session.tenant.organizationId, session.tenant.unitId, code]);
    const previous = rows[0] ? Boolean(rows[0].enabled) : policy.defaultEnabled;
    if (previous !== enabled || !rows[0]) {
      await connection.execute<ResultSetHeader>(`INSERT INTO law_unit_policies (organization_id, unit_id, policy_code, enabled) VALUES (?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE enabled = VALUES(enabled)`, [session.tenant.organizationId, session.tenant.unitId, code, enabled]);
    }
    if (previous !== enabled) {
      await connection.execute<ResultSetHeader>(`INSERT INTO law_audit_events
        (event_id, organization_id, unit_id, actor_issuer, actor_subject, action_code, resource_type, resource_id, event_data)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, [randomUUID(), session.tenant.organizationId, session.tenant.unitId, session.issuer, session.subject,
        'unit.policy.changed', 'unit_policy', code, JSON.stringify({ policy: code, name: policy.name, previous, enabled })]);
    }
    await connection.commit();
    return previous;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally { connection.release(); }
}

export function registerUnitPolicyRoutes(app: FastifyInstance, pool: Pool): void {
  app.get('/unit/policies', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    const authorization = await app.authorizationService.resolve(session);
    if (!authorization?.moduleEnabled) return reply.code(403).send({ error: 'permission_denied' });
    return { policies: await readUnitPolicies(pool, session.tenant), canManage: hasLawPermission(authorization, 'unit.policies.manage') };
  });

  app.put<{ Params: { code: string }; Body: { enabled?: unknown } }>('/unit/policies/:code', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    const authorization = await app.authorizationService.resolve(session);
    if (!authorization?.moduleEnabled || !hasLawPermission(authorization, 'unit.policies.manage')) return reply.code(403).send({ error: 'permission_denied' });
    const policy = UNIT_POLICIES.find((item) => item.code === request.params.code);
    if (!policy) return reply.code(404).send({ error: 'policy_not_found' });
    if (typeof request.body?.enabled !== 'boolean') return reply.code(422).send({ error: 'invalid_policy_value' });
    await changeUnitPolicy(pool, session, policy.code, request.body.enabled);
    return { policies: await readUnitPolicies(pool, session.tenant), canManage: true };
  });
}
