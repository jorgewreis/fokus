import type { LawSession } from '@fokus/auth';
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuthorizationDeniedError, AuthorizationService } from '../src/authorization.js';
import { createLawDatabase } from '../src/database.js';
import { ProductionPolicyService, type ProductionPolicyValues } from '../src/production-policy.js';

const enabled = process.env.LAW_MYSQL_INTEGRATION === '1';
if (enabled && (process.env.LAW_DATABASE_HOST !== '127.0.0.1' || process.env.LAW_DATABASE_NAME !== 'fokus_law_test'
  || process.env.LAW_DATABASE_USER !== 'fokus_law_test' || !process.env.LAW_TEST_RUN_ID?.startsWith('rei517-'))) {
  throw new Error('Production policy integration requires the isolated official MySQL runner.');
}
const integration = enabled ? describe : describe.skip;
const issuer = 'https://cloud.synthetic.test';
const organizationId = 'synthetic-org';
const unitId = 'synthetic-unit';
const leadSubject = 'policy-lead-synthetic';
const session = (subject: string, unit = unitId): LawSession => ({ issuer, subject,
  tenant: { organizationId, unitId: unit }, cpfHash: 'a'.repeat(64), issuedAt: Date.now(),
  authenticatedAt: Date.now(), mfaVerifiedAt: Date.now(), mfaMethods: ['totp'] });
const values: ProductionPolicyValues = { pendingLimit: 8, defaultComplexityLevel: 2,
  complexityWeightsTenths: { '1': 2, '2': 4, '3': 6, '4': 8, '5': 10 },
  taskPriorityWeightsTenths: { low: 2, medium: 4, high: 6, urgent: 8, critical: 10 } };

