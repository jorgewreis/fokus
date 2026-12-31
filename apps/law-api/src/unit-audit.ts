import type { Pool, RowDataPacket } from 'mysql2/promise';
import type { FastifyInstance } from 'fastify';
import { lawContext } from './permission-gate.js';
import { DEFAULT_UNIT_TIME_ZONE, addCivilDays, safeTimeZone, unitTimeZones, zonedDayStart } from './unit-time-zone.js';
import {
  AUDIT_TOPICS, AUDIT_TOPIC_LABELS, AUDIT_TOPIC_PATTERNS, describeAudit, type AuditChange, type AuditTopic,
} from './audit-text.js';
import { unitProfileNames } from './unit-profile-names.js';

/**
 * Auditoria do Sistema (REI-722): todos os assuntos da unidade (REI-839), com filtros e exportação em CSV. Cada evento traz
 * quem fez, a frase, o antes e o depois e o request id, que liga o evento ao log da API.
 */
export type AuditFilters = { from?: string; to?: string; actor?: string; person?: string; topic?: AuditTopic };
export type AuditEventView = {
  id: string; occurredAt: string; topic: AuditTopic; topicLabel: string; text: string;
  actor: { subject: string; name: string }; affected: { subject: string; name: string } | null; changes: AuditChange[];
  requestId: string | null;
};

