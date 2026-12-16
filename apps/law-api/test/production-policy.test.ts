import type { LawSession } from '@fokus/auth';
import type { Pool } from 'mysql2/promise';
import { describe, expect, it, vi } from 'vitest';
import { AuthorizationDeniedError, AuthorizationService, resolveLawAuthorization, type LawRole } from '../src/authorization.js';
import { InvalidProductionPolicyError, ProductionPolicyService, type ProductionPolicyValues } from '../src/production-policy.js';

const session = { issuer: 'https://identity.synthetic', subject: 'lead', tenant: { organizationId: 'org', unitId: 'unit' } } as LawSession;
const values: ProductionPolicyValues = {
  pendingLimit: 8,
  complexityWeightsTenths: { '1': 2, '2': 4, '3': 6, '4': 8, '5': 10 },
  taskPriorityWeightsTenths: { low: 2, medium: 4, high: 6, urgent: 8, critical: 10 },
  defaultComplexityLevel: 2,
};
const id = '123e4567-e89b-42d3-a456-426614174000';

type Options = { role?: LawRole; memberActive?: boolean; unitActive?: boolean; orgActive?: boolean; denyCatalog?: boolean; auditFailure?: boolean };
function fixture(options: Options = {}) {
  const role = options.role ?? 'lead';
  const execute = vi.fn(async (sql: string, params: unknown[]) => {
    if (sql.includes('FROM law_organizations')) return [options.orgActive === false ? [] : [{ ok: 1 }], []];
    if (sql.includes('FROM law_units')) return [options.unitActive === false ? [] : [{ ok: 1 }], []];
    if (sql.includes('FROM law_user_unit_assignments a JOIN law_user_unit_roles')) {
      return [options.memberActive === false ? [] : [{ role, profileCode: role }], []];
    }
    if (sql.includes('FROM law_module_entitlements')) return [[{ active: 1 }], []];
    if (sql.includes('FROM law_unit_role_profile_permission_overrides')) return [[], []];
    if (sql.includes('FROM law_unit_role_profiles')) return [[], []];
    if (sql.includes('FROM law_user_permission_overrides')) return [options.denyCatalog ? [{ effect: 'deny' }] : [], []];
    if (sql.includes('INSERT INTO law_production_policy_versions')) return [{ affectedRows: 1 }, []];
    if (sql.includes('INSERT INTO law_audit_events')) {
      if (options.auditFailure) throw new Error('synthetic audit failure');
      return [{ affectedRows: 1 }, []];
    }
    if (sql.includes('FROM law_production_policy_versions')) {
      const found = params[0] === 'org' && params[1] === 'unit' && params[2] === id;
      return [found ? [{ pendingLimit: 8, complexityWeightsTenths: JSON.stringify(values.complexityWeightsTenths),
        taskPriorityWeightsTenths: values.taskPriorityWeightsTenths, defaultComplexityLevel: 2 }] : [], []];
    }
    throw new Error(`Unexpected query: ${sql}`);
  });
  const connection = { query: vi.fn(), beginTransaction: vi.fn(), execute, commit: vi.fn(), rollback: vi.fn(), release: vi.fn() };
  const pool = { getConnection: vi.fn(async () => connection) };
  const authorization = new AuthorizationService(pool as unknown as Pool, 'test-secret-that-is-at-least-thirty-two-bytes');
  const resolve = vi.spyOn(authorization, 'resolve').mockResolvedValue(resolveLawAuthorization({ role,
    entitlementActive: true, overrides: options.denyCatalog ? [{ permission: 'work.catalog.manage', effect: 'deny' }] : [],
    policies: {}, substitute: false }));
  return { service: new ProductionPolicyService(pool as unknown as Pool, authorization), connection, pool, resolve };
}

