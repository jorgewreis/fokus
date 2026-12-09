import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPool, type Pool, type RowDataPacket } from 'mysql2/promise';
import { ProductionRepositoryError, transitionTaskWithProduction } from '../src/production-repository.js';
import type { ProductionScoreInput } from '../src/production-score.js';

const integration = process.env.LAW_MYSQL_INTEGRATION === '1' ? describe : describe.skip;
const issuer = 'https://cloud.synthetic.test';
const org = 'synthetic-org';
const space = 'space-synthetic';
const scope = (unitId: string) => ({ organizationId: org, unitId, spaceId: space });
const score: ProductionScoreInput = {
  completion: 'human', completedBy: 'lead-synthetic', taskPoints: 2, complexityCode: null, defaultComplexityCode: '2',
  complexityWeightsTenths: { '1': 2, '2': 4, '3': 6, '4': 8, '5': 10 }, taskPriorityWeightTenths: 6, processPriorityCount: 2,
};
const human = { kind: 'human' as const, competenceMonth: '2026-12-01', score };
const actor = { actorIssuer: issuer, actorSubject: 'lead-synthetic' };
const policyByUnit = new Map<string, string>();

integration('isolated MySQL causal production transition', { timeout: 30_000 }, () => {
  let pool: Pool;
  beforeAll(async () => {
    if (process.env.LAW_DATABASE_HOST !== '127.0.0.1' || process.env.LAW_DATABASE_NAME !== 'fokus_law_test'
      || process.env.LAW_DATABASE_USER !== 'fokus_law_test' || !process.env.LAW_TEST_RUN_ID?.startsWith('rei517-')) {
      throw new Error('Refusing non-disposable test database');
    }
    pool = createPool({ host: process.env.LAW_DATABASE_HOST, port: Number(process.env.LAW_DATABASE_PORT),
      user: process.env.LAW_DATABASE_USER, password: process.env.LAW_DATABASE_PASSWORD,
      database: process.env.LAW_DATABASE_NAME, connectionLimit: 4, timezone: 'Z' });
    for (const unit of ['synthetic-unit', 'other-unit']) {
      await pool.execute(`INSERT INTO law_workflow_states
        (organization_id, unit_id, space_id, workflow_id, state_id, code, name, category, position, is_terminal)
        VALUES (?, ?, ?, 'workflow-synthetic', 'state-done-test', 'done-test', 'Done', 'completed', 2, TRUE)`, [org, unit, space]);
      await pool.execute(`INSERT INTO law_workflow_transitions (organization_id, unit_id, space_id, workflow_id,
        transition_id, from_state_id, to_state_id, code, name) VALUES
        (?, ?, ?, 'workflow-synthetic', 'complete-test', 'state-open', 'state-done-test', 'complete-test', 'Complete'),
        (?, ?, ?, 'workflow-synthetic', 'reopen-test', 'state-done-test', 'state-open', 'reopen-test', 'Reopen')`,
      [org, unit, space, org, unit, space]);
      const policy = randomUUID();
      policyByUnit.set(unit, policy);
      await pool.execute(`INSERT INTO law_production_policy_versions
        (organization_id, unit_id, policy_version_id, pending_limit, complexity_weights_tenths, task_priority_weights_tenths,
         default_complexity_level, created_by_issuer, created_by_subject) VALUES (?, ?, ?, 8, ?, ?, 2, ?, 'lead-synthetic')`,
      [org, unit, policy, JSON.stringify(score.complexityWeightsTenths), JSON.stringify({ medium: 6 }), issuer]);
      await pool.execute(`INSERT INTO law_production_policy_activation (organization_id, unit_id, policy_version_id, counting_starts_at)
        VALUES (?, ?, ?, '2026-01-01 00:00:00.000')`, [org, unit, policy]);
    }
  });
  afterAll(async () => { await pool?.end(); });

  async function makeTask(unit: string) {
    const item = `repo-${randomUUID()}`;
    await pool.execute(`INSERT INTO law_work_items (organization_id, unit_id, space_id, work_item_id, item_type_id,
      workflow_id, state_id, title, confidentiality_level) VALUES (?, ?, ?, ?, 'type-synthetic', 'workflow-synthetic',
      'state-open', 'Synthetic production repository test', 0)`, [org, unit, space, item]);
    return item;
  }
  async function activeCredit(unit: string, eventId: string) {
    const [rows] = await pool.execute<Array<RowDataPacket & { n: number }>>(`SELECT COUNT(*) AS n FROM law_production_completions c
      LEFT JOIN law_production_reversals r ON r.organization_id = c.organization_id AND r.unit_id = c.unit_id
        AND r.space_id = c.space_id AND r.completion_event_id = c.completion_event_id
      WHERE c.organization_id = ? AND c.unit_id = ? AND c.space_id = ? AND c.completion_event_id = ?
        AND c.reversed_at IS NULL AND r.completion_event_id IS NULL`,
    [org, unit, space, eventId]);
    return Number(rows[0].n);
  }
  const complete = (item: string) => ({ ...actor, workItemId: item, toStateId: 'state-done-test', production: human });
  const reopen = (item: string) => ({ ...actor, workItemId: item, toStateId: 'state-open' });

  it('creates a head and scoped credit, rejects another unit, and reverses on reopening', async () => {
    const unit = 'synthetic-unit';
    const item = await makeTask(unit);
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const completion = await transitionTaskWithProduction(conn, scope(unit), complete(item));
      await conn.commit();
      expect(completion.credited).toBe(true);
      expect(await activeCredit(unit, completion.eventId)).toBe(1);
      const [heads] = await pool.execute<Array<RowDataPacket & { eventId: string }>>(`SELECT event_id AS eventId
        FROM law_work_item_stage_heads WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND work_item_id = ?`,
      [org, unit, space, item]);
      expect(heads[0].eventId).toBe(completion.eventId);
      await conn.beginTransaction();
      await expect(transitionTaskWithProduction(conn, scope('other-unit'), reopen(item))).rejects.toThrow(ProductionRepositoryError);
      await conn.rollback();
      await conn.beginTransaction();
      const reversal = await transitionTaskWithProduction(conn, scope(unit), reopen(item));
      await conn.commit();
      expect(reversal.reversed).toBe(true);
      expect(await activeCredit(unit, completion.eventId)).toBe(0);
      const [rows] = await pool.execute<Array<RowDataPacket & { reversal: string }>>(`SELECT reversal_event_id AS reversal
        FROM law_production_reversals WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND completion_event_id = ?`,
      [org, unit, space, completion.eventId]);
      expect(rows[0].reversal).toBe(reversal.eventId);
    } finally { await conn.rollback(); conn.release(); }
  });

  it('serializes concurrent transitions and never credits the same state change twice', async () => {
    const unit = 'synthetic-unit';
    const item = await makeTask(unit);
    const first = await pool.getConnection(); const second = await pool.getConnection();
    try {
      await first.beginTransaction(); await second.beginTransaction();
      const result = await transitionTaskWithProduction(first, scope(unit), complete(item));
      let settled = false;
      const attempt = transitionTaskWithProduction(second, scope(unit), complete(item)).finally(() => { settled = true; });
      await new Promise((resolve) => setTimeout(resolve, 150));
      expect(settled).toBe(false);
      await first.commit();
      await expect(attempt).rejects.toThrow(ProductionRepositoryError);
      await second.rollback();
      expect(await activeCredit(unit, result.eventId)).toBe(1);
    } finally { await first.rollback(); await second.rollback(); first.release(); second.release(); }
  });

  it('rolls back the task, event, head and credit together', async () => {
    const unit = 'synthetic-unit'; const item = await makeTask(unit); const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const result = await transitionTaskWithProduction(conn, scope(unit), complete(item));
      await conn.rollback();
      expect(await activeCredit(unit, result.eventId)).toBe(0);
      const [rows] = await pool.execute<Array<RowDataPacket & { stateId: string; heads: number; events: number }>>(`SELECT wi.state_id AS stateId,
        (SELECT COUNT(*) FROM law_work_item_stage_heads h WHERE h.organization_id = wi.organization_id AND h.unit_id = wi.unit_id
          AND h.space_id = wi.space_id AND h.work_item_id = wi.work_item_id) AS heads,
        (SELECT COUNT(*) FROM law_work_item_stage_history h WHERE h.organization_id = wi.organization_id AND h.unit_id = wi.unit_id
          AND h.space_id = wi.space_id AND h.work_item_id = wi.work_item_id) AS events
        FROM law_work_items wi WHERE wi.organization_id = ? AND wi.unit_id = ? AND wi.space_id = ? AND wi.work_item_id = ?`,
      [org, unit, space, item]);
      expect(rows[0]).toMatchObject({ stateId: 'state-open', heads: 0, events: 0 });
    } finally { await conn.rollback(); conn.release(); }
  });

  it('uses causal heads instead of time order and reverses despite a regressed clock', async () => {
    const unit = 'synthetic-unit'; const item = await makeTask(unit); const oldEvent = randomUUID();
    await pool.execute(`INSERT INTO law_work_item_stage_history (organization_id, unit_id, space_id, event_id, work_item_id,
      workflow_id, from_state_id, to_state_id, actor_issuer, actor_subject, occurred_at)
      VALUES (?, ?, ?, ?, ?, 'workflow-synthetic', 'state-done-test', 'state-open', ?, 'lead-synthetic', '2037-01-01 00:00:00')`,
    [org, unit, space, oldEvent, item, issuer]);
    await pool.execute(`INSERT INTO law_work_item_stage_heads (organization_id, unit_id, space_id, work_item_id, event_id)
      VALUES (?, ?, ?, ?, ?)`, [org, unit, space, item, oldEvent]);
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const completion = await transitionTaskWithProduction(conn, scope(unit), complete(item));
      await conn.commit();
      expect(completion.credited).toBe(true);
      await pool.execute(`UPDATE law_production_completions SET completed_at = '2037-01-01 00:00:00'
        WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND completion_event_id = ?`, [org, unit, space, completion.eventId]);
      await conn.beginTransaction();
      const reversal = await transitionTaskWithProduction(conn, scope(unit), reopen(item));
      await conn.commit();
      expect(reversal.reversed).toBe(true);
      const [rows] = await pool.execute<Array<RowDataPacket & { ordered: number; eventId: string }>>(`SELECT
        r.reversed_at < c.completed_at AS ordered, r.reversal_event_id AS eventId FROM law_production_completions c
        JOIN law_production_reversals r ON r.organization_id = c.organization_id AND r.unit_id = c.unit_id
          AND r.space_id = c.space_id AND r.completion_event_id = c.completion_event_id
        WHERE c.organization_id = ? AND c.unit_id = ? AND c.space_id = ? AND c.completion_event_id = ?`, [org, unit, space, completion.eventId]);
      expect(Number(rows[0].ordered)).toBe(1);
      expect(rows[0].eventId).toBe(reversal.eventId);
    } finally { await conn.rollback(); conn.release(); }
  });

  it('does not retroactively credit events before activation and skips automatic completions without a person', async () => {
    const unit = 'other-unit'; const item = await makeTask(unit); const conn = await pool.getConnection();
    try {
      await pool.execute(`DELETE FROM law_production_policy_activation WHERE organization_id = ? AND unit_id = ?`, [org, unit]);
      await conn.beginTransaction(); const old = await transitionTaskWithProduction(conn, scope(unit), complete(item)); await conn.commit();
      expect(old.credited).toBe(false);
      await pool.execute(`INSERT INTO law_production_policy_activation (organization_id, unit_id, policy_version_id, counting_starts_at)
        VALUES (?, ?, ?, '2026-01-01 00:00:00.000')`, [org, unit, policyByUnit.get(unit)]);
      expect(await activeCredit(unit, old.eventId)).toBe(0);
      await conn.beginTransaction(); await transitionTaskWithProduction(conn, scope(unit), reopen(item)); await conn.commit();
      await conn.beginTransaction();
      const automatic = await transitionTaskWithProduction(conn, scope(unit), { ...complete(item), production: { kind: 'automatic-without-person' } });
      await conn.commit();
      expect(automatic.credited).toBe(false);
      expect(await activeCredit(unit, automatic.eventId)).toBe(0);
    } finally { await conn.rollback(); conn.release(); }
  });
  it('rejects a tampered head that points to another task in the same unit', async () => {
    const unit = 'synthetic-unit'; const item = await makeTask(unit); const other = await makeTask(unit);
    const original = randomUUID(); const foreign = randomUUID();
    for (const [eventId, task] of [[original, item], [foreign, other]]) {
      await pool.execute(`INSERT INTO law_work_item_stage_history (organization_id, unit_id, space_id, event_id, work_item_id,
        workflow_id, from_state_id, to_state_id, actor_issuer, actor_subject, occurred_at)
        VALUES (?, ?, ?, ?, ?, 'workflow-synthetic', 'state-done-test', 'state-open', ?, 'lead-synthetic', '2026-01-02 00:00:00')`,
      [org, unit, space, eventId, task, issuer]);
    }
    await pool.execute(`INSERT INTO law_work_item_stage_heads (organization_id, unit_id, space_id, work_item_id, event_id)
      VALUES (?, ?, ?, ?, ?)`, [org, unit, space, item, original]);
    // The generated UUID is local test data, not external input. This simulates head corruption
    // between upsert and validation and is removed before this disposable database is destroyed.
    if (!/^[0-9a-f-]{36}$/.test(foreign)) throw new Error('Unexpected test UUID');
    await pool.query(`CREATE TRIGGER prod_repo_test_head BEFORE UPDATE ON law_work_item_stage_heads
      FOR EACH ROW SET NEW.event_id = '${foreign}'`);
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      await expect(transitionTaskWithProduction(conn, scope(unit), complete(item))).rejects.toThrow('current task head');
      await conn.rollback();
      const [heads] = await pool.execute<Array<RowDataPacket & { eventId: string }>>(`SELECT event_id AS eventId
        FROM law_work_item_stage_heads WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND work_item_id = ?`,
      [org, unit, space, item]);
      expect(heads[0].eventId).toBe(original);
    } finally {
      await conn.rollback(); conn.release();
      await pool.query('DROP TRIGGER prod_repo_test_head');
    }
  });
  it('fails closed if an active unit has a legacy reversal without a causal event', async () => {
    const unit = 'synthetic-unit'; const previous = await makeTask(unit); const candidate = await makeTask(unit);
    const conn = await pool.getConnection();
    let completionId = '';
    try {
      await conn.beginTransaction();
      const completion = await transitionTaskWithProduction(conn, scope(unit), complete(previous));
      completionId = completion.eventId;
      await conn.commit();
      await pool.execute(`UPDATE law_production_completions SET reversed_at = DATE_ADD(completed_at, INTERVAL 1 SECOND)
        WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND completion_event_id = ?`, [org, unit, space, completionId]);
      await conn.beginTransaction();
      await expect(transitionTaskWithProduction(conn, scope(unit), complete(candidate))).rejects.toThrow('Invalid or ambiguous production reversal');
      await conn.rollback();
    } finally {
      await conn.rollback(); conn.release();
      if (completionId) await pool.execute(`UPDATE law_production_completions SET reversed_at = NULL
        WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND completion_event_id = ?`, [org, unit, space, completionId]);
    }
  });
  it('rejects a mismatched credited actor without changing the task', async () => {
    const unit = 'synthetic-unit'; const item = await makeTask(unit); const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const mismatch = { ...complete(item), production: { ...human, score: { ...score, completedBy: 'server-synthetic' } } };
      await expect(transitionTaskWithProduction(conn, scope(unit), mismatch)).rejects.toThrow('credited actor');
      await conn.rollback();
      const [rows] = await pool.execute<Array<RowDataPacket & { stateId: string }>>(`SELECT state_id AS stateId FROM law_work_items
        WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND work_item_id = ?`, [org, unit, space, item]);
      expect(rows[0].stateId).toBe('state-open');
    } finally { await conn.rollback(); conn.release(); }
  });
  it.each([true, false])('fails closed if a reversal points to another task (legacy=%s)', async (legacy) => {
    const unit = 'synthetic-unit'; const previous = await makeTask(unit); const foreignTask = await makeTask(unit);
    const candidate = await makeTask(unit); const foreign = randomUUID(); const conn = await pool.getConnection();
    let completionId = '';
    try {
      await conn.beginTransaction();
      const completion = await transitionTaskWithProduction(conn, scope(unit), complete(previous));
      completionId = completion.eventId;
      await conn.commit();
      await pool.execute(`INSERT INTO law_work_item_stage_history (organization_id, unit_id, space_id, event_id, work_item_id,
        workflow_id, from_state_id, to_state_id, actor_issuer, actor_subject, occurred_at)
        VALUES (?, ?, ?, ?, ?, 'workflow-synthetic', 'state-done-test', 'state-open', ?, 'lead-synthetic', '2026-01-02 00:00:00')`,
      [org, unit, space, foreign, foreignTask, issuer]);
      if (legacy) await pool.execute(`UPDATE law_production_completions SET reversed_at = DATE_ADD(completed_at, INTERVAL 1 SECOND)
        WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND completion_event_id = ?`, [org, unit, space, completionId]);
      await pool.execute(`INSERT INTO law_production_reversals (organization_id, unit_id, space_id, completion_event_id, reversal_event_id, reversed_at)
        VALUES (?, ?, ?, ?, ?, '2026-01-02 00:00:00')`, [org, unit, space, completionId, foreign]);
      await conn.beginTransaction();
      await expect(transitionTaskWithProduction(conn, scope(unit), complete(candidate))).rejects.toThrow('Invalid or ambiguous production reversal');
      await conn.rollback();
    } finally {
      await conn.rollback(); conn.release();
      if (completionId) {
        await pool.execute(`DELETE FROM law_production_reversals WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND completion_event_id = ?`,
          [org, unit, space, completionId]);
        await pool.execute(`UPDATE law_production_completions SET reversed_at = NULL WHERE organization_id = ? AND unit_id = ?
          AND space_id = ? AND completion_event_id = ?`, [org, unit, space, completionId]);
      }
    }
  });
  it('uses distinct causal heads even when transitions have equal timestamps', async () => {
    const unit = 'synthetic-unit'; const item = await makeTask(unit); const conn = await pool.getConnection();
    try {
      // Both database-generated timestamps use the same session clock.
      await conn.query('SET timestamp = 1796644800');
      await conn.beginTransaction(); const completion = await transitionTaskWithProduction(conn, scope(unit), complete(item)); await conn.commit();
      await conn.beginTransaction(); const reversal = await transitionTaskWithProduction(conn, scope(unit), reopen(item)); await conn.commit();
      const [rows] = await pool.execute<Array<RowDataPacket & { n: number; distinctTimes: number }>>(`SELECT COUNT(*) AS n,
        COUNT(DISTINCT occurred_at) AS distinctTimes FROM law_work_item_stage_history
        WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND event_id IN (?, ?)`,
      [org, unit, space, completion.eventId, reversal.eventId]);
      expect(Number(rows[0].n)).toBe(2);
      expect(Number(rows[0].distinctTimes)).toBe(1);
      expect(completion.eventId).not.toBe(reversal.eventId);
      expect(reversal.reversed).toBe(true);
    } finally { await conn.rollback(); await conn.query('SET timestamp = 0'); conn.release(); }
  });
});
