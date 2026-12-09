import type { LawSession } from '@fokus/auth';
import type { Pool, PoolConnection } from 'mysql2/promise';
import { describe, expect, it, vi } from 'vitest';
import { AuthorizationService } from '../src/authorization.js';

const session = { issuer: 'https://identity.synthetic', subject: 'person', tenant: { organizationId: 'org', unitId: 'unit' } } as LawSession;
function database() {
  return { execute: vi.fn(async (sql: string) => sql.includes('SELECT r.role_code')
    ? [[{ role: 'lead', moduleEnabled: 1 }], []] : [[], []]) };
}

describe('authorization resolution database', () => {
  it('uses an explicit connection for every read instead of the pool', async () => {
    const pool = database();
    const connection = database();
    const service = new AuthorizationService(pool as unknown as Pool, 'test-secret-that-is-at-least-thirty-two-bytes');
    await expect(service.resolve(session, connection as unknown as PoolConnection)).resolves.toMatchObject({ role: 'lead', moduleEnabled: true });
    expect(connection.execute).toHaveBeenCalledTimes(7);
    expect(pool.execute).not.toHaveBeenCalled();
  });
  it('keeps the original pool behavior when no connection is supplied', async () => {
    const pool = database();
    const service = new AuthorizationService(pool as unknown as Pool, 'test-secret-that-is-at-least-thirty-two-bytes');
    await expect(service.resolve(session)).resolves.toMatchObject({ role: 'lead', moduleEnabled: true });
    expect(pool.execute).toHaveBeenCalledTimes(7);
  });
});