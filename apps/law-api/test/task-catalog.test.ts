import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';
import type { Pool } from 'mysql2/promise';
import type { LawSession } from '@fokus/auth';
import { resolveLawAuthorization, type AuthorizationService, type LawRole } from '../src/authorization.js';
import { registerTaskCatalogRoutes } from '../src/task-catalog.js';

const session: LawSession = {
  issuer: 'https://cloud.synthetic.test', subject: 'synthetic-actor', cpfHash: 'a'.repeat(64), issuedAt: Date.now(), authenticatedAt: Date.now(),
  mfaVerifiedAt: Date.now(), mfaMethods: ['totp'], tenant: { organizationId: 'synthetic-org', unitId: 'synthetic-unit' },
};

function buildApp(role: LawRole, options: { typeExists?: boolean; memberExists?: boolean } = {}) {
  const updates: unknown[][] = [];
  let assignee: string | null = null;
  const execute = async (sql: string, values: unknown[] = []) => {
    if (sql.includes('SELECT status FROM law_work_spaces')) return [[{ status: 'active' }], []];
    if (sql.includes('FOR UPDATE')) return [options.typeExists === false ? [] : [{ item_type_id: 'type' }], []];
    if (sql.includes('FOR SHARE')) return [options.memberExists === false ? [] : [{ subject: values[1] }], []];
    if (sql.includes('UPDATE law_work_item_types')) {
      updates.push(values);
      assignee = values[1] as string | null;
      return [{ affectedRows: 1 }, []];
    }
    if (sql.includes('INSERT INTO law_audit_events')) return [{ affectedRows: 1 }, []];
    if (sql.includes('FROM law_work_item_types')) {
      return [[{ id: 'type', code: 'task', name: 'Tarefa', workflowId: 'workflow', defaultAssignmentMode: 'rule',
        defaultAssigneeSubject: assignee }], []];
    }
    return [[], []];
  };
  const connection = { beginTransaction: async () => {}, commit: async () => {}, rollback: async () => {}, release: () => {}, execute };
  const app = Fastify();
  app.decorate('authorizationService', {
    resolve: async () => resolveLawAuthorization({ role, entitlementActive: true, overrides: [], policies: {}, substitute: false }),
  } as unknown as AuthorizationService);
  app.addHook('onRequest', async (request) => { Object.assign(request, { lawSession: session }); });
  registerTaskCatalogRoutes(app, { execute, getConnection: async () => connection } as unknown as Pool);
  const put = (payload: object) => app.inject({ method: 'PUT', url: '/workspaces/space/task-types/type/default-assignee', payload });
  return { put, updates };
}

describe('Task type default assignee', () => {
  it('lets the lead define and clear the default assignee', async () => {
    const { put, updates } = buildApp('lead');
    const defined = await put({ assigneeSubject: 'synthetic-server' });
    expect(defined.statusCode).toBe(200);
    expect(defined.json().taskTypes[0].defaultAssigneeSubject).toBe('synthetic-server');
    const cleared = await put({ assigneeSubject: null });
    expect(cleared.statusCode).toBe(200);
    expect(cleared.json().taskTypes[0].defaultAssigneeSubject).toBeNull();
    expect(updates.map((values) => values.slice(0, 2))).toEqual([[session.issuer, 'synthetic-server'], [null, null]]);
  });

  it('denies a server profile and rejects invalid targets without writing', async () => {
    const denied = buildApp('server');
    expect((await denied.put({ assigneeSubject: 'synthetic-server' })).statusCode).toBe(403);
    const outsider = buildApp('lead', { memberExists: false });
    expect((await outsider.put({ assigneeSubject: 'outsider' })).statusCode).toBe(422);
    const missing = buildApp('lead', { typeExists: false });
    expect((await missing.put({ assigneeSubject: null })).statusCode).toBe(404);
    expect((await buildApp('lead').put({})).statusCode).toBe(400);
    expect([...denied.updates, ...outsider.updates, ...missing.updates]).toEqual([]);
  });
});
