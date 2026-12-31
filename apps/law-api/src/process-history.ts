/**
 * Histórico de sigilo, situação, classe e inclusões na ficha do processo (REI-858).
 * Lê `law_audit_events` já emitidos e devolve frases via `describeAudit`.
 */
import type { Pool, RowDataPacket } from 'mysql2/promise';
import type { LawSession } from '@fokus/auth';
import { lawShortName, type LawProcessHistory, type LawProcessHistoryEvent } from '@fokus/contracts';
import { describeAudit } from './audit-text.js';

/** Eventos de cadastro (sigilo/classe/situação): qualquer quem lê a ficha. */
const HISTORY_METADATA_ACTIONS = [
  'process.updated',
  'process.situation.changed',
] as const;

/** Roster de inclusões: mesma barreira da lista viva (process.inclusions.manage + juiz/lead). */
const HISTORY_INCLUSION_ACTIONS = [
  'process.inclusion.granted',
  'process.inclusion.revoked',
  'process.inclusion.autogranted',
] as const;

const HISTORY_ACTIONS = [...HISTORY_METADATA_ACTIONS, ...HISTORY_INCLUSION_ACTIONS] as const;

const HISTORY_UPDATE_FIELDS = new Set(['confidentialityLevel', 'className', 'competence']);

export type ProcessHistoryOptions = {
  /** Quando falso, omite eventos de inclusão (evita vazar roster a quem só tem process.read). */
  includeInclusions?: boolean;
  limit?: number;
};

type Row = RowDataPacket & {
  id: string;
  occurredAt: Date | string;
  action: string;
  resourceType: string;
  resourceId: string;
  actorSubject: string;
  eventData: unknown;
};

function parseData(value: unknown): Record<string, unknown> {
  let data = value;
  if (typeof data === 'string') {
    try { data = JSON.parse(data); } catch { data = {}; }
  }
  return data && typeof data === 'object' && !Array.isArray(data) ? data as Record<string, unknown> : {};
}

/** Só entra no painel o que a issue pede: sigilo/classe (via update), situação e inclusões. */
export function isProcessHistoryEvent(action: string, data: Record<string, unknown>): boolean {
  if (action === 'process.updated') {
    const changed = Array.isArray(data.changed) ? data.changed.map(String) : [];
    if (changed.some((field) => HISTORY_UPDATE_FIELDS.has(field))) return true;
    const changes = data.changes && typeof data.changes === 'object' && !Array.isArray(data.changes)
      ? Object.keys(data.changes as Record<string, unknown>) : [];
    return changes.some((field) => HISTORY_UPDATE_FIELDS.has(field));
  }
  return (HISTORY_ACTIONS as readonly string[]).includes(action) && action !== 'process.updated';
}

function affectedSubjectOf(action: string, data: Record<string, unknown>): string | null {
  if (!action.startsWith('process.inclusion.')) return null;
  return typeof data.includedSubject === 'string' ? data.includedSubject : null;
}

export class ProcessHistoryService {
  constructor(private readonly pool: Pool) {}

  async list(session: LawSession, processId: string, options: ProcessHistoryOptions = {}): Promise<LawProcessHistory> {
    const capped = Math.min(Math.max(Math.trunc(options.limit ?? 100) || 100, 1), 200);
    const actions = options.includeInclusions ? [...HISTORY_ACTIONS] : [...HISTORY_METADATA_ACTIONS];
    const [rows] = await this.pool.execute<Row[]>(`
      SELECT event_id AS id, occurred_at AS occurredAt, action_code AS action, resource_type AS resourceType,
        resource_id AS resourceId, actor_subject AS actorSubject, event_data AS eventData
      FROM law_audit_events
      WHERE organization_id = ? AND unit_id = ? AND resource_type = 'process' AND resource_id = ?
        AND action_code IN (${actions.map(() => '?').join(', ')})
      ORDER BY occurred_at DESC, event_id DESC
      LIMIT ${capped + 50}
    `, [session.tenant.organizationId, session.tenant.unitId, processId, ...actions]);

    const subjects = new Set<string>();
    for (const row of rows) {
      subjects.add(row.actorSubject);
      const affected = affectedSubjectOf(row.action, parseData(row.eventData));
      if (affected) subjects.add(affected);
    }
    const names = await this.namesOf(session, [...subjects]);
    const nameOf = (subject: string) => names.get(subject) ?? subject;

    const events: LawProcessHistoryEvent[] = [];
    for (const row of rows) {
      if (events.length >= capped) break;
      const data = parseData(row.eventData);
      if (!isProcessHistoryEvent(row.action, data)) continue;
      const affected = affectedSubjectOf(row.action, data);
      const described = describeAudit(
        row.action, row.resourceId, data,
        { actor: nameOf(row.actorSubject), affected: affected ? nameOf(affected) : null },
        row.resourceType,
      );
      if (!described) continue;
      events.push({
        id: row.id,
        occurredAt: new Date(row.occurredAt).toISOString(),
        action: row.action,
        text: described.text,
        actor: { subject: row.actorSubject, name: nameOf(row.actorSubject) },
        changes: described.changes,
      });
    }
    return { events };
  }

  private async namesOf(session: LawSession, subjects: string[]): Promise<Map<string, string>> {
    if (!subjects.length) return new Map();
    const [members] = await this.pool.execute<Array<RowDataPacket & { subject: string; name: string | null }>>(`
      SELECT subject, display_name AS name FROM law_user_unit_assignments
      WHERE organization_id = ? AND unit_id = ? AND subject IN (${subjects.map(() => '?').join(', ')})
    `, [session.tenant.organizationId, session.tenant.unitId, ...subjects]);
    return new Map(members.map((member) => [member.subject, lawShortName(member.name) || member.subject]));
  }
}
