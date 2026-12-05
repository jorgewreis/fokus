import { describe, expect, it } from 'vitest';
import { AuthorizationDeniedError, AuthorizationService, canReadProcess, hasLawPermission, resolveLawAuthorization } from '../src/authorization.js';
import type { Pool } from 'mysql2/promise';

describe('Law role authorization', () => {
  it('applies the three profiles separately from module entitlement', () => {
    const administrator = resolveLawAuthorization({ role: 'administrator', entitlementActive: true, overrides: [], policies: {}, substitute: false })!;
    const lead = resolveLawAuthorization({ role: 'lead', entitlementActive: true, overrides: [], policies: {}, substitute: false })!;
    const server = resolveLawAuthorization({ role: 'server', entitlementActive: true, overrides: [], policies: {}, substitute: false })!;
    const judge = resolveLawAuthorization({ role: 'judge', entitlementActive: true, overrides: [], policies: {}, substitute: false })!;

    expect(hasLawPermission(administrator, 'profiles.manage')).toBe(true);
    expect(hasLawPermission(lead, 'work.assign')).toBe(true);
    expect(hasLawPermission(lead, 'unit.policies.manage')).toBe(false);
    expect(hasLawPermission(lead, 'work.catalog.manage')).toBe(true);
    expect(hasLawPermission(server, 'work.read')).toBe(true);
    expect(hasLawPermission(server, 'process.create')).toBe(true);
    expect(hasLawPermission(server, 'work.catalog.manage')).toBe(false);
    expect(hasLawPermission(server, 'work.assign')).toBe(false);
    expect(hasLawPermission(judge, 'process.inclusions.manage')).toBe(true);
    expect(hasLawPermission(administrator, 'process.inclusions.manage')).toBe(false);
  });

  it('requires an explicit process inclusion for grades 2–5 even for the creator or an administrator', () => {
    const session = { issuer: 'https://cloud.example', subject: 'creator', tenant: { organizationId: 'org', unitId: 'unit' } } as never;
    const process = { confidentialityLevel: 3, createdByIssuer: session.issuer, createdBySubject: session.subject };
    expect(canReadProcess(process, session, 'server')).toBe(false);
    expect(canReadProcess(process, session, 'administrator')).toBe(false);
    expect(canReadProcess({ ...process, hasActiveInclusion: true }, session, 'server')).toBe(true);
    expect(canReadProcess({ ...process, hasActiveInclusion: true }, session, 'administrator')).toBe(false);
    expect(canReadProcess({ ...process, hasActiveInclusion: true, hasTimeLimitedInclusion: true }, session, 'administrator')).toBe(true);
    expect(canReadProcess({ ...process, hasActiveInclusion: true }, session, 'administrator')).toBe(false);
  });

  it('lets the magistrate and the lead read every grade without an inclusion', () => {
    const session = { issuer: 'https://cloud.example', subject: 'someone', tenant: { organizationId: 'org', unitId: 'unit' } } as never;
    for (const confidentialityLevel of [0, 1, 2, 3, 4, 5]) {
      expect(canReadProcess({ confidentialityLevel }, session, 'judge')).toBe(true);
      expect(canReadProcess({ confidentialityLevel }, session, 'lead')).toBe(true);
    }
    expect(canReadProcess({ confidentialityLevel: 1 }, session, 'server')).toBe(true);
    expect(canReadProcess({ confidentialityLevel: 1 }, session, 'administrator')).toBe(false);
  });

  it('denies business access when the module entitlement is inactive, even for an administrator', () => {
    const snapshot = resolveLawAuthorization({ role: 'administrator', entitlementActive: false, overrides: [], policies: {}, substitute: false })!;
    expect(snapshot.permissions).toContain('work.assign');
    expect(hasLawPermission(snapshot, 'work.assign')).toBe(false);
  });

  it('applies explicit denials while keeping high-impact profile grants role-bound', () => {
    const snapshot = resolveLawAuthorization({
      role: 'lead', entitlementActive: true,
      overrides: [
        { permission: 'work.assign', effect: 'deny' },
        { permission: 'profiles.manage', effect: 'grant' },
      ], policies: {}, substitute: false,
    })!;
    expect(hasLawPermission(snapshot, 'work.assign')).toBe(false);
    expect(hasLawPermission(snapshot, 'profiles.manage')).toBe(false);
  });

  it('limits a designated substitute to temporary assignment and confirmation authority', () => {
    const snapshot = resolveLawAuthorization({ role: 'server', entitlementActive: true, overrides: [], policies: {}, substitute: true })!;
    expect(hasLawPermission(snapshot, 'work.assign')).toBe(true);
    expect(hasLawPermission(snapshot, 'work.confirm_assignment')).toBe(true);
    expect(hasLawPermission(snapshot, 'profiles.manage')).toBe(false);
  });

  it('does not create authorization for identities without an assigned profile', () => {
    expect(resolveLawAuthorization({ role: null, entitlementActive: true, overrides: [], policies: {}, substitute: false })).toBeNull();
  });

  it('rejects assignment changes on the server for a server profile', async () => {
    const calls: string[] = [];
    const pool = {
      async execute(sql: string) {
        calls.push(sql);
        if (sql.includes('SELECT r.role_code')) return [[{ role: 'server', moduleEnabled: 1 }], []];
        if (sql.includes('law_user_permission_overrides')) return [[], []];
        if (sql.includes('law_unit_policies')) return [[], []];
        if (sql.includes('law_unit_substitutes')) return [[], []];
        return [[], []];
      },
    } as unknown as Pool;
    const service = new AuthorizationService(pool, 'test-secret-that-is-at-least-thirty-two-bytes');
    const session = {
      issuer: 'https://cloud.example', subject: 'server-1',
      tenant: { organizationId: 'org-1', unitId: 'unit-1' },
    } as Parameters<AuthorizationService['changeWorkAssignment']>[0];

    await expect(service.changeWorkAssignment(session, 'work-1', 'server-2', true)).rejects.toBeInstanceOf(AuthorizationDeniedError);
    expect(calls.some((sql) => sql.includes('UPDATE law_work_items'))).toBe(false);
  });

  it('does not let server profiles grant process inclusions', async () => {
    const calls: string[] = [];
    const pool = {
      async execute(sql: string) {
        calls.push(sql);
        if (sql.includes('SELECT r.role_code')) return [[{ role: 'server', moduleEnabled: 1 }], []];
        if (sql.includes('law_user_permission_overrides')) return [[], []];
        if (sql.includes('law_unit_policies')) return [[], []];
        if (sql.includes('law_unit_substitutes')) return [[], []];
        return [[], []];
      },
    } as unknown as Pool;
    const service = new AuthorizationService(pool, 'test-secret-that-is-at-least-thirty-two-bytes');
    const session = {
      issuer: 'https://cloud.example', subject: 'server-1', tenant: { organizationId: 'org-1', unitId: 'unit-1' },
    } as Parameters<AuthorizationService['grantProcessInclusion']>[0];
    await expect(service.grantProcessInclusion(session, 'process-1', 'server-2', null))
      .rejects.toBeInstanceOf(AuthorizationDeniedError);
    expect(calls.some((sql) => sql.includes('INSERT INTO law_process_inclusions'))).toBe(false);
  });
});
