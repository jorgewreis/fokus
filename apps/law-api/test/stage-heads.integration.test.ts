import type { LawSession } from '@fokus/auth';
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createLawDatabase } from '../src/database.js';
import { ExpeditionService } from '../src/expeditions.js';
import { ProcessService } from '../src/processes.js';
import { SignatureService } from '../src/signatures.js';

const enabled = process.env.LAW_MYSQL_INTEGRATION === '1';
if (enabled && (process.env.LAW_DATABASE_HOST !== '127.0.0.1'
  || process.env.LAW_DATABASE_NAME !== 'fokus_law_test' || process.env.LAW_DATABASE_USER !== 'fokus_law_test'
  || !process.env.LAW_TEST_RUN_ID?.startsWith('rei517-'))) {
  throw new Error('Stage head integration requires the isolated official MySQL runner.');
}
const integration = enabled ? describe : describe.skip;
const issuer = 'https://cloud.synthetic.test';
const org = 'synthetic-org';
const space = 'stage-heads-synthetic';
const session = (subject: string, unitId: string): LawSession => ({
  issuer, subject, cpfHash: 'a'.repeat(64), issuedAt: Date.now(), authenticatedAt: Date.now(), mfaVerifiedAt: Date.now(),
  mfaMethods: ['totp'], tenant: { organizationId: org, unitId },
});
const cnj = (sequence: string) => `${sequence}-${String(98n - (BigInt(`${sequence}2026805000100`) % 97n)).padStart(2, '0')}.2026.8.05.0001`;

