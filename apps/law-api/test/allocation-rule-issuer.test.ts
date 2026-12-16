import type { LawSession } from '@fokus/auth';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { describe, expect, it, vi } from 'vitest';
import { AllocationService, NoAllocationCandidateError } from '../src/allocation.js';
import { AllocationRuleService, InvalidAllocationRuleError, resolveRuleAssignee } from '../src/allocation-rules.js';
import { resolveLawAuthorization } from '../src/authorization.js';
import { createLawDatabase } from '../src/database.js';
import { ExpeditionService } from '../src/expeditions.js';

const issuer = 'https://issuer-a.synthetic';
const session = { issuer, subject: 'lead', tenant: { organizationId: 'org', unitId: 'unit' } } as LawSession;
const publicProcess = { processId: 'process', confidentialityLevel: 0 };
type Rule = { criterion: 'user' | 'role'; issuer: string | null; subject: string | null; role: 'server' | null; active: number };
const userRule = (selectedIssuer: string | null, active = 1): Rule => ({ criterion: 'user', issuer: selectedIssuer, subject: 'person', role: null, active });

function fixture(rule: Rule | null, options: { memberActive?: boolean; included?: boolean; absent?: string[] } = {}) {
  const execute = vi.fn(async (sql: string) => {
    if (sql.includes('FROM law_allocation_rules')) return [rule ? [rule] : [], []];
    if (sql.includes('FROM law_staff_absences')) return [(options.absent ?? []).map((subject) => ({ subject })), []];
    if (sql.includes('SELECT time_zone AS timeZone FROM law_units')) return [[{ timeZone: 'America/Bahia' }], []];
    if (sql.includes('FROM law_work_item_types WHERE')) return [[{ subject: 'default-person' }], []];
    if (sql.includes('SELECT r.subject') && sql.includes('LEFT JOIN')) return [[{ subject: 'role-person' }], []];
    if (sql.includes('SELECT r.role_code AS role')) return [options.memberActive === false ? [] : [{ role: 'server' }], []];
    if (sql.includes('FROM law_process_inclusions')) return [options.included ? [{ ok: 1 }] : [], []];
    if (sql.includes('SELECT wi.item_type_id AS itemTypeId')) return [[{ itemTypeId: 'type', assigneeSubject: null,
      pending: 0, terminal: 0, processId: 'process', confidentialityLevel: 0 }], []];
    throw new Error(`Unexpected query: ${sql}`);
  });
  const connection = { execute, beginTransaction: vi.fn(), commit: vi.fn(), rollback: vi.fn(), release: vi.fn() };
  const pool = { getConnection: vi.fn(async () => connection) } as unknown as Pool;
  return { execute, connection, pool };
}

describe('allocation rule issuer', () => {
  it('selects the same-issuer active user', async () => {
    const f = fixture(userRule(issuer));
    await expect(resolveRuleAssignee(f.connection as never, session, 'space', 'type', publicProcess)).resolves.toBe('person');
    const ruleRead = f.execute.mock.calls.find(([sql]) => sql.includes('FROM law_allocation_rules'));
    expect(ruleRead?.[0]).toContain('assignee_issuer AS issuer');
  });

  it('does not indicate someone who is absent today (REI-718)', async () => {
    const f = fixture(userRule(issuer), { absent: ['person'] });
    await expect(resolveRuleAssignee(f.connection as never, session, 'space', 'type', publicProcess)).resolves.toBeUndefined();
    const absenceRead = f.execute.mock.calls.find(([sql]) => sql.includes('FROM law_staff_absences'));
    expect(absenceRead?.[1]).toEqual(['org', 'unit', expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/)]);
  });

  it('accepts a rule from a different issuer when that is the session issuer', async () => {
    const otherIssuer = 'https://issuer-b.synthetic';
    const f = fixture(userRule(otherIssuer));
    await expect(resolveRuleAssignee(f.connection as never, { ...session, issuer: otherIssuer }, 'space', 'type', publicProcess))
      .resolves.toBe('person');
  });

  it.each(['https://issuer-b.synthetic', null])('refuses a user rule with a different or missing issuer: %s', async (selectedIssuer) => {
    const f = fixture(userRule(selectedIssuer));
    await expect(resolveRuleAssignee(f.connection as never, session, 'space', 'type', publicProcess)).resolves.toBeUndefined();
    expect(f.execute).toHaveBeenCalledOnce();
    expect(f.execute.mock.calls.some(([sql]) => /UPDATE|INSERT|default_assignee_subject/.test(sql))).toBe(false);
  });

  it('retains an inactive rule without silently falling back', async () => {
    const f = fixture(userRule(issuer, 0));
    await expect(resolveRuleAssignee(f.connection as never, session, 'space', 'type', publicProcess)).resolves.toBeUndefined();
    expect(f.execute).toHaveBeenCalledOnce();
  });

  it('rejects an inactive member and a member without confidential process access', async () => {
    const inactive = fixture(userRule(issuer), { memberActive: false });
    await expect(resolveRuleAssignee(inactive.connection as never, session, 'space', 'type', publicProcess)).resolves.toBeUndefined();
    const secret = fixture(userRule(issuer));
    await expect(resolveRuleAssignee(secret.connection as never, session, 'space', 'type', { ...publicProcess, confidentialityLevel: 2 }))
      .resolves.toBeUndefined();
    expect(secret.execute.mock.calls.some(([sql]) => sql.includes('law_process_inclusions'))).toBe(true);
  });

  it('keeps role-based and default allocation when no user rule applies', async () => {
    const role = fixture({ criterion: 'role', issuer: null, subject: null, role: 'server', active: 1 });
    await expect(resolveRuleAssignee(role.connection as never, session, 'space', 'type', publicProcess)).resolves.toBe('role-person');
    const fallback = fixture(null);
    await expect(resolveRuleAssignee(fallback.connection as never, session, 'space', 'type', publicProcess)).resolves.toBe('default-person');
  });

  it('rolls back allocation instead of writing a colliding subject from another issuer', async () => {
    const f = fixture(userRule('https://issuer-b.synthetic'));
    const authorization = resolveLawAuthorization({ role: 'lead', entitlementActive: true, overrides: [],
      policies: { assignment_changes_enabled: true }, substitute: false })!;
    await expect(new AllocationService(f.pool).allocate(session, authorization, 'space', 'task', 'rule'))
      .rejects.toBeInstanceOf(NoAllocationCandidateError);
    expect(f.connection.rollback).toHaveBeenCalledOnce();
    expect(f.connection.commit).not.toHaveBeenCalled();
    expect(f.execute.mock.calls.some(([sql]) => /UPDATE law_work_items|INSERT INTO law_audit_events/.test(sql))).toBe(false);
  });
});

