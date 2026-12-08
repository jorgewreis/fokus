import type { Pool, RowDataPacket } from 'mysql2/promise';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { LawCentralDeadlines } from '@fokus/contracts';
import type { LawSession } from '@fokus/auth';
import { hasLawPermission, processVisibilitySql, type LawRole } from './authorization.js';
import { bahiaDayBounds } from './central-snapshots.js';
import { historyRange } from './central-history.js';

export const CENTRAL_DEADLINES_DEFAULT_DAYS = 15;
export const CENTRAL_DEADLINES_MAX_DAYS = 31;
const DAY_MS = 24 * 60 * 60 * 1000;

export class CentralDeadlinesWorkspaceNotFoundError extends Error {}
export class InvalidCentralDeadlinesError extends Error {}

type BucketRow = RowDataPacket & { bucket: number | string; due: number | string; open: number | string };

/**
 * Tarefas com prazo em cada um dos últimos `days` dias de Salvador (hoje incluído), contadas ao vivo.
 * Segue a mesma visibilidade da lista de tarefas: quem não vê um processo não conta as tarefas dele.
 */
export class CentralDeadlinesService {
  constructor(private readonly pool: Pool, private readonly now: () => Date = () => new Date()) {}

  async deadlines(session: LawSession, role: LawRole, spaceId: string, days: number): Promise<LawCentralDeadlines> {
    if (!Number.isInteger(days) || days < 1 || days > CENTRAL_DEADLINES_MAX_DAYS) throw new InvalidCentralDeadlinesError();
    const [space] = await this.pool.execute<RowDataPacket[]>(`SELECT space_id FROM law_work_spaces
      WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND status = 'active' LIMIT 1`,
    [session.tenant.organizationId, session.tenant.unitId, spaceId]);
    if (!space.length) throw new CentralDeadlinesWorkspaceNotFoundError();

    const now = this.now();
    const { from, to, list } = historyRange(now, days);
    const today = bahiaDayBounds(now);
    const start = new Date(today.start.getTime() - (days - 1) * DAY_MS);
    const visibility = processVisibilitySql('p', session, role);
    // Um grupo por dia: o índice é a distância em dias inteiros desde o início do primeiro dia.
    const [rows] = await this.pool.execute<BucketRow[]>(`SELECT FLOOR(TIMESTAMPDIFF(SECOND, ?, wi.due_at) / 86400) AS bucket,
        COUNT(*) AS due, COALESCE(SUM(s.is_terminal = FALSE), 0) AS open
      FROM law_work_items AS wi
      JOIN law_work_item_types AS t ON t.organization_id = wi.organization_id AND t.unit_id = wi.unit_id
        AND t.space_id = wi.space_id AND t.item_type_id = wi.item_type_id
      JOIN law_workflow_states AS s ON s.organization_id = wi.organization_id AND s.unit_id = wi.unit_id
        AND s.space_id = wi.space_id AND s.workflow_id = wi.workflow_id AND s.state_id = wi.state_id
      LEFT JOIN law_work_items AS parent ON parent.organization_id = wi.organization_id AND parent.unit_id = wi.unit_id
        AND parent.space_id = wi.space_id AND parent.work_item_id = wi.parent_item_id
      JOIN law_processes AS p ON p.organization_id = wi.organization_id AND p.unit_id = wi.unit_id
        AND p.process_id = COALESCE(parent.process_id, wi.process_id)
      WHERE wi.organization_id = ? AND wi.unit_id = ? AND wi.space_id = ?
        AND t.code NOT IN ('expedition', 'determination') AND ${visibility.sql}
        AND wi.due_at >= ? AND wi.due_at < ?
      GROUP BY bucket`,
    [start, session.tenant.organizationId, session.tenant.unitId, spaceId, ...visibility.values, start, today.end]);

    const byBucket = new Map(rows.map((row) => [Number(row.bucket), row]));
    return {
      spaceId, from, to,
      days: list.map((day, index) => ({
        day,
        due: Number(byBucket.get(index)?.due ?? 0),
        open: Number(byBucket.get(index)?.open ?? 0),
      })),
    };
  }
}

const spaceParams = {
  type: 'object', additionalProperties: false, required: ['spaceId'],
  properties: { spaceId: { type: 'string', minLength: 1, maxLength: 64 } },
} as const;

export function registerCentralDeadlinesRoutes(app: FastifyInstance, pool: Pool, service = new CentralDeadlinesService(pool)): void {
  type Request = FastifyRequest<{ Params: { spaceId: string }; Querystring: { days?: string } }>;
  app.get<{ Params: { spaceId: string }; Querystring: { days?: string } }>('/workspaces/:spaceId/central/deadlines', {
    schema: { params: spaceParams },
  }, async (request: Request, reply: FastifyReply) => {
    reply.header('Cache-Control', 'no-store');
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    const authorization = await app.authorizationService.resolve(session);
    if (!authorization || !hasLawPermission(authorization, 'work.read')) {
      return reply.code(403).send({ error: 'permission_denied' });
    }
    const days = request.query.days === undefined ? CENTRAL_DEADLINES_DEFAULT_DAYS : Number(request.query.days);
    try {
      return await service.deadlines(session, authorization.role, request.params.spaceId, days);
    } catch (error) {
      if (error instanceof InvalidCentralDeadlinesError) return reply.code(400).send({ error: 'invalid_days' });
      if (error instanceof CentralDeadlinesWorkspaceNotFoundError) return reply.code(404).send({ error: 'workspace_not_found' });
      throw error;
    }
  });
}
