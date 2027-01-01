import type { FastifyInstance } from 'fastify';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { lawFulfilmentQuerySchema, lawFulfilmentReportSchema, type LawFulfilmentPeriod, type LawFulfilmentReport, type LawFulfilmentTimes } from '@fokus/contracts';
import type { LawSession } from '@fokus/auth';
import { ANALYTICS_MINIMUM_GROUP_SIZE, AnalyticsWorkspaceNotFoundError, analyticsErrors, csvCell } from './analytics.js';
import { recordAudit } from './audit-log.js';
import type { LawComplianceRecordKind } from './compliance.js';
import { processVisibilitySql, type LawRole } from './authorization.js';
import { registerDomainErrors } from './http-errors.js';
import { lawContext } from './permission-gate.js';
import { addCivilDays, civilDaysBetween, unitTimeZones, zonedDay, zonedDayStart } from './unit-time-zone.js';

/**
 * Da decisão ao cumprimento (Jorge, 01/01/2027). A decisão é a movimentação do DataJud ligada à expedição; o cumprimento é o último "cumprido"
 * vigente entre os destinatários ou, sem desfecho registrado, a conclusão da expedição. A concluída em que ninguém cumpriu fica à parte. A que
 * nasceu sem movimentação só entra no tempo desde a abertura.
 */

export type FulfilmentRow = { templateId: string | null; templateName: string | null; decidedOn: string | null; openedOn: string; doneOn: string | null; unfulfilled?: boolean };

/** A mediana resiste à carta precatória de um ano no meio de ofícios de dois dias; a média, não. */
export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

/** Com poucos casos, a mediana não diz nada do conjunto e exporia um processo. */
const shown = (values: readonly number[], minimum: number): number | null => (values.length < minimum ? null : median(values));
const between = (from: string, to: string): number => Math.max(civilDaysBetween(from, to), 0);

function timesOf(rows: readonly FulfilmentRow[], minimum: number): LawFulfilmentTimes {
  const done = rows.filter((row): row is FulfilmentRow & { doneOn: string } => row.doneOn !== null);
  const measured = done.filter((row): row is typeof row & { decidedOn: string } => row.decidedOn !== null);
  return {
    completed: done.length, measured: measured.length,
    total: shown(measured.map((row) => between(row.decidedOn, row.doneOn)), minimum),
    opening: shown(measured.map((row) => between(row.decidedOn, row.openedOn)), minimum),
    execution: shown(done.map((row) => between(row.openedOn, row.doneOn)), minimum),
  };
}

/** O desfecho de cada destinatário é o do último evento dele. Nulo: nenhum registrado. */
export function fulfilledAt(events: ReadonlyArray<{ recipientId: string; kind: LawComplianceRecordKind; occurredAt: Date }>): Date | 'none' | null {
  const last = new Map(events.map((event) => [event.recipientId, event]));
  if (last.size === 0) return null;
  const complied = [...last.values()].filter((event) => event.kind === 'complied').map((event) => event.occurredAt.getTime());
  return complied.length === 0 ? 'none' : new Date(Math.max(...complied));
}

export function buildFulfilmentReport(all: readonly FulfilmentRow[], period: { from: string; to: string }, generatedAt: Date, minimum = ANALYTICS_MINIMUM_GROUP_SIZE): LawFulfilmentReport {
  const rows = all.filter((row) => !row.unfulfilled);
  const byTemplate = new Map<string | null, FulfilmentRow[]>();
  for (const row of rows) if (row.doneOn !== null) byTemplate.set(row.templateId, [...byTemplate.get(row.templateId) ?? [], row]);
  const groups = [...byTemplate].map(([id, items]) => ({ id, name: items[0]!.templateName ?? 'Sem modelo', ...timesOf(items, minimum) }))
    .sort((a, b) => (b.total ?? -1) - (a.total ?? -1) || (b.execution ?? -1) - (a.execution ?? -1) || a.name.localeCompare(b.name, 'pt-BR'));
  const waiting = rows.flatMap((row) => (row.doneOn === null && row.decidedOn !== null ? [between(row.decidedOn, period.to)] : []));
  return { ...period, generatedAt: generatedAt.toISOString(), minimumGroupSize: minimum, overall: timesOf(rows, minimum), groups, waiting: { count: waiting.length, median: shown(waiting, minimum) }, unfulfilled: all.length - rows.length };
}