describe('isolated production policy versions', () => {
  it.each(['lead', 'administrator'] as const)('creates a new immutable version with unit lock and audit for %s', async (role) => {
    const { service, connection, resolve } = fixture({ role });
    const created = await service.create(session, values);
    expect(created).toMatchObject(values);
    expect(created.id).toMatch(/^[0-9a-f-]{36}$/i);
    const calls = connection.execute.mock.calls;
    expect(calls[0]![0]).toContain('FROM law_organizations');
    expect(calls[0]![1]).toEqual(['org']);
    expect(calls[1]![0]).toContain('FROM law_units');
    expect(calls[0]![0]).toContain('FOR UPDATE');
    expect(calls[1]![1]).toEqual(['org', 'unit']);
    expect(calls[2]![0]).toContain('a.status = \'active\'');
    expect(resolve).not.toHaveBeenCalled();
    expect(connection.query).toHaveBeenCalledWith('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
    const insert = calls.find(([sql]) => sql.includes('INSERT INTO law_production_policy_versions'))!;
    expect(insert[1]).toEqual(['org', 'unit', created.id, 8, JSON.stringify(values.complexityWeightsTenths),
      JSON.stringify(values.taskPriorityWeightsTenths), 2, session.issuer, session.subject]);
    const audit = calls.find(([sql]) => sql.includes('INSERT INTO law_audit_events'))!;
    expect(audit[1].slice(1, 9)).toEqual(['org', 'unit', session.issuer, session.subject, 'work.production_policy.created', 'production_policy', created.id, JSON.stringify(values)]);
    expect(calls.some(([sql]) => /UPDATE law_production_policy_versions|law_production_policy_activation/.test(sql))).toBe(false);
    expect(connection.commit).toHaveBeenCalledOnce();
  });

  it.each([{ role: 'server' as const }, { role: 'judge' as const }, { memberActive: false }, { unitActive: false }, { orgActive: false }, { denyCatalog: true }])
  ('fails closed for unauthorized or inactive actor: %o', async (options) => {
    const { service, connection } = fixture(options);
    await expect(service.create(session, values)).rejects.toBeInstanceOf(AuthorizationDeniedError);
    expect(connection.execute.mock.calls.some(([sql]) => sql.includes('INSERT INTO law_production_policy_versions'))).toBe(false);
    expect(connection.rollback).toHaveBeenCalledOnce();
    expect(connection.commit).not.toHaveBeenCalled();
  });

  it.each([
    { ...values, pendingLimit: -1 }, { ...values, pendingLimit: 0.5 }, { ...values, pendingLimit: 4_294_967_296 },
    { ...values, defaultComplexityLevel: 0 }, { ...values, defaultComplexityLevel: 6 },
    { ...values, complexityWeightsTenths: { '1': 2, '2': 4, '3': 6, '4': 8 } },
    { ...values, taskPriorityWeightsTenths: { ...values.taskPriorityWeightsTenths, critical: NaN } },
    { ...values, organizationId: 'another-org' },
  ])('rejects invalid or spoofed values without opening a connection: %o', async (bad) => {
    const { service, pool } = fixture();
    await expect(service.create(session, bad)).rejects.toBeInstanceOf(InvalidProductionPolicyError);
    expect(pool.getConnection).not.toHaveBeenCalled();
  });

  it('rejects reading a policy to a server without querying the policy table', async () => {
    const { service, connection } = fixture({ role: 'server' });
    await expect(service.read(session, id)).rejects.toBeInstanceOf(AuthorizationDeniedError);
    expect(connection.execute.mock.calls.some(([sql]) => sql.includes('FROM law_production_policy_versions'))).toBe(false);
  });
  it('rolls back the version when its audit insert fails', async () => {
    const { service, connection } = fixture({ auditFailure: true });
    await expect(service.create(session, values)).rejects.toThrow('synthetic audit failure');
    expect(connection.rollback).toHaveBeenCalledOnce();
    expect(connection.commit).not.toHaveBeenCalled();
  });

  it('reads only the supplied session scope and returns null for a version in another unit', async () => {
    const { service, connection } = fixture();
    await expect(service.read(session, id)).resolves.toEqual({ id, ...values });
    const read = connection.execute.mock.calls.find(([sql]) => sql.includes('FROM law_production_policy_versions'))!;
    expect(read[1]).toEqual(['org', 'unit', id]);
    await expect(service.read({ ...session, tenant: { organizationId: 'org', unitId: 'other' } }, id)).resolves.toBeNull();
    expect(connection.execute.mock.calls.filter(([sql]) => sql.includes('FROM law_production_policy_versions')).at(-1)![1])
      .toEqual(['org', 'other', id]);
  });
});