describe('editing an existing person rule', () => {
  function editFixture(currentIssuer: string | null) {
    const execute = vi.fn(async (sql: string) => {
      if (sql.includes('SELECT space_id FROM law_work_spaces')) return [[{ id: 'space' }], []];
      if (sql.includes('SELECT criterion, assignee_issuer AS issuer')) return [[{ criterion: 'user', issuer: currentIssuer }], []];
      if (sql.includes('SELECT item_type_id FROM law_work_item_types')) return [[{ item_type_id: 'type' }], []];
      if (sql.includes('SELECT r.subject FROM law_user_unit_roles')) return [[{ subject: 'person' }], []];
      if (sql.includes('SELECT ar.rule_id AS id')) return [[{ id: 'rule', taskTypeId: 'type', taskTypeName: 'Tipo', criterion: 'user',
        assigneeSubject: 'person', assigneeName: 'Pessoa', role: null, active: 1, updatedAt: new Date('2027-01-01T00:00:00Z') }], []];
      if (sql.includes('UPDATE law_allocation_rules') || sql.includes('INSERT INTO law_audit_events')) return [{ affectedRows: 1 }, []];
      throw new Error(`Unexpected query: ${sql}`);
    });
    const connection = { execute, beginTransaction: vi.fn(), commit: vi.fn(), rollback: vi.fn(), release: vi.fn() };
    const service = new AllocationRuleService({ getConnection: async () => connection } as unknown as Pool);
    return { service, connection, execute };
  }
  const input = { taskTypeId: 'type', criterion: 'user' as const, assigneeSubject: 'person' };

  it.each(['https://issuer-b.synthetic', null])('rejects editing a person rule for issuer %s', async (selectedIssuer) => {
    const f = editFixture(selectedIssuer);
    await expect(f.service.update(session, 'space', 'rule', input)).rejects.toBeInstanceOf(InvalidAllocationRuleError);
    expect(f.connection.rollback).toHaveBeenCalledOnce();
    expect(f.connection.commit).not.toHaveBeenCalled();
    expect(f.execute.mock.calls.some(([sql]) => /UPDATE law_allocation_rules|INSERT INTO law_audit_events/.test(sql))).toBe(false);
    const locked = f.execute.mock.calls.find(([sql]) => sql.includes('assignee_issuer AS issuer'));
    expect(locked?.[0]).toContain('FOR UPDATE');
  });

  it('preserves editing and audit for a rule in the session issuer', async () => {
    const f = editFixture(issuer);
    await expect(f.service.update(session, 'space', 'rule', input)).resolves.toMatchObject({ id: 'rule' });
    expect(f.connection.commit).toHaveBeenCalledOnce();
    expect(f.execute.mock.calls.some(([sql]) => sql.includes('UPDATE law_allocation_rules'))).toBe(true);
    expect(f.execute.mock.calls.some(([sql]) => sql.includes('INSERT INTO law_audit_events'))).toBe(true);
  });

  it('preserves status changes for a rule from a different issuer', async () => {
    const f = editFixture('https://issuer-b.synthetic');
    await expect(f.service.setActive(session, 'space', 'rule', false)).resolves.toMatchObject({ id: 'rule' });
    expect(f.connection.commit).toHaveBeenCalledOnce();
    expect(f.execute.mock.calls.some(([sql]) => sql.includes('UPDATE law_allocation_rules SET active'))).toBe(true);
  });
});

