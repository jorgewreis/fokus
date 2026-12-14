import type { LawSession } from '@fokus/auth';
import type { Pool, PoolConnection } from 'mysql2/promise';
import Fastify from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuthorizationDeniedError, AuthorizationService, LAW_PERMISSIONS } from '../src/authorization.js';
import { createLawDatabase } from '../src/database.js';
import { ProductionPolicyService } from '../src/production-policy.js';
import { memoryInternalNonceRegistry } from '../src/internal-request-nonce.js';
import { projectionSignature, registerUnitProjectionRoutes } from '../src/unit-projection.js';

const enabled = process.env.LAW_MYSQL_INTEGRATION === '1';
if (enabled && (process.env.LAW_DATABASE_HOST !== '127.0.0.1' || process.env.LAW_DATABASE_NAME !== 'fokus_law_test'
  || process.env.LAW_DATABASE_USER !== 'fokus_law_test' || !process.env.LAW_TEST_RUN_ID?.startsWith('rei517-'))) {
  throw new Error('Authorization lock integration requires the isolated official MySQL runner.');
}
const integration = enabled ? describe : describe.skip;
const issuer = 'https://cloud.synthetic.test';
const org = 'synthetic-org';
const unit = 'synthetic-unit';
const adminSubject = 'lock-admin-synthetic';
const leadSubject = 'lock-lead-synthetic';
const session = (subject: string): LawSession => ({ issuer, subject, tenant: { organizationId: org, unitId: unit },
  cpfHash: 'a'.repeat(64), issuedAt: Date.now(), authenticatedAt: Date.now(), mfaVerifiedAt: Date.now(), mfaMethods: ['totp'] });
const values = { pendingLimit: 8, defaultComplexityLevel: 2,
  complexityWeightsTenths: { '1': 2, '2': 4, '3': 6, '4': 8, '5': 10 },
  taskPriorityWeightsTenths: { low: 2, medium: 4, high: 6, urgent: 8, critical: 10 } };

