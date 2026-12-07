import { randomUUID } from 'node:crypto';
import type { Pool, PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import type { LawSession } from '@fokus/auth';
import { AuthorizationDeniedError, AuthorizationService, hasLawPermission, type LawRole } from './authorization.js';

type ComplexityLevel = '1' | '2' | '3' | '4' | '5';
type PriorityLevel = 'low' | 'medium' | 'high' | 'urgent' | 'critical';
export type ProductionPolicyValues = Readonly<{
  pendingLimit: number;
  complexityWeightsTenths: Readonly<Record<ComplexityLevel, number>>;
  taskPriorityWeightsTenths: Readonly<Record<PriorityLevel, number>>;
  defaultComplexityLevel: number;
}>;
export type ProductionPolicyVersion = ProductionPolicyValues & Readonly<{ id: string }>;
export class InvalidProductionPolicyError extends Error {}

const complexityLevels = ['1', '2', '3', '4', '5'] as const;
const priorityLevels = ['low', 'medium', 'high', 'urgent', 'critical'] as const;
const unsignedMax = 4_294_967_295;
const validUnsigned = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= unsignedMax;

function weights<K extends string>(value: unknown, keys: readonly K[]): Record<K, number> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new InvalidProductionPolicyError();
  const input = value as Record<string, unknown>;
  if (Object.keys(input).length !== keys.length || keys.some((key) => !Object.hasOwn(input, key) || !validUnsigned(input[key]))) {
    throw new InvalidProductionPolicyError();
  }
  return Object.fromEntries(keys.map((key) => [key, input[key]])) as Record<K, number>;
}

function validValues(value: unknown): ProductionPolicyValues {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new InvalidProductionPolicyError();
  const input = value as Record<string, unknown>;
  const keys = ['pendingLimit', 'complexityWeightsTenths', 'taskPriorityWeightsTenths', 'defaultComplexityLevel'];
  if (Object.keys(input).length !== keys.length || keys.some((key) => !Object.hasOwn(input, key))
    || !validUnsigned(input.pendingLimit) || !Number.isSafeInteger(input.defaultComplexityLevel)
    || (input.defaultComplexityLevel as number) < 1 || (input.defaultComplexityLevel as number) > 5) {
    throw new InvalidProductionPolicyError();
  }
  return { pendingLimit: input.pendingLimit,
    complexityWeightsTenths: weights(input.complexityWeightsTenths, complexityLevels),
    taskPriorityWeightsTenths: weights(input.taskPriorityWeightsTenths, priorityLevels),
    defaultComplexityLevel: input.defaultComplexityLevel as number };
}

function sessionScope(session: LawSession): [string, string, string, string] {
  const values: [string, string, string, string] = [session.tenant?.organizationId, session.tenant?.unitId, session.issuer, session.subject];
  if (values.some((value) => typeof value !== 'string' || !value.trim())) throw new AuthorizationDeniedError();
  return values;
}

/**
 * Inactive foundation: accepts only a server-authenticated LawSession, never a session from a request body.
 * No routes or activation are provided. All membership, role, profile and permission writers must acquire
 * the same organization and unit locks before this service is exposed: reading permissions in this transaction alone does not
 * make revocations atomic against writers that do not share the lock.
 */
export class ProductionPolicyService {
  constructor(private readonly pool: Pool, private readonly authorization: AuthorizationService) {}

