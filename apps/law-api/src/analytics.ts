import { randomUUID } from 'node:crypto';
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  LAW_ANALYTICS_DEFAULT_LAYOUT,
  LAW_ANALYTICS_DIMENSIONS,
  analyticsLayoutSchema,
  analyticsReportQuerySchema,
  isLawAnalyticsLayout,
  type LawAnalyticsCounts,
  type LawAnalyticsDimension,
  type LawAnalyticsGroup,
  type LawAnalyticsLayout,
  type LawAnalyticsReport,
} from '@fokus/contracts';
import type { LawSession } from '@fokus/auth';
import { hasLawPermission, processVisibilitySql, type LawPermission, type LawRole } from './authorization.js';
import { localDayBounds, namedDayBounds } from './work-listing.js';

/** Grupos menores que este número de tarefas não expõem contagens, para evitar inferência sobre poucos casos. */
export const ANALYTICS_MINIMUM_GROUP_SIZE = 3;
export const ANALYTICS_DUE_SOON_DAYS = 3;
const ANALYTICS_VIEW = 'analytics';
const DAY_MS = 24 * 60 * 60 * 1000;

const DUE_WINDOW_ORDER = ['overdue', 'soon', 'later', 'none', 'closed'] as const;
const DUE_WINDOW_LABELS: Record<(typeof DUE_WINDOW_ORDER)[number], string> = {
  overdue: 'Vencidas',
  soon: `Vencem hoje ou em até ${ANALYTICS_DUE_SOON_DAYS} dias`,
  later: 'Vencem depois',
  none: 'Sem prazo',
  closed: 'Concluídas ou canceladas',
};

export class AnalyticsWorkspaceNotFoundError extends Error {}
export class InvalidAnalyticsPeriodError extends Error {}
export class InvalidAnalyticsLayoutError extends Error {}

export type AnalyticsFilter = { dimension: LawAnalyticsDimension | null; createdFrom: string | null; createdTo: string | null };

type GroupRow = RowDataPacket & { groupKey: string; groupLabel: string; total: number | string; open: number | string;
  overdue: number | string; dueSoon: number | string };

type Sql = { text: string; values: (string | number | Date)[] };

/** Expressões SQL fixas por dimensão. Nenhum valor do cliente entra no texto da consulta. */
/** `start` é o início do dia útil de Bahia; `soonEnd` fecha a janela "hoje ou em até N dias". */
function dimensionSql(dimension: LawAnalyticsDimension | null, start: Date, soonEnd: Date): { key: Sql; label: Sql } {
  if (dimension === 'stage') return { key: { text: 's.state_id', values: [] }, label: { text: 's.name', values: [] } };
  if (dimension === 'taskType') return { key: { text: 't.item_type_id', values: [] }, label: { text: 't.name', values: [] } };
  if (dimension === 'dueWindow') {
    return {
      key: {
        text: `CASE WHEN s.is_terminal = TRUE THEN 'closed' WHEN wi.due_at IS NULL THEN 'none'
          WHEN wi.due_at < ? THEN 'overdue' WHEN wi.due_at < ? THEN 'soon' ELSE 'later' END`,
        values: [start, soonEnd],
      },
      label: { text: "''", values: [] },
    };
  }
  return { key: { text: "'all'", values: [] }, label: { text: "'Todas as tarefas'", values: [] } };
}

export function dueWindowLabel(key: string): string {
  return DUE_WINDOW_LABELS[key as (typeof DUE_WINDOW_ORDER)[number]] ?? key;
}

export function toCounts(row: Pick<GroupRow, 'total' | 'open' | 'overdue' | 'dueSoon'>): LawAnalyticsCounts {
  return { total: Number(row.total), open: Number(row.open), overdue: Number(row.overdue), dueSoon: Number(row.dueSoon) };
}