const PERSON_RESOURCES = ['law_user_unit_role', 'unit_substitute', 'law_user_identity_link'] as const;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export const isAuditDay = (value: unknown): value is string => {
  if (typeof value !== 'string' || !DAY.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
};

type Row = RowDataPacket & { id: string; occurredAt: Date | string; action: string; resourceType: string; resourceId: string; actorSubject: string; eventData: unknown; requestId: string | null };

function parseData(value: unknown): Record<string, unknown> {
  let data = value;
  if (typeof data === 'string') { try { data = JSON.parse(data); } catch { data = {}; } }
  return data && typeof data === 'object' && !Array.isArray(data) ? data as Record<string, unknown> : {};
}

/** Condição e parâmetros dos filtros; o escopo da unidade e a lista fechada de assuntos sempre valem. */
export function auditWhere(scope: { organizationId: string; unitId: string }, filters: AuditFilters,
  zone: string = DEFAULT_UNIT_TIME_ZONE): { sql: string; params: Array<string | Date> } {
  const patterns = filters.topic ? AUDIT_TOPIC_PATTERNS[filters.topic] : AUDIT_TOPICS.flatMap((topic) => AUDIT_TOPIC_PATTERNS[topic]);
  const clauses = ['organization_id = ?', 'unit_id = ?', `(${patterns.map(() => 'action_code LIKE ?').join(' OR ')})`];
  const params: Array<string | Date> = [scope.organizationId, scope.unitId, ...patterns];
  // Os dias do filtro são dias do relógio da unidade (REI-836): o fim é o início do dia seguinte, não 24 h depois.
  if (filters.from) { clauses.push('occurred_at >= ?'); params.push(zonedDayStart(filters.from, safeTimeZone(zone))); }
  if (filters.to) { clauses.push('occurred_at < ?'); params.push(zonedDayStart(addCivilDays(filters.to, 1), safeTimeZone(zone))); }
  if (filters.actor) { clauses.push('actor_subject = ?'); params.push(filters.actor); }
  if (filters.person) {
    clauses.push(`((resource_type IN (${PERSON_RESOURCES.map(() => '?').join(', ')}) AND resource_id = ?)
      OR (resource_type = 'staff_absence' AND JSON_UNQUOTE(JSON_EXTRACT(event_data, '$.subject')) = ?))`);
    params.push(...PERSON_RESOURCES, filters.person, filters.person);
  }
  return { sql: clauses.join(' AND '), params };
}

export async function listUnitAudit(pool: Pool, scope: { organizationId: string; unitId: string }, filters: AuditFilters, limit: number): Promise<{ events: AuditEventView[]; truncated: boolean; people: Array<{ subject: string; name: string }> }> {
  const where = auditWhere(scope, filters, await unitTimeZones(pool).zoneOf(scope));
  const [rows] = await pool.execute<Row[]>(`SELECT event_id AS id, occurred_at AS occurredAt, action_code AS action, resource_type AS resourceType,
      resource_id AS resourceId, actor_subject AS actorSubject, event_data AS eventData, request_id AS requestId
    FROM law_audit_events WHERE ${where.sql} ORDER BY occurred_at DESC, event_id DESC LIMIT ${Number(limit) + 1}`, where.params);
  const [members] = await pool.execute<Array<RowDataPacket & { subject: string; name: string | null }>>(`SELECT subject, display_name AS name
    FROM law_user_unit_assignments WHERE organization_id = ? AND unit_id = ? ORDER BY display_name, subject`, [scope.organizationId, scope.unitId]);
  const profiles = await unitProfileNames(pool, scope);
  const names = new Map(members.map((member) => [member.subject, member.name?.trim() || member.subject]));
  const nameOf = (subject: string) => names.get(subject) ?? subject;

  const events: AuditEventView[] = [];
  for (const row of rows.slice(0, limit)) {
    const data = parseData(row.eventData);
    const affectedSubject = (PERSON_RESOURCES as readonly string[]).includes(row.resourceType) ? row.resourceId
      : row.resourceType === 'staff_absence' && typeof data.subject === 'string' ? data.subject : null;
    const described = describeAudit(row.action, row.resourceId, data, { actor: nameOf(row.actorSubject), affected: affectedSubject ? nameOf(affectedSubject) : null, profiles }, row.resourceType);
    if (!described || (filters.topic && described.topic !== filters.topic)) continue;
    events.push({
      id: row.id, occurredAt: new Date(row.occurredAt).toISOString(), topic: described.topic, topicLabel: AUDIT_TOPIC_LABELS[described.topic],
      text: described.text, actor: { subject: row.actorSubject, name: nameOf(row.actorSubject) },
      affected: affectedSubject ? { subject: affectedSubject, name: nameOf(affectedSubject) } : null, changes: described.changes,
      requestId: row.requestId ?? null,
    });
  }
  return { events, truncated: rows.length > limit, people: members.map((member) => ({ subject: member.subject, name: nameOf(member.subject) })) };
}

/** Célula de CSV: aspas dobradas e, contra injeção de fórmula em planilhas, apóstrofo antes de = + - @. */
export function csvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function auditCsv(events: readonly AuditEventView[], zone: string = DEFAULT_UNIT_TIME_ZONE): string {
  const moment = (iso: string) => new Date(iso).toLocaleString('pt-BR', { timeZone: safeTimeZone(zone) });
  const lines = [['Data e hora', 'Assunto', 'Quem fez', 'Pessoa afetada', 'Descrição', 'Antes e depois', 'Request id'].map(csvCell).join(';')];
  for (const event of events) {
    lines.push([
      moment(event.occurredAt), event.topicLabel, event.actor.name, event.affected?.name ?? '', event.text,
      event.changes.map((change) => `${change.label}: ${change.before} → ${change.after}`).join(' | '), event.requestId ?? '',
    ].map(csvCell).join(';'));
  }
  return `﻿${lines.join('\r\n')}\r\n`;
}

type Query = { from?: string; to?: string; actor?: string; person?: string; topic?: string; format?: string };

export function registerUnitAuditRoutes(app: FastifyInstance, pool: Pool): void {
  app.get<{ Querystring: Query }>('/unit/audit', {
    schema: { querystring: { type: 'object', additionalProperties: false, properties: {
      from: { type: 'string', maxLength: 10 }, to: { type: 'string', maxLength: 10 }, actor: { type: 'string', maxLength: 255 },
      person: { type: 'string', maxLength: 255 }, topic: { type: 'string', maxLength: 20 }, format: { type: 'string', enum: ['json', 'csv'] },
    } } },
    config: { permission: 'audit.read' },
  }, async (request, reply) => {
    const { session } = lawContext(request);
    const { from, to, actor, person, topic, format } = request.query;
    if ((from !== undefined && !isAuditDay(from)) || (to !== undefined && !isAuditDay(to)) || (from && to && from > to)
      || (topic !== undefined && !(AUDIT_TOPICS as readonly string[]).includes(topic))) return reply.code(422).send({ error: 'invalid_filter' });
    const filters: AuditFilters = { from, to, actor: actor || undefined, person: person || undefined, topic: topic as AuditTopic | undefined };
    if (format === 'csv') {
      const result = await listUnitAudit(pool, session.tenant, filters, 5000);
      return reply.header('Content-Type', 'text/csv; charset=utf-8').header('Content-Disposition', 'attachment; filename="auditoria-sistema.csv"').send(auditCsv(result.events, await unitTimeZones(pool).zoneOf(session.tenant)));
    }
    const result = await listUnitAudit(pool, session.tenant, filters, 200);
    return { ...result, topics: AUDIT_TOPICS.map((id) => ({ id, label: AUDIT_TOPIC_LABELS[id] })) };
  });
}
