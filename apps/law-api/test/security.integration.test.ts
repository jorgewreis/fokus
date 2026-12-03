import type { LawSession } from '@fokus/auth';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { AuthorizationDeniedError, AuthorizationService } from '../src/authorization.js';
import { createLawDatabase } from '../src/database.js';

const integration = process.env.LAW_MYSQL_INTEGRATION === '1' ? describe : describe.skip;
const issuer = 'https://cloud.synthetic.test';
const sessionFor = (subject: string, unitId = 'synthetic-unit'): LawSession => ({
  issuer,
  subject,
  issuedAt: Date.now(),
  authenticatedAt: Date.now(),
  mfaVerifiedAt: Date.now(),
  mfaMethods: ['totp'],
  tenant: { organizationId: 'synthetic-org', unitId },
});

integration('isolated MySQL security regression checks', () => {
  let pool: Pool;
  let authorization: AuthorizationService;

  beforeAll(() => {
    pool = createLawDatabase({
      host: process.env.LAW_DATABASE_HOST!,
      port: Number(process.env.LAW_DATABASE_PORT),
      database: process.env.LAW_DATABASE_NAME!,
      user: process.env.LAW_DATABASE_USER!,
      password: process.env.LAW_DATABASE_PASSWORD!,
    });
    authorization = new AuthorizationService(pool);
  });

  afterAll(async () => pool?.end());

  it('denies assignment changes for a server profile and writes no privileged audit event', async () => {
    const server = sessionFor('server-synthetic');
    await expect(authorization.changeWorkAssignment(server, 'work-synthetic', 'lead-synthetic', true))
      .rejects.toBeInstanceOf(AuthorizationDeniedError);
    const [items] = await pool.execute<Array<RowDataPacket & { assignee_subject: string }>>(`
      SELECT assignee_subject FROM law_work_items
      WHERE organization_id = ? AND unit_id = ? AND work_item_id = ?`,
    [server.tenant.organizationId, server.tenant.unitId, 'work-synthetic']);
    const [events] = await pool.execute<Array<RowDataPacket & { count: number }>>(`
      SELECT COUNT(*) AS count FROM law_audit_events WHERE resource_id = ?`, ['work-synthetic']);
    expect(items[0]?.assignee_subject).toBe('server-synthetic');
    expect(Number(events[0]?.count)).toBe(0);
  });

  it('confirms an assignment and writes an actor- and unit-scoped audit event atomically', async () => {
    const lead = sessionFor('lead-synthetic');
    await authorization.changeWorkAssignment(lead, 'work-synthetic', 'server-synthetic', true);
    const [items] = await pool.execute<Array<RowDataPacket & { assignee_subject: string; assignment_confirmed_by_subject: string | null }>>(`
      SELECT assignee_subject, assignment_confirmed_by_subject FROM law_work_items
      WHERE organization_id = ? AND unit_id = ? AND work_item_id = ?`,
    [lead.tenant.organizationId, lead.tenant.unitId, 'work-synthetic']);
    const [events] = await pool.execute<Array<RowDataPacket & { action_code: string; actor_subject: string; event_data: { confirmed: boolean } }>>(`
      SELECT action_code, actor_subject, event_data FROM law_audit_events
      WHERE organization_id = ? AND unit_id = ? AND resource_id = ?`,
    [lead.tenant.organizationId, lead.tenant.unitId, 'work-synthetic']);
    expect(items[0]?.assignee_subject).toBe('server-synthetic');
    expect(items[0]?.assignment_confirmed_by_subject).toBe('lead-synthetic');
    expect(events).toHaveLength(1);
    expect(events[0]?.action_code).toBe('work.assignment.confirmed');
    expect(events[0]?.actor_subject).toBe('lead-synthetic');
    expect(events[0]?.event_data).toMatchObject({ assigneeSubject: 'server-synthetic', confirmed: true });
  });

  it('keeps confidentiality labels within the tenant scope and rejects levels outside zero to five', async () => {
    const lead = sessionFor('lead-synthetic');
    const [visible] = await pool.execute<Array<RowDataPacket & { unit_id: string; confidentiality_level: number }>>(`
      SELECT unit_id, confidentiality_level FROM law_work_items
      WHERE organization_id = ? AND unit_id = ? AND work_item_id = ?`,
    [lead.tenant.organizationId, lead.tenant.unitId, 'work-synthetic']);
    const [otherUnit] = await pool.execute<Array<RowDataPacket & { unit_id: string; confidentiality_level: number }>>(`
      SELECT unit_id, confidentiality_level FROM law_work_items
      WHERE organization_id = ? AND unit_id = ? AND work_item_id = ?`,
    [lead.tenant.organizationId, 'other-unit', 'work-synthetic']);
    expect(visible).toEqual([{ unit_id: 'synthetic-unit', confidentiality_level: 3 }]);
    expect(otherUnit).toEqual([{ unit_id: 'other-unit', confidentiality_level: 5 }]);
    await expect(pool.execute(`UPDATE law_work_items SET confidentiality_level = 6
      WHERE organization_id = ? AND unit_id = ? AND work_item_id = ?`,
    [lead.tenant.organizationId, lead.tenant.unitId, 'work-synthetic'])).rejects.toMatchObject({ code: 'ER_CHECK_CONSTRAINT_VIOLATED' });
  });
});