/** Converte linhas agregadas no relatório; grupos pequenos têm contagens suprimidas e totais permanecem exatos. */
export function buildAnalyticsReport(rows: readonly GroupRow[], filter: AnalyticsFilter, generatedAt: Date,
  minimumGroupSize = ANALYTICS_MINIMUM_GROUP_SIZE): LawAnalyticsReport {
  const totals: LawAnalyticsCounts = { total: 0, open: 0, overdue: 0, dueSoon: 0 };
  const groups: LawAnalyticsGroup[] = [];
  for (const row of rows) {
    const counts = toCounts(row);
    totals.total += counts.total; totals.open += counts.open; totals.overdue += counts.overdue; totals.dueSoon += counts.dueSoon;
    if (!filter.dimension) continue;
    const label = filter.dimension === 'dueWindow' ? dueWindowLabel(row.groupKey) : row.groupLabel;
    const suppressed = counts.total < minimumGroupSize;
    groups.push({ key: row.groupKey, label, suppressed, counts: suppressed ? null : counts });
  }
  groups.sort((a, b) => (filter.dimension === 'dueWindow'
    ? DUE_WINDOW_ORDER.indexOf(a.key as (typeof DUE_WINDOW_ORDER)[number]) - DUE_WINDOW_ORDER.indexOf(b.key as (typeof DUE_WINDOW_ORDER)[number])
    : a.label.localeCompare(b.label, 'pt-BR')));
  // Com grupos suprimidos, os totais exatos permitiriam deduzir as contagens ocultas por subtração.
  // Nesse caso os totais também são omitidos (null).
  const totalsHidden = filter.dimension !== null && groups.some((group) => group.suppressed);
  return {
    dimension: filter.dimension,
    period: { createdFrom: filter.createdFrom, createdTo: filter.createdTo },
    generatedAt: generatedAt.toISOString(),
    dueSoonDays: ANALYTICS_DUE_SOON_DAYS,
    minimumGroupSize,
    totals: totalsHidden ? null : totals,
    groups,
  };
}

