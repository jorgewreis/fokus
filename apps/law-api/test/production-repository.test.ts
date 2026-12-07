import { describe, expect, it, vi } from 'vitest';
import type { PoolConnection } from 'mysql2/promise';
import { ProductionRepositoryError, transitionTaskWithProduction, type ProductionScope } from '../src/production-repository.js';
import type { ProductionScoreInput } from '../src/production-score.js';

const scope: ProductionScope = { organizationId: 'org', unitId: 'unit', spaceId: 'space' };
const score: ProductionScoreInput = {
  completion: 'human', completedBy: 'worker', taskPoints: 2, complexityCode: null, defaultComplexityCode: '2',
  complexityWeightsTenths: { '1': 2, '2': 4, '3': 6, '4': 8, '5': 10 }, taskPriorityWeightTenths: 6, processPriorityCount: 2,
};
const input = { workItemId: 'task', toStateId: 'done', actorIssuer: 'https://issuer.test', actorSubject: 'worker',
  production: { kind: 'human' as const, competenceMonth: '2026-12-01', score } };

type Fixture = { policy?: boolean; head?: string; active?: Array<{eventId: string}>; category?: string; target?: string; actor?: string; legacy?: boolean };
function fixture(options: Fixture = {}) {
  let createdEvent = '';
  const execute = vi.fn(async (sql: string, args: unknown[]) => {
    if (sql.includes('SELECT unit_id FROM law_units')) return [[{ unit_id: 'unit' }], []];
    if (sql.includes('SELECT policy_version_id AS policyVersionId')) return [options.policy === false ? [] : [{ policyVersionId: 'policy' }], []];
    if (sql.includes('SELECT wi.workflow_id AS workflowId')) return [[{
      workflowId: 'workflow', stateId: options.category === 'completed' ? 'done' : 'open', category: options.category ?? 'open', typeCode: 'task',
    }], []];
    if (sql.includes('SELECT target.category')) return [[{ category: options.target ?? 'completed' }], []];
    if (sql.includes('UPDATE law_work_items')) return [{ affectedRows: 1 }, []];
    if (sql.includes('INSERT INTO law_work_item_stage_history')) { createdEvent = args[3] as string; return [{ affectedRows: 1 }, []]; }
    if (sql.includes('INSERT INTO law_work_item_stage_heads')) return [{ affectedRows: 1 }, []];
    if (sql.includes('SELECT wi.work_item_id AS id')) return [[{ id: 'task' }], []];
    if (sql.includes('h.actor_issuer AS actorIssuer')) return [[{
      workItemId: 'task', typeCode: 'task', actorIssuer: 'https://issuer.test', actorSubject: options.actor ?? 'worker',
      fromCategory: options.category ?? 'open', toCategory: options.target ?? 'completed',
      currentStateId: input.toStateId, targetStateId: input.toStateId, occurredAt: new Date('2026-12-07T12:00:00Z'),
    }], []];
    if (sql.includes('SELECT event_id AS eventId')) return [[{ eventId: options.head ?? createdEvent }], []];
    if (sql.includes('SELECT policy_version_id FROM')) return [options.policy === false ? [] : [{ policy_version_id: 'policy' }], []];
    if (sql.includes('c.reversed_at IS NOT NULL')) return [options.legacy ? [{ completion_event_id: 'legacy' }] : [], []];
    if (sql.includes('SELECT c.completion_event_id AS eventId')) return [options.active ?? [], []];
    if (sql.includes('INSERT INTO law_production_completions') || sql.includes('INSERT INTO law_production_reversals')) return [{ affectedRows: 1 }, []];
    throw new Error(`Unexpected query: ${sql}`);
  });
  return { connection: { execute } as unknown as PoolConnection, execute };
}

describe('isolated stage transition with production', () => {
  it('locks unit and policy before task and creates a fresh event and scoped head internally', async () => {
    const db = fixture();
    const result = await transitionTaskWithProduction(db.connection, scope, input);
    expect(result).toMatchObject({ credited: true, reversed: false });
    expect(result.eventId).toMatch(/^[0-9a-f-]{36}$/);
    expect(db.execute.mock.calls[0][0]).toContain('law_units');
    expect(db.execute.mock.calls[1][0]).toContain('law_production_policy_activation');
    expect(db.execute.mock.calls[2][0]).toContain('c.reversed_at IS NOT NULL');
    expect(db.execute.mock.calls[3][0]).toContain('law_work_items');
    const history = db.execute.mock.calls.find(([sql]) => sql.includes('INSERT INTO law_work_item_stage_history'));
    const head = db.execute.mock.calls.find(([sql]) => sql.includes('INSERT INTO law_work_item_stage_heads'));
    expect(history?.[1][3]).toBe(result.eventId);
    expect(head?.[1]).toEqual(['org', 'unit', 'space', 'task', result.eventId]);
    const credit = db.execute.mock.calls.find(([sql]) => sql.includes('INSERT INTO law_production_completions'));
    expect(credit?.[1]).toContain(result.eventId);
  });

  it('does not credit completions when there is no active policy', async () => {
    const db = fixture({ policy: false });
    expect((await transitionTaskWithProduction(db.connection, scope, input)).credited).toBe(false);
    expect(db.execute.mock.calls.some(([sql]) => sql.includes('INSERT INTO law_production_completions'))).toBe(false);
  });

  it('does not credit an automatic completion without a person', async () => {
    const db = fixture();
    const result = await transitionTaskWithProduction(db.connection, scope, { ...input, production: { kind: 'automatic-without-person' } });
    expect(result.credited).toBe(false);
  });

  it('rejects a mismatched actor before changing task state', async () => {
    const db = fixture();
    await expect(transitionTaskWithProduction(db.connection, scope, { ...input, actorSubject: 'another' })).rejects.toThrow(ProductionRepositoryError);
    expect(db.execute.mock.calls.some(([sql]) => sql.includes('UPDATE law_work_items'))).toBe(false);
  });

  it('refuses credit if the newly written head is not the event', async () => {
    const db = fixture({ head: 'stale-event' });
    await expect(transitionTaskWithProduction(db.connection, scope, input)).rejects.toThrow('current task head');
    expect(db.execute.mock.calls.some(([sql]) => sql.includes('INSERT INTO law_production_completions'))).toBe(false);
    // Caller must roll back the task, event and head writes following this error.
  });

  it('fails closed when an active policy encounters legacy reversals with no causal event', async () => {
    const db = fixture({ legacy: true });
    await expect(transitionTaskWithProduction(db.connection, scope, input)).rejects.toThrow('Invalid or ambiguous production reversal');
    expect(db.execute.mock.calls.some(([sql]) => sql.includes('UPDATE law_work_items'))).toBe(false);
  });

  it('refuses a duplicate active credit', async () => {
    const db = fixture({ active: [{ eventId: 'old' }] });
    await expect(transitionTaskWithProduction(db.connection, scope, input)).rejects.toThrow('active production credit');
  });

  it('records the reopening event on reversal without comparing timestamps', async () => {
    const db = fixture({ category: 'completed', target: 'open', active: [{ eventId: 'old' }] });
    const result = await transitionTaskWithProduction(db.connection, scope, { ...input, production: undefined });
    expect(result.reversed).toBe(true);
    const update = db.execute.mock.calls.find(([sql]) => sql.includes('INSERT INTO law_production_reversals'));
    expect(update?.[1][4]).toBe(result.eventId);
  });
});
