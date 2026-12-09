import Fastify, { type FastifyInstance } from 'fastify';
import type { LawSession } from '@fokus/auth';
import type { Pool } from 'mysql2/promise';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AuthorizationService } from '../src/authorization.js';
import { createLawDatabase } from '../src/database.js';
import { registerWorkListingRoutes, WorkListingService } from '../src/work-listing.js';

const issuer = 'https://cloud.synthetic.test';
const session = { issuer, subject: 'lead-synthetic', tenant: { organizationId: 'synthetic-org', unitId: 'synthetic-unit' } } as LawSession;

describe('assignment candidate route', () => {
  let app: FastifyInstance;
  afterEach(async () => { await app?.close(); });
  function build(permissions: string[]) {
    app = Fastify();
    app.decorateRequest('lawSession', null);
    app.addHook('onRequest', async (request) => { request.lawSession = session; });
    app.decorate('authorizationService', { resolve: async () => ({ role: 'lead', moduleEnabled: true,
      permissions, policies: {}, substitute: false }) } as unknown as AuthorizationService);
    const service = new WorkListingService({} as Pool);
    service.listAssignmentCandidates = vi.fn(async () => [{ subject: 'person', displayName: 'Pessoa', role: 'server', openTasks: 2 }]);
    service.listMembers = vi.fn(async () => [{ subject: 'same', displayName: 'Primeira', role: 'server' },
      { subject: 'same', displayName: 'Segunda', role: 'server' }]);
    registerWorkListingRoutes(app, {} as Pool, service);
    return service;
  }
  it('requires work.assign, as the existing members endpoint does', async () => {
    const service = build(['work.read']);
    expect((await app.inject('/workspaces/space/assignment-candidates?purpose=manual')).statusCode).toBe(403);
    expect(service.listAssignmentCandidates).not.toHaveBeenCalled();
  });
  it('requires a supported explicit purpose and does not cache', async () => {
    const service = build(['work.assign']);
    expect((await app.inject('/workspaces/space/assignment-candidates')).statusCode).toBe(400);
    expect((await app.inject('/workspaces/space/assignment-candidates?purpose=unknown')).statusCode).toBe(400);
    const response = await app.inject('/workspaces/space/assignment-candidates?purpose=creation_rule');
    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.json()).toEqual([{ subject: 'person', displayName: 'Pessoa', role: 'server', openTasks: 2 }]);
    expect(service.listAssignmentCandidates).toHaveBeenCalledWith(session, 'space', 'creation_rule');
  });
  it('keeps the existing members endpoint unchanged', async () => {
    const service = build(['work.assign']);
    const response = await app.inject('/workspaces/space/members');
    expect(response.json()).toEqual([{ subject: 'same', displayName: 'Primeira', role: 'server' },
      { subject: 'same', displayName: 'Segunda', role: 'server' }]);
    expect(service.listMembers).toHaveBeenCalledOnce();
    expect(service.listAssignmentCandidates).not.toHaveBeenCalled();
  });
});

