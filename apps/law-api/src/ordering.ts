import { randomUUID } from 'node:crypto';
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  defaultLawTaskOrderingWeights,
  LAW_LEGAL_PRIORITY_CODES,
  LAW_ORDERING_WEIGHT_MAX,
  lawTaskOrderingWeightsSchema,
  type ExpeditionPriority,
  type LawLegalPriorityCode,
  type LawTaskDueStatus,
  type LawTaskOrderingWeights,
  type LawTaskRanking,
  type LawTaskRankingCriterion,
} from '@fokus/contracts';
import type { LawSession } from '@fokus/auth';
import { hasLawPermission, type LawPermission } from './authorization.js';

export class InvalidOrderingWeightsError extends Error {}

const DAY_SECONDS = 24 * 60 * 60;

type StoredWeights = Omit<LawTaskOrderingWeights, 'legalPriorities'>;

/** Weights are inlined in SQL, so nothing but a bounded integer may pass. */
function integer(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > LAW_ORDERING_WEIGHT_MAX) {
    throw new InvalidOrderingWeightsError();
  }
  return value;
}

function validWeights(value: LawTaskOrderingWeights): LawTaskOrderingWeights {
  const levels = (map: Record<ExpeditionPriority, number>) => ({
    low: integer(map?.low), medium: integer(map?.medium), high: integer(map?.high),
    urgent: integer(map?.urgent), critical: integer(map?.critical),
  });
  return {
    overdue: integer(value.overdue),
    overduePerDay: integer(value.overduePerDay),
    overdueDaysCap: integer(value.overdueDaysCap),
    dueToday: integer(value.dueToday),
    upcoming: integer(value.upcoming),
    taskPriority: levels(value.taskPriority),
    expeditionPriority: levels(value.expeditionPriority),
    agePerDay: integer(value.agePerDay),
    ageDaysCap: integer(value.ageDaysCap),
    legalPriorityCap: integer(value.legalPriorityCap),
    legalPriorities: Object.fromEntries(LAW_LEGAL_PRIORITY_CODES.map((code) => [code, integer(value.legalPriorities?.[code])])) as Record<LawLegalPriorityCode, number>,
  };
}

const byLevel = (column: string, map: Record<ExpeditionPriority, number>): string =>
  `CASE ${column} ${Object.entries(map).map(([level, points]) => `WHEN '${level}' THEN ${integer(points)}`).join(' ')} ELSE 0 END`;

/**
 * The score is computed by the database, so ordering and pagination see every task, and the explanation
 * is built from the very same columns. Aliases `wi`, `parent`, `p` and `s` come from the listing query.
 * Closed tasks score zero.
 */