integration('production policy versions in isolated MySQL', { timeout: 30_000 }, () => {
  let pool: Pool;
  let service: ProductionPolicyService;
  const lead = session(leadSubject);
  const countVersions = async () => {
    const [rows] = await pool.execute<Array<RowDataPacket & { n: number }>>(`SELECT COUNT(*) AS n FROM law_production_policy_versions
      WHERE organization_id = ? AND unit_id = ? AND created_by_issuer = ? AND created_by_subject = ?`,
    [organizationId, unitId, issuer, leadSubject]);
    return Number(rows[0]!.n);
  };
  beforeAll(async () => {
    pool = createLawDatabase({ host: process.env.LAW_DATABASE_HOST!, port: Number(process.env.LAW_DATABASE_PORT),
      database: process.env.LAW_DATABASE_NAME!, user: process.env.LAW_DATABASE_USER!, password: process.env.LAW_DATABASE_PASSWORD! });
    const authorization = new AuthorizationService(pool, 'integration-secret-that-is-at-least-32-bytes');
    service = new ProductionPolicyService(pool, authorization);
    for (const unit of [unitId, 'other-unit']) {
      await pool.execute(`INSERT INTO law_user_unit_assignments (issuer, subject, organization_id, unit_id, status)
        VALUES (?, ?, ?, ?, 'active')`, [issuer, leadSubject, organizationId, unit]);
      await pool.execute(`INSERT INTO law_user_unit_roles (issuer, subject, organization_id, unit_id, role_code, status)
        VALUES (?, ?, ?, ?, 'lead', 'active')`, [issuer, leadSubject, organizationId, unit]);
    }
  });
  afterAll(async () => { await pool?.end(); });

  it('creates distinct versions, preserves previous values and confines reads to the unit', async () => {
    const first = await service.create(lead, values);
    const second = await service.create(lead, { ...values, pendingLimit: 3 });
    expect(second.id).not.toBe(first.id);
    await expect(service.read(lead, first.id)).resolves.toEqual({ id: first.id, ...values });
    await expect(service.read(session(leadSubject, 'other-unit'), first.id)).resolves.toBeNull();
    const [audits] = await pool.execute<Array<RowDataPacket & { resourceId: string; issuer: string; subject: string }>>(`SELECT
      resource_id AS resourceId, actor_issuer AS issuer, actor_subject AS subject FROM law_audit_events
      WHERE organization_id = ? AND unit_id = ? AND action_code = 'work.production_policy.created'
        AND resource_id IN (?, ?)`, [organizationId, unitId, first.id, second.id]);
    expect(audits).toHaveLength(2);
    expect(audits.every((row) => row.issuer === issuer && row.subject === leadSubject)).toBe(true);
    const [active] = await pool.execute<RowDataPacket[]>(`SELECT 1 FROM law_production_policy_activation
      WHERE organization_id = ? AND unit_id = ? AND policy_version_id IN (?, ?)`, [organizationId, unitId, first.id, second.id]);
    expect(active).toHaveLength(0);
  });

  it('rejects a server and suspended unit member without writing versions', async () => {
    const before = await countVersions();
    await expect(service.create(session('server-synthetic'), values)).rejects.toBeInstanceOf(AuthorizationDeniedError);
    await pool.execute(`UPDATE law_user_unit_assignments SET status = 'suspended'
      WHERE issuer = ? AND subject = ? AND organization_id = ? AND unit_id = ?`, [issuer, leadSubject, organizationId, unitId]);
    try {
      await expect(service.create(lead, values)).rejects.toBeInstanceOf(AuthorizationDeniedError);
    } finally {
      await pool.execute(`UPDATE law_user_unit_assignments SET status = 'active'
        WHERE issuer = ? AND subject = ? AND organization_id = ? AND unit_id = ?`, [issuer, leadSubject, organizationId, unitId]);
    }
    expect(await countVersions()).toBe(before);
  });

  it('rejects a suspended organization without writing a version', async () => {
    const before = await countVersions();
    await pool.execute(`UPDATE law_organizations SET status = 'suspended' WHERE organization_id = ?`, [organizationId]);
    try { await expect(service.create(lead, values)).rejects.toBeInstanceOf(AuthorizationDeniedError); }
    finally { await pool.execute(`UPDATE law_organizations SET status = 'active' WHERE organization_id = ?`, [organizationId]); }
    expect(await countVersions()).toBe(before);
  });
  it('rolls back the inserted version when audit insertion fails', async () => {
    const before = await countVersions();
    const failingPool = { getConnection: async () => {
      const real = await pool.getConnection();
      return new Proxy(real, { get(target, prop) {
        if (prop === 'execute') return (sql: string, params: unknown[]) => target.execute(
          sql.includes('INSERT INTO law_audit_events') ? sql.replace('law_audit_events', 'law_audit_absent_synthetic') : sql, params);
        const value = Reflect.get(target, prop, target);
        return typeof value === 'function' ? value.bind(target) : value;
      } }) as PoolConnection;
    } } as unknown as Pool;
    const isolated = new ProductionPolicyService(failingPool, new AuthorizationService(pool, 'integration-secret-that-is-at-least-32-bytes'));
    await expect(isolated.create(lead, values)).rejects.toThrow(/doesn.t exist/i);
    expect(await countVersions()).toBe(before);
  });

  it('locks the actor membership against concurrent suspension until version transaction commits', async () => {
    let release!: () => void;
    let reached!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const locked = new Promise<void>((resolve) => { reached = resolve; });
    const delayedPool = { getConnection: async () => {
      const real = await pool.getConnection();
      return new Proxy(real, { get(target, prop) {
        if (prop === 'execute') return async (sql: string, params: unknown[]) => {
          if (sql.includes('INSERT INTO law_production_policy_versions')) { reached(); await gate; }
          return target.execute(sql, params);
        };
        const value = Reflect.get(target, prop, target);
        return typeof value === 'function' ? value.bind(target) : value;
      } }) as PoolConnection;
    } } as unknown as Pool;
    const delayed = new ProductionPolicyService(delayedPool, new AuthorizationService(pool, 'integration-secret-that-is-at-least-32-bytes'));
    const creating = delayed.create(lead, values);
    await locked;
    let suspended = false;
    const revoking = pool.execute(`UPDATE law_user_unit_roles SET status = 'suspended'
      WHERE issuer = ? AND subject = ? AND organization_id = ? AND unit_id = ?`, [issuer, leadSubject, organizationId, unitId])
      .then(() => { suspended = true; });
    try {
      await new Promise((resolve) => setTimeout(resolve, 200));
      expect(suspended).toBe(false);
    } finally { release(); }
    await creating;
    await revoking;
    try { await expect(service.create(lead, values)).rejects.toBeInstanceOf(AuthorizationDeniedError); }
    finally { await pool.execute(`UPDATE law_user_unit_roles SET status = 'active'
      WHERE issuer = ? AND subject = ? AND organization_id = ? AND unit_id = ?`, [issuer, leadSubject, organizationId, unitId]); }
  });
});