const cell = (value: number | null): string | number => (value === null ? 'poucos casos' : String(value).replace('.', ','));
export function fulfilmentCsv(report: LawFulfilmentReport): string {
  const line = (name: string, times: LawFulfilmentTimes) => [name, times.completed, times.measured, cell(times.total), cell(times.opening), cell(times.execution)];
  const lines = [['modelo', 'cumpridas', 'com_data_da_decisao', 'dias_da_decisao_ao_cumprimento', 'dias_da_decisao_a_abertura', 'dias_da_abertura_ao_cumprimento'],
    line('Todas', report.overall), ...report.groups.map((group) => line(group.name, group))];
  return `﻿${lines.map((cells) => cells.map(csvCell).join(',')).join('\r\n')}\r\n`;
}

/** A data do DataJud vem com hora ou só com o dia. */
const dayOf = (moment: string, zone: string): string | null => {
  if (/^\d{4}-\d{2}-\d{2}$/.test(moment)) return moment;
  const instant = new Date(moment);
  return Number.isNaN(instant.getTime()) ? null : zonedDay(instant, zone);
};

type ItemRow = RowDataPacket & { id: string; templateId: string | null; templateName: string | null; decidedAt: string | null; openedAt: Date; doneAt: Date | null };
type EventRow = RowDataPacket & { expeditionId: string; recipientId: string; kind: LawComplianceRecordKind; occurredAt: Date };

export class FulfilmentService {
  constructor(private readonly pool: Pool, private readonly now: () => Date = () => new Date()) {}