  private async withAuthorizedUnit<T>(session: LawSession, operation: (connection: PoolConnection, scope: [string, string, string, string]) => Promise<T>): Promise<T> {
    const scope = sessionScope(session);
    const [organizationId, unitId, issuer, subject] = scope;
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      // Organization then unit are stable anchors, including before a policy exists.
      const [organizations] = await connection.execute<RowDataPacket[]>(`SELECT 1 FROM law_organizations
        WHERE organization_id = ? AND status = 'active' LIMIT 1 FOR UPDATE`, [organizationId]);
      if (organizations.length !== 1) throw new AuthorizationDeniedError();
      const [units] = await connection.execute<RowDataPacket[]>(`SELECT 1 FROM law_units
        WHERE organization_id = ? AND unit_id = ? AND status = 'active' LIMIT 1 FOR UPDATE`, [organizationId, unitId]);
      if (units.length !== 1) throw new AuthorizationDeniedError();
      const [members] = await connection.execute<Array<RowDataPacket & { role: LawRole }>>(`SELECT r.role_code AS role
        FROM law_user_unit_assignments a JOIN law_user_unit_roles r ON r.issuer = a.issuer AND r.subject = a.subject
          AND r.organization_id = a.organization_id AND r.unit_id = a.unit_id
        WHERE a.issuer = ? AND a.subject = ? AND a.organization_id = ? AND a.unit_id = ?
          AND a.status = 'active' AND r.status = 'active' LIMIT 1 FOR UPDATE`, [issuer, subject, organizationId, unitId]);
      const member = members[0];
      if (!member || !['lead', 'administrator'].includes(member.role)) throw new AuthorizationDeniedError();
      const snapshot = await this.authorization.resolve(session, connection);
      if (!snapshot || snapshot.role !== member.role || !hasLawPermission(snapshot, 'work.catalog.manage')) throw new AuthorizationDeniedError();
      const result = await operation(connection, scope);
      await connection.commit();
      return result;
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally { connection.release(); }
  }

  /** Creates a new version without modifying old versions or activating the new one. */
  async create(session: LawSession, input: unknown): Promise<ProductionPolicyVersion> {
    const values = validValues(input);
    return this.withAuthorizedUnit(session, async (connection, [organizationId, unitId, issuer, subject]) => {
      const id = randomUUID();
      const [insert] = await connection.execute<ResultSetHeader>(`INSERT INTO law_production_policy_versions
        (organization_id, unit_id, policy_version_id, pending_limit, complexity_weights_tenths,
         task_priority_weights_tenths, default_complexity_level, created_by_issuer, created_by_subject)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, [organizationId, unitId, id, values.pendingLimit,
        JSON.stringify(values.complexityWeightsTenths), JSON.stringify(values.taskPriorityWeightsTenths),
        values.defaultComplexityLevel, issuer, subject]);
      if (insert.affectedRows !== 1) throw new Error('Production policy version was not created.');
      const [audit] = await connection.execute<ResultSetHeader>(`INSERT INTO law_audit_events
        (event_id, organization_id, unit_id, actor_issuer, actor_subject, action_code, resource_type, resource_id, event_data)
        VALUES (?, ?, ?, ?, ?, 'work.production_policy.created', 'production_policy', ?, ?)`,
      [randomUUID(), organizationId, unitId, issuer, subject, id, JSON.stringify(values)]);
      if (audit.affectedRows !== 1) throw new Error('Production policy audit was not recorded.');
      return { id, ...values };
    });
  }

  /** Reads a version only inside the authorized session's organization and unit. */
  async read(session: LawSession, id: string): Promise<ProductionPolicyVersion | null> {
    if (typeof id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
      throw new InvalidProductionPolicyError();
    }
    return this.withAuthorizedUnit(session, async (connection, [organizationId, unitId]) => {
      const [rows] = await connection.execute<Array<RowDataPacket & {
        pendingLimit: number; complexityWeightsTenths: unknown; taskPriorityWeightsTenths: unknown; defaultComplexityLevel: number;
      }>>(`SELECT pending_limit AS pendingLimit, complexity_weights_tenths AS complexityWeightsTenths,
        task_priority_weights_tenths AS taskPriorityWeightsTenths, default_complexity_level AS defaultComplexityLevel
        FROM law_production_policy_versions WHERE organization_id = ? AND unit_id = ? AND policy_version_id = ? LIMIT 1`,
      [organizationId, unitId, id]);
      const row = rows[0];
      if (!row) return null;
      const json = (value: unknown): unknown => typeof value === 'string' ? JSON.parse(value) as unknown : value;
      return { id, ...validValues({ pendingLimit: Number(row.pendingLimit),
        complexityWeightsTenths: json(row.complexityWeightsTenths), taskPriorityWeightsTenths: json(row.taskPriorityWeightsTenths),
        defaultComplexityLevel: Number(row.defaultComplexityLevel) }) };
    });
  }
}