const integrationEnabled = process.env.LAW_MYSQL_INTEGRATION === '1';
if (integrationEnabled && (process.env.LAW_DATABASE_HOST !== '127.0.0.1' || process.env.LAW_DATABASE_NAME !== 'fokus_law_test'
  || process.env.LAW_DATABASE_USER !== 'fokus_law_test' || !process.env.LAW_TEST_RUN_ID?.startsWith('rei517-'))) {
  throw new Error('Issuer integration test requires the isolated official MySQL runner.');
}
const integration = integrationEnabled ? describe : describe.skip;
integration('allocation rule issuer in disposable MySQL', () => {
  it('does not substitute a different issuer with the same subject', async () => {
    const pool = createLawDatabase({ host: process.env.LAW_DATABASE_HOST!, port: Number(process.env.LAW_DATABASE_PORT),
      database: process.env.LAW_DATABASE_NAME!, user: process.env.LAW_DATABASE_USER!, password: process.env.LAW_DATABASE_PASSWORD! });
    const issuerA = 'https://cloud.synthetic.test';
    const issuerB = 'https://other-issuer.synthetic.test';
    const scope = { organizationId: 'synthetic-org', unitId: 'synthetic-unit' };
    const actor = { ...session, issuer: issuerA, subject: 'lead-synthetic', tenant: scope };
    // A suíte prepara a própria regra: roda num banco recém-semeado, sem depender do que outra suíte deixou.
    const spaceId = 'allocation-issuer-synthetic';
    const lead: LawSession = { issuer: issuerA, subject: 'lead-synthetic', cpfHash: 'a'.repeat(64), issuedAt: Date.now(), authenticatedAt: Date.now(),
      mfaVerifiedAt: Date.now(), mfaMethods: ['totp'], tenant: scope };
    await pool.execute(`INSERT INTO law_work_spaces (organization_id, unit_id, space_id, code, name, status)
      VALUES (?, ?, ?, 'allocation-issuer', 'Allocation Issuer', 'active')`, [scope.organizationId, scope.unitId, spaceId]);
    await new ExpeditionService(pool).initializeCatalog(lead, spaceId);
    const allocationRules = new AllocationRuleService(pool);
    const taskTypeId = (await allocationRules.list(lead, spaceId)).taskTypes[0]!.id;
    await allocationRules.create(lead, spaceId, { taskTypeId, criterion: 'user', assigneeSubject: 'lead-synthetic' });
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [rules] = await connection.execute<Array<RowDataPacket & { typeId: string; ruleId: string }>>(`SELECT
        item_type_id AS typeId, rule_id AS ruleId FROM law_allocation_rules WHERE organization_id = ? AND unit_id = ?
        AND space_id = ? AND active = 1 LIMIT 1`, [scope.organizationId, scope.unitId, spaceId]);
      expect(rules).toHaveLength(1);
      await connection.execute(`INSERT INTO law_user_unit_assignments (issuer, subject, organization_id, unit_id, status)
        VALUES (?, 'lead-synthetic', ?, ?, 'active')`, [issuerB, scope.organizationId, scope.unitId]);
      await connection.execute(`INSERT INTO law_user_unit_roles (issuer, subject, organization_id, unit_id, role_code, status)
        VALUES (?, 'lead-synthetic', ?, ?, 'lead', 'active')`, [issuerB, scope.organizationId, scope.unitId]);
      await connection.execute(`INSERT INTO law_user_unit_role_profiles (issuer, subject, organization_id, unit_id, profile_key, role_code)
        VALUES (?, 'lead-synthetic', ?, ?, 'lead', 'lead')`, [issuerB, scope.organizationId, scope.unitId]);
      await connection.execute(`UPDATE law_allocation_rules SET criterion = 'user', assignee_issuer = ?, assignee_subject = 'lead-synthetic', role_code = NULL
        WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND rule_id = ?`, [issuerB, scope.organizationId, scope.unitId, spaceId, rules[0]!.ruleId]);
      await expect(resolveRuleAssignee(connection, actor, spaceId, rules[0]!.typeId, publicProcess)).resolves.toBeUndefined();
      await expect(resolveRuleAssignee(connection, { ...actor, issuer: issuerB }, spaceId, rules[0]!.typeId, publicProcess)).resolves.toBe('lead-synthetic');
    } finally { await connection.rollback(); connection.release(); await pool.end(); }
  }, 30_000);
});