const mysql = process.env.LAW_MYSQL_INTEGRATION === '1';
if (mysql && (process.env.LAW_DATABASE_HOST !== '127.0.0.1' || process.env.LAW_DATABASE_NAME !== 'fokus_law_test'
  || process.env.LAW_DATABASE_USER !== 'fokus_law_test' || !process.env.LAW_TEST_RUN_ID?.startsWith('rei517-'))) {
  throw new Error('Candidate integration requires the isolated official MySQL runner.');
}
(mysql ? describe : describe.skip)('assignment candidates in disposable MySQL', () => {
  it('handles issuer collisions, inactive rows and tenant isolation using the real database collation', async () => {
    const pool = createLawDatabase({ host: process.env.LAW_DATABASE_HOST!, port: Number(process.env.LAW_DATABASE_PORT),
      database: process.env.LAW_DATABASE_NAME!, user: process.env.LAW_DATABASE_USER!, password: process.env.LAW_DATABASE_PASSWORD! });
    const connection = await pool.getConnection();
    const organizationId = 'synthetic-org';
    const unitId = 'synthetic-unit';
    const spaceId = 'candidate-test-space';
    const otherIssuer = 'https://candidate-other.synthetic';
    const db = { execute: connection.execute.bind(connection) } as unknown as Pool;
    const service = new WorkListingService(db);
    const member = async (memberIssuer: string, subject: string, unit = unitId, assignmentStatus = 'active', roleStatus = 'active', org = organizationId, role = 'server') => {
      await connection.execute(`INSERT INTO law_user_unit_assignments (issuer, subject, organization_id, unit_id, status, display_name)
        VALUES (?, ?, ?, ?, ?, ?)`, [memberIssuer, subject, org, unit, assignmentStatus, subject]);
      await connection.execute(`INSERT INTO law_user_unit_roles (issuer, subject, organization_id, unit_id, role_code, status)
        VALUES (?, ?, ?, ?, ?, ?)`, [memberIssuer, subject, org, unit, role, roleStatus]);
      await connection.execute(`INSERT INTO law_user_unit_role_profiles (issuer, subject, organization_id, unit_id, profile_key, role_code)
        VALUES (?, ?, ?, ?, ?, ?)`, [memberIssuer, subject, org, unit, role, role]);
    };
    try {
      await connection.beginTransaction();
      await connection.execute(`INSERT INTO law_work_spaces (organization_id, unit_id, space_id, code, name, status)
        VALUES (?, ?, ?, 'candidate-test', 'Candidates', 'active')`, [organizationId, unitId, spaceId]);
      await connection.execute(`INSERT INTO law_organizations (organization_id, display_name, status) VALUES ('candidate-other-org', 'Other', 'active')`);
      await connection.execute(`INSERT INTO law_units (organization_id, unit_id, display_name, status) VALUES ('candidate-other-org', ?, 'Other', 'active')`, [unitId]);
      await member(issuer, 'candidate-local');
      await member(issuer, 'candidate-judge', unitId, 'active', 'active', organizationId, 'judge');
      await member(otherIssuer, 'candidate-foreign');
      await member(issuer, 'candidate-collision'); await member(otherIssuer, 'candidate-collision');
      await member(issuer, 'candidate-role-inactive'); await member(otherIssuer, 'candidate-role-inactive', unitId, 'active', 'suspended');
      await member(issuer, 'candidate-assignment-inactive'); await member(otherIssuer, 'candidate-assignment-inactive', unitId, 'suspended', 'active');
      await member(issuer, 'candidate-cross-unit'); await member(otherIssuer, 'candidate-cross-unit', 'other-unit');
      await member(issuer, 'candidate-cross-org'); await member(otherIssuer, 'candidate-cross-org', unitId, 'active', 'active', 'candidate-other-org');
      await member(issuer, 'candidate-padded'); await member(otherIssuer, 'candidate-padded ');
      const selected = async (purpose: 'manual' | 'creation_rule') => (await service.listAssignmentCandidates(session, spaceId, purpose))
        .map((row) => row.subject).filter((subject) => subject.startsWith('candidate-')).sort();
      expect(await selected('manual')).toEqual(['candidate-cross-org', 'candidate-cross-unit', 'candidate-foreign', 'candidate-judge', 'candidate-local', 'candidate-role-inactive']);
      expect(await selected('creation_rule')).toEqual(['candidate-assignment-inactive', 'candidate-cross-org', 'candidate-cross-unit', 'candidate-judge', 'candidate-local', 'candidate-role-inactive']);
      const local = (await service.listAssignmentCandidates(session, spaceId, 'creation_rule')).find((row) => row.subject === 'candidate-local');
      expect(local?.openTasks).toBe(0);
      const members = (await service.listMembers(session, spaceId)).filter((row) => row.subject === 'candidate-collision');
      expect(members).toHaveLength(2);
      await expect(service.listAssignmentCandidates({ ...session, tenant: { ...session.tenant, unitId: 'other-unit' } }, spaceId, 'manual'))
        .rejects.toThrow();
    } finally { await connection.rollback(); connection.release(); await pool.end(); }
  }, 30_000);
});
