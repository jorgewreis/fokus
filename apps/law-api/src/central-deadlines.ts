import type { Pool, RowDataPacket } from 'mysql2/promise';
import type { FastifyInstance } from 'fastify';
import type { LawCentralDeadlines } from '@fokus/contracts';
import type { LawSession } from '@fokus/auth';
import { lawSpaceScopeParamsSchema } from '@fokus/contracts';
import { processVisibilitySql, type LawRole } from './authorization.js';
import { historyRange } from './central-history.js';
import { registerDomainErrors, type DomainErrorMapping } from './http-errors.js';
import { lawContext } from './permission-gate.js';
import { readSpaceScope, spaceScopeSql } from './space-scope.js';
import { addCivilDays, unitTimeZones, zonedDayStart, type UnitTimeZoneSource } from './unit-time-zone.js';

export const CENTRAL_DEADLINES_DEFAULT_DAYS = 15;
export const CENTRAL_DEADLINES_MAX_DAYS = 31;

export class CentralDeadlinesWorkspaceNotFoundError extends Error {}
export class InvalidCentralDeadlinesError extends Error {}

type BucketRow = RowDataPacket & { bucket: number | string; due: number | string; open: number | string };

/**
 * Tarefas com prazo em cada um dos últimos `days` dias da unidade (hoje incluído), contadas ao vivo, no fuso da unidade.
 * Segue a mesma visibilidade da lista de tarefas: quem não vê um processo não conta as tarefas dele.
 * Com o espaço `all` (REI-830), soma todos os espaços ativos da unidade.
 */
export class CentralDeadlinesService {
  constructor(
    private readonly pool: Pool,
    private readonly now: () => Date = () => new Date(),
    private readonly zones: UnitTimeZoneSource = unitTimeZones(pool),
  ) {}

  async deadlines(session: LawSession, role: LawRole, spaceId: string, days: number): Promise<LawCentralDeadlines> {
    if (!Number.isInteger(days) || days < 1 || days > CENTRAL_DEADLINES_MAX_DAYS) throw new InvalidCentralDeadlinesError();
    const scope = await readSpaceScope(this.pool, session, spaceId);
    if (!scope) throw new CentralDeadlinesWorkspaceNotFoundError();

    const now = this.now();
    const timeZone = await this.zones.zoneOf(session.tenant);
    const { from, to, list } = historyRange(now, days, timeZone);
    // Fronteiras de cada dia no fuso da unidade: num dia de troca do horário de verão o dia tem 23 ou 25 horas.
    const bounds = [...list, addCivilDays(to, 1)].map((day) => zonedDayStart(day, timeZone));
    const start = bounds[0]!;
    const end = bounds[bounds.length - 1]!;
    const buckets = bounds.slice(1).map((_, index) => `WHEN wi.due_at < ? THEN ${index}`).join(' ');
    const visibility = processVisibilitySql('p', session, role);
    const spaces = spaceScopeSql('wi', scope);
    // Um grupo por dia: o índice é o dia civil em que o prazo cai.
    const [rows] = await this.pool.execute<BucketRow[]>(`SELECT CASE ${buckets} END AS bucket,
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
      WHERE wi.organization_id = ? AND wi.unit_id = ? AND ${spaces.sql}
        AND t.code NOT IN ('expedition', 'determination') AND ${visibility.sql}
        AND wi.due_at >= ? AND wi.due_at < ?
      GROUP BY bucket`,
    [...bounds.slice(1), session.tenant.organizationId, session.tenant.unitId, ...spaces.values, ...visibility.values, start, end]);

    const byBucket = new Map(rows.map((row) => [Number(row.bucket), row]));
    return {
      spaceId, spaces: scope.spaces.length, timeZone, from, to,
      days: list.map((day, index) => ({
        day,
        due: Number(byBucket.get(index)?.due ?? 0),
        open: Number(byBucket.get(index)?.open ?? 0),
      })),
    };
  }
}

export const centralDeadlinesErrors: readonly DomainErrorMapping[] = [
  [InvalidCentralDeadlinesError, 400, 'invalid_days'],
  [CentralDeadlinesWorkspaceNotFoundError, 404, 'workspace_not_found'],
];

export function registerCentralDeadlinesRoutes(app: FastifyInstance, pool: Pool, service = new CentralDeadlinesService(pool)): void {
  registerDomainErrors(app, centralDeadlinesErrors);
  app.get<{ Params: { spaceId: string }; Querystring: { days?: string } }>('/workspaces/:spaceId/central/deadlines', {
    schema: { params: lawSpaceScopeParamsSchema }, config: { permission: 'work.read' },
  }, async (request) => {
    const { session, authorization } = lawContext(request);
    const days = request.query.days === undefined ? CENTRAL_DEADLINES_DEFAULT_DAYS : Number(request.query.days);
    return service.deadlines(session, authorization.role, request.params.spaceId, days);
  });
}