/** Valores de célula protegidos contra fórmulas em planilhas (CSV injection). */
export function csvCell(value: string | number | null): string {
  if (value === null) return '';
  const text = String(value);
  const guarded = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[",\n\r]/.test(guarded) ? `"${guarded.replace(/"/g, '""')}"` : guarded;
}

export function toCsv(report: LawAnalyticsReport): string {
  const header = ['grupo', 'tarefas', 'abertas', 'vencidas', `vencem_hoje_ou_ate_${ANALYTICS_DUE_SOON_DAYS}_dias`];
  const lines = [header.join(',')];
  const totals = report.totals;
  lines.push(['Totais', totals?.total ?? '<oculto>', totals?.open ?? null, totals?.overdue ?? null, totals?.dueSoon ?? null]
    .map(csvCell).join(','));
  for (const group of report.groups) {
    const counts = group.counts;
    lines.push([group.label, counts?.total ?? '<' + report.minimumGroupSize, counts?.open ?? null, counts?.overdue ?? null,
      counts?.dueSoon ?? null].map(csvCell).join(','));
  }
  return `﻿${lines.join('\r\n')}\r\n`;
}

function parseDate(value: string | undefined): string | null {
  if (!value) return null;
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) throw new InvalidAnalyticsPeriodError();
  return value;
}

export function parseAnalyticsFilter(query: { dimension?: string; createdFrom?: string; createdTo?: string }): AnalyticsFilter {
  const createdFrom = parseDate(query.createdFrom);
  const createdTo = parseDate(query.createdTo);
  if (createdFrom && createdTo && createdFrom > createdTo) throw new InvalidAnalyticsPeriodError();
  const dimension = query.dimension ? (LAW_ANALYTICS_DIMENSIONS as readonly string[]).includes(query.dimension)
    ? query.dimension as LawAnalyticsDimension : null : null;
  return { dimension, createdFrom, createdTo };
}

export class AnalyticsService {
  constructor(private readonly pool: Pool, private readonly now: () => Date = () => new Date()) {}

  async report(session: LawSession, role: LawRole, spaceId: string, filter: AnalyticsFilter): Promise<LawAnalyticsReport> {
    await this.requireWorkspace(session, spaceId);
    const now = this.now();
    // Mesma fronteira de dia de listTasks(): vencida é a tarefa com prazo anterior ao início de hoje.
    const day = localDayBounds(now);
    const soonEnd = new Date(day.start.getTime() + (ANALYTICS_DUE_SOON_DAYS + 1) * DAY_MS);
    const { key, label } = dimensionSql(filter.dimension, day.start, soonEnd);
    const visibility = processVisibilitySql('p', session, role);
    const where: string[] = [
      'wi.organization_id = ?', 'wi.unit_id = ?', 'wi.space_id = ?', "t.code NOT IN ('expedition', 'determination')", visibility.sql,
    ];
    const innerValues: (string | number | Date)[] = [
      ...key.values, ...label.values,
      session.tenant.organizationId, session.tenant.unitId, spaceId, ...visibility.values,
    ];
    // Datas de criação usam o dia de Bahia, como os filtros da lista de tarefas, e não a sessão do banco.
    if (filter.createdFrom) { where.push('wi.created_at >= ?'); innerValues.push(namedDayBounds(filter.createdFrom).start); }
    if (filter.createdTo) { where.push('wi.created_at < ?'); innerValues.push(namedDayBounds(filter.createdTo).end); }

    const [rows] = await this.pool.execute<GroupRow[]>(`SELECT x.groupKey, MAX(x.groupLabel) AS groupLabel,
        COUNT(*) AS total,
        COALESCE(SUM(x.terminal = FALSE), 0) AS open,
        COALESCE(SUM(x.terminal = FALSE AND x.dueAt < ?), 0) AS overdue,
        COALESCE(SUM(x.terminal = FALSE AND x.dueAt >= ? AND x.dueAt < ?), 0) AS dueSoon
      FROM (SELECT ${key.text} AS groupKey, ${label.text} AS groupLabel, s.is_terminal AS terminal, wi.due_at AS dueAt
        FROM law_work_items AS wi
        JOIN law_work_item_types AS t ON t.organization_id = wi.organization_id AND t.unit_id = wi.unit_id
          AND t.space_id = wi.space_id AND t.item_type_id = wi.item_type_id
        JOIN law_workflow_states AS s ON s.organization_id = wi.organization_id AND s.unit_id = wi.unit_id
          AND s.space_id = wi.space_id AND s.workflow_id = wi.workflow_id AND s.state_id = wi.state_id
        LEFT JOIN law_work_items AS parent ON parent.organization_id = wi.organization_id AND parent.unit_id = wi.unit_id
          AND parent.space_id = wi.space_id AND parent.work_item_id = wi.parent_item_id
        JOIN law_processes AS p ON p.organization_id = wi.organization_id AND p.unit_id = wi.unit_id
          AND p.process_id = COALESCE(parent.process_id, wi.process_id)
        WHERE ${where.join(' AND ')}) AS x
      GROUP BY x.groupKey`,
    [day.start, day.start, soonEnd, ...innerValues]);
    return buildAnalyticsReport(rows, filter, now);
  }

  async recordExport(connection: PoolConnection | Pool, session: LawSession, filter: AnalyticsFilter): Promise<void> {
    await connection.execute(`INSERT INTO law_audit_events
      (event_id, organization_id, unit_id, actor_issuer, actor_subject, action_code, resource_type, resource_id, event_data)
      VALUES (?, ?, ?, ?, ?, 'analytics.report.export', 'analytics_report', ?, ?)`,
    [randomUUID(), session.tenant.organizationId, session.tenant.unitId, session.issuer, session.subject,
      filter.dimension ?? 'totals', JSON.stringify({ dimension: filter.dimension, createdFrom: filter.createdFrom, createdTo: filter.createdTo })]);
  }

  async readLayout(session: LawSession): Promise<LawAnalyticsLayout> {
    const [rows] = await this.pool.execute<Array<RowDataPacket & { preferences: unknown }>>(`SELECT preferences
      FROM law_user_view_preferences
      WHERE issuer = ? AND subject = ? AND organization_id = ? AND unit_id = ? AND view_code = ?`,
    [session.issuer, session.subject, session.tenant.organizationId, session.tenant.unitId, ANALYTICS_VIEW]);
    const stored = typeof rows[0]?.preferences === 'string' ? JSON.parse(rows[0].preferences) : rows[0]?.preferences;
    // Preferências guardadas em formato antigo voltam ao padrão; elas nunca concedem acesso.
    return isLawAnalyticsLayout(stored) ? stored : structuredClone(LAW_ANALYTICS_DEFAULT_LAYOUT);
  }

  async saveLayout(session: LawSession, layout: LawAnalyticsLayout): Promise<void> {
    if (!isLawAnalyticsLayout(layout)) throw new InvalidAnalyticsLayoutError();
    await this.pool.execute(`INSERT INTO law_user_view_preferences
      (issuer, subject, organization_id, unit_id, view_code, preferences) VALUES (?, ?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE preferences = VALUES(preferences)`,
    [session.issuer, session.subject, session.tenant.organizationId, session.tenant.unitId, ANALYTICS_VIEW, JSON.stringify(layout)]);
  }

  private async requireWorkspace(session: LawSession, spaceId: string): Promise<void> {
    const [rows] = await this.pool.execute<RowDataPacket[]>(`SELECT space_id FROM law_work_spaces
      WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND status = 'active' LIMIT 1`,
    [session.tenant.organizationId, session.tenant.unitId, spaceId]);
    if (!rows.length) throw new AnalyticsWorkspaceNotFoundError();
  }
}

const spaceParams = {
  type: 'object', additionalProperties: false, required: ['spaceId'],
  properties: { spaceId: { type: 'string', minLength: 1, maxLength: 64 } },
} as const;

export function registerAnalyticsRoutes(app: FastifyInstance, pool: Pool, service = new AnalyticsService(pool)): void {
  const authorize = async (request: FastifyRequest, reply: FastifyReply, permission: LawPermission) => {
    reply.header('Cache-Control', 'no-store');
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    const authorization = await app.authorizationService.resolve(session);
    if (!authorization || !hasLawPermission(authorization, permission)) {
      reply.code(403).send({ error: 'permission_denied' });
      return null;
    }
    return { session, role: authorization.role };
  };
  const badRequest = (error: unknown, reply: FastifyReply) => {
    if (error instanceof InvalidAnalyticsPeriodError) return reply.code(400).send({ error: 'invalid_period' });
    if (error instanceof AnalyticsWorkspaceNotFoundError) return reply.code(404).send({ error: 'workspace_not_found' });
    if (error instanceof InvalidAnalyticsLayoutError) return reply.code(400).send({ error: 'invalid_layout' });
    throw error;
  };
  type ReportQuery = { dimension?: string; createdFrom?: string; createdTo?: string };

  app.get<{ Params: { spaceId: string }; Querystring: ReportQuery }>('/workspaces/:spaceId/analytics/report', {
    schema: { params: spaceParams, querystring: analyticsReportQuerySchema },
  }, async (request, reply) => {
    const access = await authorize(request, reply, 'work.read');
    if (!access) return reply;
    try {
      const filter = parseAnalyticsFilter(request.query);
      return reply.send(await service.report(access.session, access.role, request.params.spaceId, filter));
    } catch (error) { return badRequest(error, reply); }
  });

  app.get<{ Params: { spaceId: string }; Querystring: ReportQuery }>('/workspaces/:spaceId/analytics/report.csv', {
    schema: { params: spaceParams, querystring: analyticsReportQuerySchema },
  }, async (request, reply) => {
    const access = await authorize(request, reply, 'work.read');
    if (!access) return reply;
    try {
      const filter = parseAnalyticsFilter(request.query);
      const report = await service.report(access.session, access.role, request.params.spaceId, { ...filter, dimension: filter.dimension ?? 'stage' });
      await service.recordExport(pool, access.session, { ...filter, dimension: report.dimension });
      reply.header('Content-Type', 'text/csv; charset=utf-8');
      reply.header('Content-Disposition', 'attachment; filename="central-analitica.csv"');
      return reply.send(toCsv(report));
    } catch (error) { return badRequest(error, reply); }
  });

  app.get('/me/view-preferences/analytics', async (request, reply) => {
    const access = await authorize(request, reply, 'work.read');
    if (!access) return reply;
    return reply.send(await service.readLayout(access.session));
  });

  app.put<{ Body: LawAnalyticsLayout }>('/me/view-preferences/analytics', {
    schema: { body: analyticsLayoutSchema },
  }, async (request, reply) => {
    const access = await authorize(request, reply, 'work.read');
    if (!access) return reply;
    try {
      await service.saveLayout(access.session, request.body);
      return reply.code(204).send();
    } catch (error) { return badRequest(error, reply); }
  });
}