  async report(session: LawSession, role: LawRole, spaceId: string, days: LawFulfilmentPeriod): Promise<LawFulfilmentReport> {
    const scope = [session.tenant.organizationId, session.tenant.unitId, spaceId];
    const [spaces] = await this.pool.execute<RowDataPacket[]>("SELECT 1 FROM law_work_spaces WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND status = 'active'", scope);
    if (!spaces.length) throw new AnalyticsWorkspaceNotFoundError();
    const now = this.now();
    const zone = await unitTimeZones(this.pool).zoneOf(session.tenant);
    const to = zonedDay(now, zone);
    const from = addCivilDays(to, 1 - days);
    const visibility = processVisibilitySql('p', session, role);
    const start = zonedDayStart(from, zone);
    const [rows] = await this.pool.execute<ItemRow[]>(`SELECT x.* FROM (
      SELECT wi.work_item_id AS id, wi.source_template_id AS templateId, template.name AS templateName, movement.movement_at AS decidedAt, wi.created_at AS openedAt, state.category,
        IF(state.category = 'completed', COALESCE(event.occurred_at, wi.updated_at), NULL) AS doneAt
      FROM law_work_items AS wi
      JOIN law_work_item_types AS type ON type.organization_id = wi.organization_id AND type.unit_id = wi.unit_id AND type.space_id = wi.space_id AND type.item_type_id = wi.item_type_id AND type.code = 'expedition'
      JOIN law_workflow_states AS state ON state.organization_id = wi.organization_id AND state.unit_id = wi.unit_id AND state.space_id = wi.space_id AND state.workflow_id = wi.workflow_id AND state.state_id = wi.state_id
      JOIN law_processes AS p ON p.organization_id = wi.organization_id AND p.unit_id = wi.unit_id AND p.process_id = wi.process_id
      LEFT JOIN law_expedition_movements AS movement ON movement.organization_id = wi.organization_id AND movement.unit_id = wi.unit_id AND movement.space_id = wi.space_id AND movement.expedition_id = wi.work_item_id
      LEFT JOIN law_expedition_templates AS template ON template.organization_id = wi.organization_id AND template.unit_id = wi.unit_id AND template.space_id = wi.space_id AND template.template_id = wi.source_template_id
      LEFT JOIN law_work_item_stage_heads AS head ON head.organization_id = wi.organization_id AND head.unit_id = wi.unit_id AND head.space_id = wi.space_id AND head.work_item_id = wi.work_item_id
      LEFT JOIN law_work_item_stage_history AS event ON event.organization_id = head.organization_id AND event.unit_id = head.unit_id AND event.space_id = head.space_id AND event.event_id = head.event_id
      WHERE wi.organization_id = ? AND wi.unit_id = ? AND wi.space_id = ? AND state.category <> 'cancelled' AND ${visibility.sql}) AS x
      WHERE x.category <> 'completed' OR x.doneAt >= ?`, [...scope, ...visibility.values, start]);
    const [events] = await this.pool.execute<EventRow[]>(`SELECT expedition_id AS expeditionId, recipient_id AS recipientId, kind, occurred_at AS occurredAt FROM law_expedition_compliance_events
      WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND recipient_id IS NOT NULL ORDER BY occurred_at, sequence_id`, scope);
    const outcomes = new Map<string, EventRow[]>();
    for (const event of events) { const list = outcomes.get(event.expeditionId); if (list) list.push(event); else outcomes.set(event.expeditionId, [event]); }
    // O desfecho é sempre anterior à conclusão: a consulta traz a mais, e a data do cumprimento decide quem é do período.
    const items = rows.flatMap((row): Array<ItemRow & { unfulfilled: boolean }> => {
      const fulfilled = row.doneAt ? fulfilledAt(outcomes.get(row.id) ?? []) : null;
      const item = Object.assign(row, { unfulfilled: fulfilled === 'none', doneAt: fulfilled instanceof Date ? fulfilled : row.doneAt });
      return item.doneAt && item.doneAt < start ? [] : [item];
    });
    return buildFulfilmentReport(items.map((row) => ({
      unfulfilled: row.unfulfilled,
      templateId: row.templateId, templateName: row.templateName, decidedOn: row.decidedAt ? dayOf(row.decidedAt, zone) : null,
      openedOn: zonedDay(row.openedAt, zone), doneOn: row.doneAt ? zonedDay(row.doneAt, zone) : null,
    })), { from, to }, now);
  }
}

export function registerFulfilmentRoutes(app: FastifyInstance, pool: Pool, service = new FulfilmentService(pool)): void {
  registerDomainErrors(app, analyticsErrors);
  const params = { type: 'object', additionalProperties: false, required: ['spaceId'], properties: { spaceId: { type: 'string', minLength: 1, maxLength: 64 } } } as const;
  type Request = { Params: { spaceId: string }; Querystring: { days: LawFulfilmentPeriod } };

  app.get<Request>('/workspaces/:spaceId/analytics/fulfilment', {
    schema: { params, querystring: lawFulfilmentQuerySchema, response: { 200: lawFulfilmentReportSchema } }, config: { permission: 'work.read' },
  }, async (request) => {
    const { session, authorization } = lawContext(request);
    return service.report(session, authorization.role, request.params.spaceId, request.query.days);
  });

  app.get<Request>('/workspaces/:spaceId/analytics/fulfilment.csv', {
    schema: { params, querystring: lawFulfilmentQuerySchema }, config: { permission: 'work.read' },
  }, async (request, reply) => {
    const { session, authorization } = lawContext(request);
    const report = await service.report(session, authorization.role, request.params.spaceId, request.query.days);
    await recordAudit(pool, session, { action: 'analytics.report.export', resourceType: 'analytics_report', resourceId: 'fulfilment', data: { dimension: 'fulfilment', createdFrom: report.from, createdTo: report.to } });
    return reply.header('Content-Type', 'text/csv; charset=utf-8').header('Content-Disposition', 'attachment; filename="da-decisao-ao-cumprimento.csv"').send(fulfilmentCsv(report));
  });
}