integration('stage head writer in isolated MySQL', { timeout: 30_000 }, () => {
  let pool: Pool;
  let service: ExpeditionService;
  const units = ['synthetic-unit', 'other-unit'] as const;
  const tasks: Record<string, string> = {};
  const sigTasks: Record<string, string> = {};
  const rollbackTasks: Record<string, string> = {};
  const head = async (unit: string, id: string) => {
    const [rows] = await pool.execute<Array<RowDataPacket & { eventId: string; taskId: string; target: string }>>(`SELECT
      head.event_id AS eventId, h.work_item_id AS taskId, s.code AS target FROM law_work_item_stage_heads AS head
      JOIN law_work_item_stage_history AS h ON h.organization_id = head.organization_id AND h.unit_id = head.unit_id
        AND h.space_id = head.space_id AND h.event_id = head.event_id AND h.work_item_id = head.work_item_id
      JOIN law_workflow_states AS s ON s.organization_id = h.organization_id AND s.unit_id = h.unit_id
        AND s.space_id = h.space_id AND s.workflow_id = h.workflow_id AND s.state_id = h.to_state_id
      WHERE head.organization_id = ? AND head.unit_id = ? AND head.space_id = ? AND head.work_item_id = ?`, [org, unit, space, id]);
    return rows[0];
  };
  beforeAll(async () => {
    pool = createLawDatabase({ host: process.env.LAW_DATABASE_HOST!, port: Number(process.env.LAW_DATABASE_PORT),
      database: process.env.LAW_DATABASE_NAME!, user: process.env.LAW_DATABASE_USER!, password: process.env.LAW_DATABASE_PASSWORD! });
    service = new ExpeditionService(pool);
    for (const [index, unit] of units.entries()) {
      const server = session('server-synthetic', unit);
      await pool.execute(`INSERT INTO law_work_spaces (organization_id, unit_id, space_id, code, name, status)
        VALUES (?, ?, ?, ?, ?, 'active')`, [org, unit, space, 'stage-heads', 'Stage heads']);
      await service.initializeCatalog(server, space);
      const processCnj = cnj(`982000${index + 1}`);
      await new ProcessService(pool).createOrReuse(server, 'server', { cnj: processCnj, defendantName: 'Pessoa sintética', confidentialityLevel: 0 });
      const create = (title: string) => service.createStandaloneTask(server, 'server', space, {
        processCnj, title, assigneeSubject: 'server-synthetic', dueInDays: 2,
      });
      tasks[unit] = (await create('Tarefa causal')).id;
      sigTasks[unit] = (await create('Tarefa assinatura')).id;
      rollbackTasks[unit] = (await create('Tarefa rollback')).id;
    }
  }, 60_000);
  afterAll(async () => pool?.end());

  it('advances the head atomically for successive stages and isolates units sharing a workspace code', async () => {
    const firstUnit = units[0];
    const otherUnit = units[1];
    expect(await head(firstUnit, tasks[firstUnit]!)).toBeUndefined();
    await service.transitionTask(session('server-synthetic', firstUnit), 'server', space, tasks[firstUnit]!, 'in_progress');
    const first = await head(firstUnit, tasks[firstUnit]!);
    expect(first).toMatchObject({ taskId: tasks[firstUnit], target: 'in_progress' });
    expect(await head(otherUnit, tasks[otherUnit]!)).toBeUndefined();
    await service.transitionTask(session('server-synthetic', otherUnit), 'server', space, tasks[otherUnit]!, 'in_progress');
    const other = await head(otherUnit, tasks[otherUnit]!);
    expect(other).toMatchObject({ taskId: tasks[otherUnit], target: 'in_progress' });
    await service.transitionTask(session('server-synthetic', firstUnit), 'server', space, tasks[firstUnit]!, 'completed');
    const second = await head(firstUnit, tasks[firstUnit]!);
    expect(second).toMatchObject({ taskId: tasks[firstUnit], target: 'completed' });
    expect(second!.eventId).not.toBe(first!.eventId);
    expect((await head(otherUnit, tasks[otherUnit]!))!.eventId).toBe(other!.eventId);
  });

  it('rolls back state and history when writing the head fails', async () => {
    const unit = units[0];
    const failingPool = {
      getConnection: async () => {
        const real = await pool.getConnection();
        return new Proxy(real, { get(target, prop) {
          if (prop === 'execute') return (sql: string, params: unknown[]) => {
            if (sql.includes('INSERT INTO law_work_item_stage_heads')) {
              return target.execute(sql.replace('law_work_item_stage_heads', 'law_stage_heads_absent_synthetic'), params);
            }
            return target.execute(sql, params);
          };
          const value = Reflect.get(target, prop, target);
          return typeof value === 'function' ? value.bind(target) : value;
        } }) as PoolConnection;
      },
    } as unknown as Pool;
    const taskId = rollbackTasks[unit]!;
    await expect(new ExpeditionService(failingPool).transitionTask(session('server-synthetic', unit), 'server', space, taskId, 'in_progress'))
      .rejects.toThrow(/doesn.t exist/i);
    expect(await head(unit, taskId)).toBeUndefined();
    const [rows] = await pool.execute<Array<RowDataPacket & { stage: string; events: number }>>(`SELECT s.code AS stage,
      (SELECT COUNT(*) FROM law_work_item_stage_history h WHERE h.organization_id = wi.organization_id AND h.unit_id = wi.unit_id
        AND h.space_id = wi.space_id AND h.work_item_id = wi.work_item_id) AS events
      FROM law_work_items wi JOIN law_workflow_states s ON s.organization_id = wi.organization_id AND s.unit_id = wi.unit_id
        AND s.space_id = wi.space_id AND s.workflow_id = wi.workflow_id AND s.state_id = wi.state_id
      WHERE wi.organization_id = ? AND wi.unit_id = ? AND wi.space_id = ? AND wi.work_item_id = ?`, [org, unit, space, taskId]);
    expect(rows[0]).toMatchObject({ stage: 'pending', events: 0 });
  });

  it('updates the same head when the signer concludes a task', async () => {
    const unit = units[0];
    const judge = session('stage-heads-judge', unit);
    await pool.execute(`INSERT INTO law_user_unit_assignments (issuer, subject, organization_id, unit_id, status)
      VALUES (?, ?, ?, ?, 'active')`, [issuer, judge.subject, org, unit]);
    await pool.execute(`INSERT INTO law_user_unit_roles (issuer, subject, organization_id, unit_id, role_code, status)
      VALUES (?, ?, ?, ?, 'judge', 'active')`, [issuer, judge.subject, org, unit]);
    await pool.execute(`INSERT INTO law_user_unit_role_profiles (issuer, subject, organization_id, unit_id, profile_key, role_code)
      VALUES (?, ?, ?, ?, 'judge', 'judge')`, [issuer, judge.subject, org, unit]);
    const signatures = new SignatureService(pool);
    await signatures.saveSettings(session('lead-synthetic', unit), space, { signerSubject: judge.subject, systemName: 'Sistema sintético' });
    const taskId = sigTasks[unit]!;
    await service.transitionTask(session('server-synthetic', unit), 'server', space, taskId, 'awaiting_signature');
    const before = await head(unit, taskId);
    expect(before?.target).toBe('awaiting_signature');
    const request = (await signatures.pending(judge, 'judge', space)).find((item) => item.workItemId === taskId);
    expect(request).toBeDefined();
    await service.completeSignature(judge, 'judge', space, request!.id);
    const after = await head(unit, taskId);
    expect(after?.target).toBe('completed');
    expect(after!.eventId).not.toBe(before!.eventId);
  });
});