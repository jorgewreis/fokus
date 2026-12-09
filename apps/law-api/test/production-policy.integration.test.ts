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
      await pool.execute(`INSERT INTO law_user_unit_role_profiles (issuer, subject, organization_id, unit_id, profile_key, role_code)
        VALUES (?, ?, ?, ?, 'lead', 'lead')`, [issuer, leadSubject, organizationId, unit]);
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

  const conflictCases = [
    { label: 'entitlement', table: 'entitlement', present: true },
    { label: 'absent individual deny', table: 'user', present: false },
    { label: 'existing individual grant', table: 'user', present: true },
    { label: 'absent profile deny', table: 'profile', present: false },
    { label: 'existing profile grant', table: 'profile', present: true },
  ] as const;
  const overrideKey = 'work.catalog.manage';
  const resetConflict = async (testCase: typeof conflictCases[number]) => {
    await pool.execute(`UPDATE law_module_entitlements SET status = 'active', valid_until = NULL WHERE organization_id = ? AND module_code = 'fokus_law'`, [organizationId]);
    await pool.execute(`DELETE FROM law_user_permission_overrides WHERE issuer = ? AND subject = ? AND organization_id = ? AND unit_id = ? AND permission_code = ?`, [issuer, leadSubject, organizationId, unitId, overrideKey]);
    await pool.execute(`DELETE FROM law_unit_role_profile_permission_overrides WHERE organization_id = ? AND unit_id = ? AND profile_code = 'lead' AND permission_code = ?`, [organizationId, unitId, overrideKey]);
    await pool.execute(`INSERT INTO law_unit_role_profiles (organization_id, unit_id, profile_code, display_name, base_role, status, created_by_issuer, created_by_subject)
      VALUES (?, ?, 'lead', 'Chefia', 'lead', 'active', ?, ?) ON DUPLICATE KEY UPDATE status = 'active'`, [organizationId, unitId, issuer, leadSubject]);
    if (testCase.present && testCase.table === 'user') await pool.execute(`INSERT INTO law_user_permission_overrides
      (issuer, subject, organization_id, unit_id, permission_code, effect) VALUES (?, ?, ?, ?, ?, 'grant')`, [issuer, leadSubject, organizationId, unitId, overrideKey]);
    if (testCase.present && testCase.table === 'profile') await pool.execute(`INSERT INTO law_unit_role_profile_permission_overrides
      (organization_id, unit_id, profile_code, permission_code, effect) VALUES (?, ?, 'lead', ?, 'grant')`, [organizationId, unitId, overrideKey]);
  };
  const revoke = async (connection: PoolConnection, testCase: typeof conflictCases[number]) => {
    if (testCase.table === 'entitlement') return connection.execute(`UPDATE law_module_entitlements SET status = 'suspended' WHERE organization_id = ? AND module_code = 'fokus_law'`, [organizationId]);
    if (testCase.table === 'user') return connection.execute(`INSERT INTO law_user_permission_overrides (issuer, subject, organization_id, unit_id, permission_code, effect)
      VALUES (?, ?, ?, ?, ?, 'deny') ON DUPLICATE KEY UPDATE effect = 'deny'`, [issuer, leadSubject, organizationId, unitId, overrideKey]);
    return connection.execute(`INSERT INTO law_unit_role_profile_permission_overrides (organization_id, unit_id, profile_code, permission_code, effect)
      VALUES (?, ?, 'lead', ?, 'deny') ON DUPLICATE KEY UPDATE effect = 'deny'`, [organizationId, unitId, overrideKey]);
  };

  it.each(conflictCases)('holds locks against uncooperative $label changes', async (testCase) => {
    await resetConflict(testCase);
    let release!: () => void;
    let reached!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const held = new Promise<void>((resolve) => { reached = resolve; });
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
    const isolated = new ProductionPolicyService(delayedPool, new AuthorizationService(pool, 'integration-secret-that-is-at-least-32-bytes'));
    const creating = isolated.create(lead, values);
    await held;
    const writer = await pool.getConnection();
    const [timeoutRows] = await writer.query<Array<RowDataPacket & { seconds: number }>>('SELECT @@SESSION.innodb_lock_wait_timeout AS seconds');
    try {
      await writer.query('SET SESSION innodb_lock_wait_timeout = 1');
      await writer.beginTransaction();
      await expect(revoke(writer, testCase)).rejects.toMatchObject({ code: 'ER_LOCK_WAIT_TIMEOUT' });
      await writer.rollback();
    } finally { await writer.query('SET SESSION innodb_lock_wait_timeout = ?', [timeoutRows[0]!.seconds]); writer.release(); release(); }
    await creating;
  });

  it.each([conflictCases[1], conflictCases[3]])('locks only the absent $label index gap against insertion', async (testCase) => {
    await resetConflict(testCase);
    const reader = await pool.getConnection();
    const writer = await pool.getConnection();
    const [timeoutRows] = await writer.query<Array<RowDataPacket & { seconds: number }>>('SELECT @@SESSION.innodb_lock_wait_timeout AS seconds');
    try {
      await reader.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
      await reader.beginTransaction();
      const [rows] = testCase.table === 'user'
        ? await reader.execute<RowDataPacket[]>(`SELECT effect FROM law_user_permission_overrides FORCE INDEX (PRIMARY)
          WHERE issuer = ? AND subject = ? AND organization_id = ? AND unit_id = ? AND permission_code = ? FOR UPDATE`, [issuer, leadSubject, organizationId, unitId, overrideKey])
        : await reader.execute<RowDataPacket[]>(`SELECT effect FROM law_unit_role_profile_permission_overrides FORCE INDEX (PRIMARY)
          WHERE organization_id = ? AND unit_id = ? AND profile_code = ? AND permission_code = ? FOR UPDATE`, [organizationId, unitId, 'lead', overrideKey]);
      expect(rows).toHaveLength(0);
      await writer.query('SET SESSION innodb_lock_wait_timeout = 1');
      await writer.beginTransaction();
      await expect(revoke(writer, testCase)).rejects.toMatchObject({ code: 'ER_LOCK_WAIT_TIMEOUT' });
      await writer.rollback();
      await reader.rollback();
      await writer.beginTransaction();
      await expect(revoke(writer, testCase)).resolves.toBeDefined();
      await writer.rollback();
    } finally {
      await reader.rollback();
      await writer.rollback();
      await writer.query('SET SESSION innodb_lock_wait_timeout = ?', [timeoutRows[0]!.seconds]);
      reader.release(); writer.release();
    }
  });

  it.each(conflictCases.flatMap((testCase) => [true, false].map((commit) => ({ ...testCase, commit }))))
  ('uses the committed current $label value after a competing transaction (commit=$commit)', async (testCase) => {
    await resetConflict(testCase);
    const writer = await pool.getConnection();
    await writer.beginTransaction();
    await revoke(writer, testCase);
    let sent!: () => void;
    const querySent = new Promise<void>((resolve) => { sent = resolve; });
    const signaledPool = { getConnection: async () => {
      const real = await pool.getConnection();
      return new Proxy(real, { get(target, prop) {
        if (prop === 'execute') return (sql: string, params: unknown[]) => {
          const result = target.execute(sql, params);
          if (sql.includes('FROM law_user_unit_assignments a JOIN law_user_unit_roles')) sent();
          return result;
        };
        const value = Reflect.get(target, prop, target);
        return typeof value === 'function' ? value.bind(target) : value;
      } }) as PoolConnection;
    } } as unknown as Pool;
    const isolated = new ProductionPolicyService(signaledPool, new AuthorizationService(pool, 'integration-secret-that-is-at-least-32-bytes'));
    const creating = isolated.create(lead, values).then(() => null, (error: unknown) => error);
    try {
      await querySent;
      if (testCase.commit) await writer.commit(); else await writer.rollback();
      const result = await creating;
      if (testCase.commit) expect(result).toBeInstanceOf(AuthorizationDeniedError);
      else expect(result).toBeNull();
    } finally { await writer.rollback(); writer.release(); await resetConflict({ ...testCase, present: false }); }
  });

  it('uses complete primary keys for locked authorization inputs', async () => {
    await resetConflict({ label: 'absent individual deny', table: 'user', present: false });
    const queries: Array<[string, string[]]> = [
      [`EXPLAIN SELECT status FROM law_module_entitlements FORCE INDEX (PRIMARY) WHERE organization_id = ? AND module_code = ? FOR UPDATE`, [organizationId, 'fokus_law']],
      [`EXPLAIN SELECT effect FROM law_user_permission_overrides FORCE INDEX (PRIMARY) WHERE issuer = ? AND subject = ? AND organization_id = ? AND unit_id = ? AND permission_code = ? FOR UPDATE`, [issuer, leadSubject, organizationId, unitId, overrideKey]],
      [`EXPLAIN SELECT effect FROM law_unit_role_profile_permission_overrides FORCE INDEX (PRIMARY) WHERE organization_id = ? AND unit_id = ? AND profile_code = ? AND permission_code = ? FOR UPDATE`, [organizationId, unitId, 'lead', overrideKey]],
    ];
    try {
      for (const [sql, params] of queries) {
        const [rows] = await pool.execute<Array<RowDataPacket & { key: string | null; Extra: string | null }>>(sql, params);
        // The optimizer may report a missing unique key as an impossible const row.
        // Preserve the actual plan in the runner log; insertion contention is tested separately.
        console.info('EXPLAIN absent/current synthetic key:', sql, JSON.stringify(rows));
        if (rows[0]?.key === null) expect(rows[0]?.Extra).toMatch(/no matching row in const table/i);
        else expect(rows[0]?.key, JSON.stringify(rows)).toBe('PRIMARY');
      }
      await pool.execute(`INSERT INTO law_user_permission_overrides (issuer, subject, organization_id, unit_id, permission_code, effect)
        VALUES (?, ?, ?, ?, ?, 'grant')`, [issuer, leadSubject, organizationId, unitId, overrideKey]);
      await pool.execute(`INSERT INTO law_unit_role_profile_permission_overrides (organization_id, unit_id, profile_code, permission_code, effect)
        VALUES (?, ?, 'lead', ?, 'grant')`, [organizationId, unitId, overrideKey]);
      for (const [sql, params] of queries) {
        const [rows] = await pool.execute<Array<RowDataPacket & { key: string }>>(sql, params);
        console.info('EXPLAIN present synthetic key:', sql, JSON.stringify(rows));
        expect(rows[0]?.key, JSON.stringify(rows)).toBe('PRIMARY');
      }
    } finally { await resetConflict({ label: 'absent individual deny', table: 'user', present: false }); }
  });

  it('rolls back policy writes when a lock wait times out', async () => {
    await resetConflict(conflictCases[0]);
    const before = await countVersions();
    const writer = await pool.getConnection();
    await writer.beginTransaction();
    await revoke(writer, conflictCases[0]);
    const disposablePool = createLawDatabase({ host: process.env.LAW_DATABASE_HOST!, port: Number(process.env.LAW_DATABASE_PORT),
      database: process.env.LAW_DATABASE_NAME!, user: process.env.LAW_DATABASE_USER!, password: process.env.LAW_DATABASE_PASSWORD! });
    const timedPool = { getConnection: async () => {
      const connection = await disposablePool.getConnection();
      await connection.query('SET SESSION innodb_lock_wait_timeout = 1');
      return connection;
    } } as unknown as Pool;
    try {
      const isolated = new ProductionPolicyService(timedPool, new AuthorizationService(pool, 'integration-secret-that-is-at-least-32-bytes'));
      await expect(isolated.create(lead, values)).rejects.toMatchObject({ code: 'ER_LOCK_WAIT_TIMEOUT' });
    } finally { await writer.rollback(); writer.release(); await disposablePool.end(); }
    expect(await countVersions()).toBe(before);
  });

  it('rolls back when the database reports a deadlock', async () => {
    const before = await countVersions();
    const failingPool = { getConnection: async () => {
      const real = await pool.getConnection();
      return new Proxy(real, { get(target, prop) {
        if (prop === 'execute') return (sql: string, params: unknown[]) => {
          if (sql.includes('INSERT INTO law_audit_events')) throw Object.assign(new Error('synthetic deadlock'), { code: 'ER_LOCK_DEADLOCK' });
          return target.execute(sql, params);
        };
        const value = Reflect.get(target, prop, target);
        return typeof value === 'function' ? value.bind(target) : value;
      } }) as PoolConnection;
    } } as unknown as Pool;
    const isolated = new ProductionPolicyService(failingPool, new AuthorizationService(pool, 'integration-secret-that-is-at-least-32-bytes'));
    await expect(isolated.create(lead, values)).rejects.toMatchObject({ code: 'ER_LOCK_DEADLOCK' });
    expect(await countVersions()).toBe(before);
  });

  it('rolls back a version if the entitlement expires before the final check', async () => {
    const before = await countVersions();
    await pool.execute(`UPDATE law_module_entitlements SET valid_until = CURRENT_TIMESTAMP(3) + INTERVAL 60 SECOND
      WHERE organization_id = ? AND module_code = 'fokus_law'`, [organizationId]);
    const clockPool = createLawDatabase({ host: process.env.LAW_DATABASE_HOST!, port: Number(process.env.LAW_DATABASE_PORT),
      database: process.env.LAW_DATABASE_NAME!, user: process.env.LAW_DATABASE_USER!, password: process.env.LAW_DATABASE_PASSWORD! });
    let advanced = false;
    const shiftedPool = { getConnection: async () => {
      const real = await clockPool.getConnection();
      return new Proxy(real, { get(target, prop) {
        if (prop === 'execute') return async (sql: string, params: unknown[]) => {
          if (sql.includes('INSERT INTO law_production_policy_versions')) {
            await target.query('SET timestamp = UNIX_TIMESTAMP() + 120');
            advanced = true;
          }
          return target.execute(sql, params);
        };
        const value = Reflect.get(target, prop, target);
        return typeof value === 'function' ? value.bind(target) : value;
      } }) as PoolConnection;
    } } as unknown as Pool;
    try {
      const isolated = new ProductionPolicyService(shiftedPool, new AuthorizationService(pool, 'integration-secret-that-is-at-least-32-bytes'));
      await expect(isolated.create(lead, values)).rejects.toBeInstanceOf(AuthorizationDeniedError);
      expect(advanced).toBe(true);
      expect(await countVersions()).toBe(before);
    } finally {
      await clockPool.end();
      await pool.execute(`UPDATE law_module_entitlements SET valid_until = NULL WHERE organization_id = ? AND module_code = 'fokus_law'`, [organizationId]);
    }
  });

  it('allows a different organization to commit while the first organization is paused', async () => {
    const otherOrg = 'policy-isolation-org';
    const otherSubject = 'policy-isolation-lead';
    await pool.execute(`INSERT INTO law_organizations (organization_id, display_name) VALUES (?, 'Synthetic isolation')`, [otherOrg]);
    await pool.execute(`INSERT INTO law_units (organization_id, unit_id, display_name) VALUES (?, ?, 'Synthetic unit')`, [otherOrg, unitId]);
    await pool.execute(`INSERT INTO law_module_entitlements (organization_id, module_code, status) VALUES (?, 'fokus_law', 'active')`, [otherOrg]);
    await pool.execute(`INSERT INTO law_user_unit_assignments (issuer, subject, organization_id, unit_id, status) VALUES (?, ?, ?, ?, 'active')`, [issuer, otherSubject, otherOrg, unitId]);
    await pool.execute(`INSERT INTO law_user_unit_roles (issuer, subject, organization_id, unit_id, role_code, status) VALUES (?, ?, ?, ?, 'lead', 'active')`, [issuer, otherSubject, otherOrg, unitId]);
    await pool.execute(`INSERT INTO law_user_unit_role_profiles (issuer, subject, organization_id, unit_id, profile_key, role_code)
      VALUES (?, ?, ?, ?, 'lead', 'lead')`, [issuer, otherSubject, otherOrg, unitId]);
    const otherSession: LawSession = { ...session(otherSubject), tenant: { organizationId: otherOrg, unitId } };
    let release!: () => void;
    let reached!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const held = new Promise<void>((resolve) => { reached = resolve; });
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
    const first = new ProductionPolicyService(delayedPool, new AuthorizationService(pool, 'integration-secret-that-is-at-least-32-bytes')).create(lead, values);
    await held;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const result = await Promise.race([
        service.create(otherSession, values),
        new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('other organization did not progress')), 15_000); }),
      ]);
      expect(result.id).toBeTruthy();
    } finally { if (timer) clearTimeout(timer); release(); }
    await first;
  });

  it('rolls back version and audit when MySQL selects the service as a real deadlock victim', async () => {
    const beforeVersions = await countVersions();
    const auditCount = async () => {
      const [rows] = await pool.execute<Array<RowDataPacket & { n: number }>>(`SELECT COUNT(*) AS n FROM law_audit_events
        WHERE organization_id = ? AND unit_id = ? AND actor_issuer = ? AND actor_subject = ? AND action_code = 'work.production_policy.created'`,
      [organizationId, unitId, issuer, leadSubject]);
      return Number(rows[0]!.n);
    };
    const beforeAudit = await auditCount();
    await pool.query('CREATE TABLE law_test_policy_deadlock_weight (id INT PRIMARY KEY, n INT NOT NULL) ENGINE=InnoDB');
    const writer = await pool.getConnection();
    let release!: () => void;
    let reached!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const held = new Promise<void>((resolve) => { reached = resolve; });
    try {
      await pool.query('INSERT INTO law_test_policy_deadlock_weight (id, n) VALUES ' + Array.from({ length: 32 }, (_, index) => `(${index}, 0)`).join(','));
      await writer.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
      await writer.beginTransaction();
      await writer.query('UPDATE law_test_policy_deadlock_weight SET n = n + 1');
      await writer.query("SELECT event_id FROM law_audit_events FORCE INDEX (PRIMARY) WHERE event_id >= '' FOR UPDATE");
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
      const creating = new ProductionPolicyService(delayedPool, new AuthorizationService(pool, 'integration-secret-that-is-at-least-32-bytes'))
        .create(lead, values).then(() => null, (error: unknown) => error);
      await held;
      const waitingWriter = writer.execute(`UPDATE law_organizations SET display_name = display_name WHERE organization_id = ?`, [organizationId]);
      release();
      expect(await creating).toMatchObject({ code: 'ER_LOCK_DEADLOCK' });
      await waitingWriter;
      await writer.rollback();
      expect(await countVersions()).toBe(beforeVersions);
      expect(await auditCount()).toBe(beforeAudit);
    } finally {
      release();
      await writer.rollback();
      writer.release();
      await pool.query('DROP TABLE IF EXISTS law_test_policy_deadlock_weight');
    }
  });
});
