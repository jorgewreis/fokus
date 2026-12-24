import { describe, expect, it, vi } from 'vitest';
import type { Pool } from 'mysql2/promise';
import { AuthorizationService, InvalidAssignmentError, resolveLawAuthorization } from '../src/authorization.js';

type Target = { issuer: string; subject: string; role: 'server' };
const session = {
  issuer: 'https://identity-a.example', subject: 'lead', tenant: { organizationId: 'org', unitId: 'unit' },
} as Parameters<AuthorizationService['changeWorkAssignment']>[0];

function fixture(targets: Target[]) {
  const execute = vi.fn(async (sql: string, values?: unknown[]) => {
    if (sql.includes('state.is_terminal AS terminal, wi.assignee_subject')) return [[{ spaceId: 'space', terminal: 0, assigneeSubject: null, pending: 0 }], []];
    if (sql.includes('JOIN law_processes AS p')) return [[{ processId: 'process', confidentialityLevel: 0 }], []];
    if (sql.includes('UPDATE law_work_items')) return [{ affectedRows: 1, values }, []];
    if (sql.includes('INSERT INTO law_audit_events')) return [{ affectedRows: 1 }, []];
    // A tarefa não é de assinatura: nada a acompanhar na troca de responsável.
    if (sql.includes('v.is_signature = TRUE')) return [[], []];
    throw new Error(`Unexpected transactional query: ${sql}`);
  });
  const connection = { beginTransaction: vi.fn(), commit: vi.fn(), rollback: vi.fn(), release: vi.fn(), execute };
  const pool = {
    execute: vi.fn(async (sql: string) => {
      if (!sql.includes('SELECT issuer, subject, role_code AS role FROM law_user_unit_roles')) throw new Error('Unexpected query');
      const limit = Number(/LIMIT\s+(\d+)/i.exec(sql)?.[1] ?? targets.length);
      return [targets.slice(0, limit), []];
    }),
    getConnection: vi.fn(async () => connection),
  };
  const service = new AuthorizationService(pool as unknown as Pool, 'test-secret-that-is-at-least-thirty-two-bytes');
  vi.spyOn(service, 'resolve').mockResolvedValue(resolveLawAuthorization({
    role: 'lead', entitlementActive: true, overrides: [],
    policies: { assignment_changes_enabled: true, assignments_require_confirmation: false }, substitute: false,
  }));
  return { service, pool, connection };
}

describe('manual assignment with subject collisions', () => {
  it('preserves assignment for a unique identity and stores its actual issuer', async () => {
    const { service, connection } = fixture([{ issuer: 'https://identity-b.example', subject: 'person', role: 'server' }]);
    await expect(service.changeWorkAssignment(session, 'task', 'person', true)).resolves.toBeUndefined();
    const update = connection.execute.mock.calls.find(([sql]) => sql.includes('UPDATE law_work_items'));
    expect(update?.[1]?.[5]).toBe('https://identity-b.example');
    expect(update?.[1]?.[6]).toBe('person');
    expect(connection.commit).toHaveBeenCalledOnce();
  });

  it('rejects a missing identity before opening a transaction', async () => {
    const { service, pool } = fixture([]);
    await expect(service.changeWorkAssignment(session, 'task', 'person', true)).rejects.toBeInstanceOf(InvalidAssignmentError);
    expect(pool.getConnection).not.toHaveBeenCalled();
  });

  it('rejects the same subject on two active issuers without modifying the task', async () => {
    const { service, pool } = fixture([
      { issuer: 'https://identity-a.example', subject: 'person', role: 'server' },
      { issuer: 'https://identity-b.example', subject: 'person', role: 'server' },
    ]);
    await expect(service.changeWorkAssignment(session, 'task', 'person', true)).rejects.toBeInstanceOf(InvalidAssignmentError);
    expect(pool.getConnection).not.toHaveBeenCalled();
  });
});