integration('authorization writer serialization in disposable MySQL', { timeout: 30_000 }, () => {
  let pool: Pool;
  let auth: AuthorizationService;
  beforeAll(async () => {
    pool = createLawDatabase({ host: process.env.LAW_DATABASE_HOST!, port: Number(process.env.LAW_DATABASE_PORT),
      database: process.env.LAW_DATABASE_NAME!, user: process.env.LAW_DATABASE_USER!, password: process.env.LAW_DATABASE_PASSWORD! });
    auth = new AuthorizationService(pool, 'integration-secret-that-is-at-least-32-bytes');
    for (const [subject, role] of [[adminSubject, 'administrator'], [leadSubject, 'lead']]) {
      await pool.execute(`INSERT INTO law_user_unit_assignments (issuer, subject, organization_id, unit_id, status)
        VALUES (?, ?, ?, ?, 'active')`, [issuer, subject, org, unit]);
      await pool.execute(`INSERT INTO law_user_unit_roles (issuer, subject, organization_id, unit_id, role_code, status)
        VALUES (?, ?, ?, ?, ?, 'active')`, [issuer, subject, org, unit, role]);
      await pool.execute(`INSERT INTO law_user_unit_role_profiles (issuer, subject, organization_id, unit_id, profile_key, role_code)
        VALUES (?, ?, ?, ?, ?, ?)`, [issuer, subject, org, unit, role, role]);
    }
  });
  afterAll(async () => { await pool?.end(); });

  it('serializes a real audited membership suspension behind policy creation', async () => {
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
    const service = new ProductionPolicyService(delayedPool, auth);
    const creating = service.create(session(leadSubject), values);
    await locked;
    let finished = false;
    const suspending = auth.setMemberStatus(session(adminSubject), leadSubject, 'suspended').then(() => { finished = true; });
    try { await new Promise((resolve) => setTimeout(resolve, 200)); expect(finished).toBe(false); }
    finally { release(); }
    await creating;
    await suspending;
    try { await expect(service.create(session(leadSubject), values)).rejects.toBeInstanceOf(AuthorizationDeniedError); }
    finally { await auth.setMemberStatus(session(adminSubject), leadSubject, 'active'); }
  });

  it('serializes audited profile permission revocation and then revalidates access', async () => {
    const lead = session(leadSubject);
    const before = await auth.resolve(lead);
    expect(before).not.toBeNull();
    const permissions = LAW_PERMISSIONS.filter((permission) => before!.permissions.includes(permission));
    expect(permissions).toContain('work.catalog.manage');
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
    const service = new ProductionPolicyService(delayedPool, auth);
    const creating = service.create(lead, values);
    await locked;
    let finished = false;
    const revoking = auth.updateRoleProfile(session(adminSubject), 'lead', permissions.filter((permission) => permission !== 'work.catalog.manage'))
      .then(() => { finished = true; });
    try { await new Promise((resolve) => setTimeout(resolve, 200)); expect(finished).toBe(false); }
    finally { release(); }
    await creating;
    await revoking;
    try {
      await expect(service.create(lead, values)).rejects.toBeInstanceOf(AuthorizationDeniedError);
    } finally { await auth.updateRoleProfile(session(adminSubject), 'lead', permissions); }
  });

  it('waits for a signed projection suspension that obtained the locks first', async () => {
    let release!: () => void;
    let reached!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const locked = new Promise<void>((resolve) => { reached = resolve; });
    const delayedPool = { getConnection: async () => {
      const real = await pool.getConnection();
      return new Proxy(real, { get(target, prop) {
        if (prop === 'execute') return async (sql: string, params: unknown[]) => {
          if (sql.includes('INSERT INTO law_audit_events')) { reached(); await gate; }
          return target.execute(sql, params);
        };
        const value = Reflect.get(target, prop, target);
        return typeof value === 'function' ? value.bind(target) : value;
      } }) as PoolConnection;
    } } as unknown as Pool;
    const app = Fastify();
    const secret = 'synthetic-projection-secret-32-characters';
    registerUnitProjectionRoutes(app, delayedPool, { secret, issuer, nonces: memoryInternalNonceRegistry() });
    const request = { issuer, subject: leadSubject, organizationId: org, unitId: unit, roleCode: null };
    const timestamp = String(Date.now());
    const nonce = 'nonce-sintetico-da-trava-01';
    const projecting = app.inject({ method: 'POST', url: '/internal/unit-projections',
      headers: { 'x-fokus-timestamp': timestamp, 'x-fokus-nonce': nonce, 'x-fokus-signature': projectionSignature(secret, timestamp, nonce, request) },
      payload: { issuer, subject: leadSubject, organization_id: org, unit_id: unit, role_code: null } });
    await locked;
    let finished = false;
    const creating = new ProductionPolicyService(pool, auth).create(session(leadSubject), values)
      .then(() => { finished = true; return null; }, (error: unknown) => { finished = true; return error; });
    try { await new Promise((resolve) => setTimeout(resolve, 200)); expect(finished).toBe(false); }
    finally { release(); }
    try {
      expect((await projecting).statusCode).toBe(200);
      expect(await creating).toBeInstanceOf(AuthorizationDeniedError);
    } finally {
      await pool.execute(`UPDATE law_user_unit_assignments SET status = 'active' WHERE issuer = ? AND subject = ? AND organization_id = ? AND unit_id = ?`, [issuer, leadSubject, org, unit]);
      await auth.setMemberStatus(session(adminSubject), leadSubject, 'active');
      await app.close();
    }
  });

  it('rechecks access when an audited profile revocation obtains the locks first', async () => {
    const lead = session(leadSubject);
    const snapshot = await auth.resolve(lead);
    expect(snapshot).not.toBeNull();
    const permissions = [...snapshot!.permissions];
    expect(permissions).toContain('work.catalog.manage');
    let releaseWriter!: () => void;
    let writerLocked!: () => void;
    let policySent!: () => void;
    const writerGate = new Promise<void>((resolve) => { releaseWriter = resolve; });
    const writerHasLocks = new Promise<void>((resolve) => { writerLocked = resolve; });
    const policyQuerySent = new Promise<void>((resolve) => { policySent = resolve; });
    const delayedPool = new Proxy(pool, { get(target, prop) {
      if (prop === 'getConnection') return async () => {
        const connection = await target.getConnection();
        return new Proxy(connection, { get(real, key) {
          if (key === 'execute') return async (sql: string, params: unknown[]) => {
            if (sql.includes('INSERT INTO law_audit_events')) { writerLocked(); await writerGate; }
            return real.execute(sql, params);
          };
          const value = Reflect.get(real, key, real);
          return typeof value === 'function' ? value.bind(real) : value;
        } }) as PoolConnection;
      };
      const value = Reflect.get(target, prop, target);
      return typeof value === 'function' ? value.bind(target) : value;
    } });
    const policyPool = { getConnection: async () => {
      const connection = await pool.getConnection();
      return new Proxy(connection, { get(real, key) {
        if (key === 'execute') return (sql: string, params: unknown[]) => {
          const result = real.execute(sql, params);
          if (sql.includes('FROM law_organizations') && sql.includes('FOR UPDATE')) policySent();
          return result;
        };
        const value = Reflect.get(real, key, real);
        return typeof value === 'function' ? value.bind(real) : value;
      } }) as PoolConnection;
    } } as unknown as Pool;
    const writer = new AuthorizationService(delayedPool, 'integration-secret-that-is-at-least-32-bytes');
    const revoking = writer.updateRoleProfile(session(adminSubject), 'lead', permissions.filter((permission) => permission !== 'work.catalog.manage'));
    await writerHasLocks;
    const creating = new ProductionPolicyService(policyPool, auth).create(lead, values).then(() => null, (error: unknown) => error);
    try { await policyQuerySent; }
    finally { releaseWriter(); }
    try {
      await revoking;
      expect(await creating).toBeInstanceOf(AuthorizationDeniedError);
    } finally { await auth.updateRoleProfile(session(adminSubject), 'lead', permissions); }
  });
});
