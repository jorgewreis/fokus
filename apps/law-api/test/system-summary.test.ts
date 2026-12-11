import type { LawSession } from '@fokus/auth';
import type { Pool } from 'mysql2/promise';
import { describe, expect, it } from 'vitest';
import { AuthorizationDeniedError, AuthorizationService } from '../src/authorization.js';

const session = { issuer: 'https://id.example', subject: 'user-1', tenant: { organizationId: 'org-1', unitId: 'unit-1' } } as unknown as LawSession;
const now = new Date('2026-12-10T12:00:00.000Z');

function build(permissions: string[]) {
  const queries: string[] = [];
  const pool = {
    execute: async (sql: string) => {
      queries.push(sql);
      if (sql.includes('law_user_unit_assignments')) return [[{ active: '7', suspended: '1', withoutCpf: '2' }], []];
      if (sql.includes('law_unit_role_profiles')) return [[{ total: 3 }], []];
      return [[{ total: 5 }], []];
    },
  } as unknown as Pool;
  const service = new AuthorizationService(pool, 'secret');
  service.resolve = async () => ({ role: 'lead', moduleEnabled: true, permissions, policies: {}, substitute: false }) as never;
  return { service, queries };
}

describe('system summary for the home panel', () => {
  it('counts users, profiles and recent access changes for a profile with both permissions', async () => {
    const { service } = build(['profiles.read', 'audit.read']);
    expect(await service.summary(session, now)).toEqual({
      members: 7, suspended: 1, withoutCpf: 2, profiles: 7, accessChanges: 5, generatedAt: now.toISOString(),
    });
  });

  it('leaves the audit number empty and never queries the audit table without audit.read', async () => {
    const { service, queries } = build(['profiles.read']);
    const result = await service.summary(session, now);
    expect(result.accessChanges).toBeNull();
    expect(result.members).toBe(7);
    expect(queries.some((sql) => sql.includes('law_audit_events'))).toBe(false);
  });

  it('leaves users and profiles empty without profiles.read', async () => {
    const { service, queries } = build(['audit.read']);
    const result = await service.summary(session, now);
    expect(result).toMatchObject({ members: null, suspended: null, withoutCpf: null, profiles: null, accessChanges: 5 });
    expect(queries.some((sql) => sql.includes('law_user_unit_assignments'))).toBe(false);
  });

  it('refuses a profile with neither permission', async () => {
    const { service } = build(['work.read']);
    await expect(service.summary(session, now)).rejects.toBeInstanceOf(AuthorizationDeniedError);
  });
});