export function orderingSql(weights: LawTaskOrderingWeights, session: LawSession, day: { start: Date; end: Date }) {
  const w = validWeights(weights);
  const overdueDays = `CEIL(TIMESTAMPDIFF(MICROSECOND, wi.due_at, ?) / ${DAY_SECONDS * 1_000_000})`;
  const dayStartSeconds = Math.floor(day.start.getTime() / 1000);
  // Calendar days since creation: zero for tasks created today.
  const ageDays = `CEIL(GREATEST(${dayStartSeconds} - UNIX_TIMESTAMP(wi.created_at), 0) / ${DAY_SECONDS})`;
  const open = 's.is_terminal = FALSE';
  const columns: { sql: string; values: Date[] }[] = [
    { sql: `CASE WHEN ${open} AND wi.due_at < ? THEN ${overdueDays} ELSE 0 END AS overdueDays`, values: [day.start, day.start] },
    {
      sql: `CASE WHEN NOT (${open}) OR wi.due_at IS NULL THEN 0
          WHEN wi.due_at < ? THEN ${w.overdue} + LEAST(${overdueDays}, ${w.overdueDaysCap}) * ${w.overduePerDay}
          WHEN wi.due_at < ? THEN ${w.dueToday} ELSE ${w.upcoming} END AS duePoints`,
      values: [day.start, day.start, day.end],
    },
    { sql: `CASE WHEN ${open} THEN COALESCE(legal.weight, 0) ELSE 0 END AS legalRawPoints`, values: [] },
    { sql: `CASE WHEN ${open} THEN LEAST(COALESCE(legal.weight, 0), ${w.legalPriorityCap}) ELSE 0 END AS legalPoints`, values: [] },
    { sql: 'wi.priority AS taskLevel', values: [] },
    { sql: `CASE WHEN ${open} THEN ${byLevel('wi.priority', w.taskPriority)} ELSE 0 END AS taskPoints`, values: [] },
    { sql: 'parent.priority AS expeditionLevel', values: [] },
    { sql: `CASE WHEN ${open} THEN ${byLevel('parent.priority', w.expeditionPriority)} ELSE 0 END AS expeditionPoints`, values: [] },
    { sql: `${ageDays} AS ageDays`, values: [] },
    { sql: `CASE WHEN ${open} THEN LEAST(${ageDays}, ${w.ageDaysCap}) * ${w.agePerDay} ELSE 0 END AS agePoints`, values: [] },
  ];
  return {
    weights: w,
    columns: columns.map((column) => column.sql).join(',\n        '),
    columnValues: columns.flatMap((column) => column.values),
    /** Sum of the points columns, usable one query level above `columns`. */
    score: '(duePoints + legalPoints + taskPoints + expeditionPoints + agePoints)',
    legalJoin: `LEFT JOIN (SELECT lp.process_id, SUM(COALESCE(lw.weight, 0)) AS weight
          FROM law_process_legal_priorities AS lp
          LEFT JOIN law_legal_priority_weights AS lw ON lw.organization_id = lp.organization_id
            AND lw.unit_id = lp.unit_id AND lw.priority_code = lp.priority_code
          WHERE lp.organization_id = ? AND lp.unit_id = ?
          GROUP BY lp.process_id) AS legal ON legal.process_id = p.process_id`,
    legalJoinValues: [session.tenant.organizationId, session.tenant.unitId],
  };
}

type Numeric = number | string;
export type RankingColumns = {
  score: Numeric; overdueDays: Numeric; duePoints: Numeric; legalRawPoints: Numeric; legalPoints: Numeric;
  taskLevel: ExpeditionPriority; taskPoints: Numeric; expeditionLevel: ExpeditionPriority | null; expeditionPoints: Numeric;
  ageDays: Numeric; agePoints: Numeric;
};

export function explainRanking(row: RankingColumns, dueStatus: LawTaskDueStatus, legalPriorityCap: number): LawTaskRanking {
  const criteria: LawTaskRankingCriterion[] = [];
  const add = (criterion: LawTaskRankingCriterion) => { if (criterion.points > 0) criteria.push(criterion); };
  if (dueStatus === 'overdue') add({ code: 'overdue', points: Number(row.duePoints), days: Number(row.overdueDays) });
  if (dueStatus === 'today') add({ code: 'due_today', points: Number(row.duePoints) });
  if (dueStatus === 'upcoming') add({ code: 'upcoming', points: Number(row.duePoints) });
  const uncapped = Number(row.legalRawPoints);
  // Listed even when the ceiling left it at zero, so the limit is visible.
  if (uncapped > 0) {
    criteria.push({ code: 'legal_priorities', points: Number(row.legalPoints), uncappedPoints: uncapped, cap: legalPriorityCap });
  }
  add({ code: 'task_priority', points: Number(row.taskPoints), level: row.taskLevel });
  if (row.expeditionLevel) add({ code: 'expedition_priority', points: Number(row.expeditionPoints), level: row.expeditionLevel });
  add({ code: 'age', points: Number(row.agePoints), days: Number(row.ageDays) });
  return { score: Number(row.score), criteria };
}

export class OrderingWeightsService {
  constructor(private readonly pool: Pool) {}

  async read(session: LawSession, database: Pool | PoolConnection = this.pool): Promise<LawTaskOrderingWeights> {
    const scope = [session.tenant.organizationId, session.tenant.unitId];
    const [[stored], [legal]] = await Promise.all([
      database.execute<Array<RowDataPacket & { weights: unknown }>>(
        'SELECT weights FROM law_task_ordering_weights WHERE organization_id = ? AND unit_id = ?', scope),
      database.execute<Array<RowDataPacket & { code: LawLegalPriorityCode; weight: number }>>(
        'SELECT priority_code AS code, weight FROM law_legal_priority_weights WHERE organization_id = ? AND unit_id = ?', scope),
    ]);
    const defaults = defaultLawTaskOrderingWeights();
    const saved = typeof stored[0]?.weights === 'string' ? JSON.parse(stored[0].weights) : stored[0]?.weights;
    const legalPriorities = { ...defaults.legalPriorities };
    // Legal weights predate the ceiling and accept larger values; the score treats them as the maximum.
    for (const row of legal) legalPriorities[row.code] = Math.min(Number(row.weight), LAW_ORDERING_WEIGHT_MAX);
    const scalars: StoredWeights = (saved as StoredWeights | undefined) ?? defaults;
    try {
      return validWeights({ ...scalars, legalPriorities });
    } catch (error) {
      // A stored shape that no longer matches falls back to the defaults instead of breaking the listing.
      if (!(error instanceof InvalidOrderingWeightsError)) throw error;
      return { ...defaults, legalPriorities };
    }
  }

  /** Replaces every weight of the unit and records who did it in the same transaction. */
  async save(session: LawSession, weights: LawTaskOrderingWeights): Promise<void> {
    const { legalPriorities, ...scalars } = validWeights(weights);
    const { organizationId, unitId } = session.tenant;
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      // Holds the unit's row until commit, so the values recorded as previous are the ones being replaced.
      const initial = { ...defaultLawTaskOrderingWeights(), legalPriorities: undefined };
      await connection.execute(`INSERT INTO law_task_ordering_weights (organization_id, unit_id, weights)
        VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE unit_id = unit_id`, [organizationId, unitId, JSON.stringify(initial)]);
      const previous = await this.read(session, connection);
      await connection.execute(`INSERT INTO law_task_ordering_weights (organization_id, unit_id, weights)
        VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE weights = VALUES(weights)`,
      [organizationId, unitId, JSON.stringify(scalars)]);
      for (const code of LAW_LEGAL_PRIORITY_CODES) {
        await connection.execute(`INSERT INTO law_legal_priority_weights (organization_id, unit_id, priority_code, weight)
          VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE weight = VALUES(weight)`,
        [organizationId, unitId, code, legalPriorities[code]]);
      }
      await connection.execute(`INSERT INTO law_audit_events
        (event_id, organization_id, unit_id, actor_issuer, actor_subject, action_code, resource_type, resource_id, event_data)
        VALUES (?, ?, ?, ?, ?, 'work.ordering_weights.changed', 'unit', ?, ?)`,
      [randomUUID(), organizationId, unitId, session.issuer, session.subject, unitId, JSON.stringify({ ...scalars, legalPriorities, previous })]);
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }
}

export function registerOrderingRoutes(app: FastifyInstance, pool: Pool, service = new OrderingWeightsService(pool)): void {
  const authorize = async (request: FastifyRequest, reply: FastifyReply, permission: LawPermission) => {
    reply.header('Cache-Control', 'no-store');
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    const authorization = await app.authorizationService.resolve(session);
    if (!authorization || !hasLawPermission(authorization, permission)) {
      reply.code(403).send({ error: 'permission_denied' });
      return null;
    }
    return session;
  };

  app.get('/ordering-weights', async (request, reply) => {
    const session = await authorize(request, reply, 'work.read');
    if (!session) return reply;
    return reply.send(await service.read(session));
  });

  app.put<{ Body: LawTaskOrderingWeights }>('/ordering-weights', {
    schema: { body: lawTaskOrderingWeightsSchema },
  }, async (request, reply) => {
    // Only the profiles that manage the work catalog, the unit's lead and administrator, define the weights.
    const session = await authorize(request, reply, 'work.catalog.manage');
    if (!session) return reply;
    try {
      await service.save(session, request.body);
    } catch (error) {
      if (error instanceof InvalidOrderingWeightsError) return reply.code(422).send({ error: 'invalid_ordering_weights' });
      throw error;
    }
    return reply.send(await service.read(session));
  });
}
