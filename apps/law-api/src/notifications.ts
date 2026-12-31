import { lawShortName } from '@fokus/contracts';
import { createHash } from 'node:crypto';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  LAW_NEAR_DUE_DAYS,
  LAW_NOTIFICATION_TYPES,
  lawNotificationReadSchema,
  type LawNotification,
  type LawNotificationList,
  type LawNotificationType,
} from '@fokus/contracts';
import type { LawSession } from '@fokus/auth';
import { recordConfidentialAccess } from './access-audit.js';
import { hasLawPermission, processVisibilitySql, type LawRole } from './authorization.js';
import { registerDomainErrors, type DomainErrorMapping } from './http-errors.js';
import { lawContext } from './permission-gate.js';
import { formatCnjNumber } from './processes.js';
import { SectorMoveService } from './sector-moves.js';
import { SectorService } from './sectors.js';
import { SignatureService } from './signatures.js';
import { isAllSpaces, readSpaceScope } from './space-scope.js';
import { DEFAULT_UNIT_TIME_ZONE, unitTimeZones, type UnitTimeZoneSource } from './unit-time-zone.js';
import { describeDue } from './work-listing.js';

export class NotificationWorkspaceNotFoundError extends Error {}

type TaskRow = RowDataPacket & {
  id: string; processId: string; title: string; cnjDigits: string; confidentialityLevel: number; dueAt: Date | null;
  assigneeSubject: string | null; assigneeIssuer: string | null; pending: number; raisedTo: string | null;
  stageOverdue: number; stageNotify: 'assignee' | 'lead' | 'both' | 'nobody' | null; stageKey: string | null;
};

/** Subjects carry any Unicode text up to 255 characters, so the key takes a short ASCII digest of them. */
const digest = (value: string): string => createHash('sha256').update(value).digest('hex').slice(0, 32);

const personKey = (issuer: string | null, subject: string | null): string => `${issuer ?? ''}\u0000${subject ?? ''}`;

/** The whole instant: any revised deadline makes the notice new, whatever the calendar. */
const instant = (value: Date | null): string => value ? value.toISOString() : 'none';

/**
 * What a task has to tell this user now. The key carries whatever makes the notice new again: a changed
 * deadline or another person indicated.
 */
export function taskNotices(task: {
  id: string; dueAt: Date | null; mine: boolean; pending: boolean; assigneeSubject: string | null; raisedTo?: string | null;
  stageOverdue?: boolean; stageNotify?: 'assignee' | 'lead' | 'both' | 'nobody' | null; stageKey?: string | null;
}, canConfirm: boolean, now: Date, zone: string = DEFAULT_UNIT_TIME_ZONE): { key: string; type: LawNotificationType; daysUntilDue: number | null }[] {
  const { dueStatus, daysUntilDue } = describeDue(task.dueAt, false, now, zone);
  const notices: { key: string; type: LawNotificationType; daysUntilDue: number | null }[] = [];
  const add = (type: LawNotificationType, mark: string) => notices.push({ key: `${type}:${task.id}:${mark}`, type, daysUntilDue });
  if (task.mine) {
    if (dueStatus === 'overdue') add('overdue', instant(task.dueAt));
    else if (daysUntilDue !== null && daysUntilDue <= LAW_NEAR_DUE_DAYS) add('due_soon', instant(task.dueAt));
    if (!task.pending) add('assignment', 'mine');
    // O sistema subiu a prioridade por atraso: o aviso é novo a cada nível.
    if (task.raisedTo) add('priority_raised', task.raisedTo);
  }
  if (task.pending && canConfirm) add('confirmation', digest(task.assigneeSubject ?? ''));
  // Etapa do modelo além do tempo máximo: avisa o alocado, a chefia ou ambos, conforme o modelo. O aviso é novo a cada etapa e entrada.
  if (task.stageOverdue && task.stageKey) {
    const toAssignee = task.mine && (task.stageNotify === 'assignee' || task.stageNotify === 'both');
    const toLead = canConfirm && (task.stageNotify === 'lead' || task.stageNotify === 'both');
    if (toAssignee || toLead) add('stage_overdue', task.stageKey);
  }
  return notices;
}

export class NotificationService {
  private readonly signatures: SignatureService;

  constructor(private readonly pool: Pool, private readonly zones: UnitTimeZoneSource = unitTimeZones(pool)) {
    this.signatures = new SignatureService(pool);
  }

  /**
   * Read from the work as it is now, so nothing the user may no longer see survives in a notice.
   * With the space `all` (REI-830) the notices of every active space of the unit come together, each one carrying its
   * space: reads and first sightings stay recorded per space.
   */
  async list(session: LawSession, role: LawRole, spaceId: string, canConfirm: boolean,
    now = new Date()): Promise<LawNotificationList> {
    const spaces = await readSpaceScope(this.pool, session, spaceId);
    if (!spaces) throw new NotificationWorkspaceNotFoundError();
    const zone = await this.zones.zoneOf(session.tenant);
    const items: LawNotification[] = [];
    for (const space of spaces.spaces) items.push(...await this.listSpace(session, role, space.id, canConfirm, now, zone));
    items.sort((left, right) => Number(left.read) - Number(right.read)
      || LAW_NOTIFICATION_TYPES.indexOf(left.type) - LAW_NOTIFICATION_TYPES.indexOf(right.type));
    return { items, unread: items.filter((item) => !item.read).length };
  }

  private async listSpace(session: LawSession, role: LawRole, spaceId: string, canConfirm: boolean,
    now: Date, zone: string): Promise<LawNotification[]> {
    const scope = [session.tenant.organizationId, session.tenant.unitId, spaceId] as const;
    const visibility = processVisibilitySql('p', session, role);
    const [rows] = await this.pool.execute<TaskRow[]>(`SELECT wi.work_item_id AS id, p.process_id AS processId, wi.title, p.cnj_digits AS cnjDigits,
        p.confidentiality_level AS confidentialityLevel, wi.due_at AS dueAt, wi.assignee_subject AS assigneeSubject,
        wi.assignee_issuer AS assigneeIssuer, wi.assignment_pending AS pending,
        IF(tr.escalated_levels > 0, wi.priority, NULL) AS raisedTo,
        COALESCE(tr.stage_position IS NOT NULL AND DATE_ADD(tr.stage_entered_at, INTERVAL st.maximum_days DAY) < ?, FALSE) AS stageOverdue,
        st.notify AS stageNotify, CONCAT(tr.stage_position, ':', UNIX_TIMESTAMP(tr.stage_entered_at)) AS stageKey
      FROM law_work_items AS wi
      LEFT JOIN law_task_model_tracking AS tr ON tr.organization_id = wi.organization_id AND tr.unit_id = wi.unit_id
        AND tr.space_id = wi.space_id AND tr.task_id = wi.work_item_id
      LEFT JOIN law_task_model_stages AS st ON st.organization_id = tr.organization_id AND st.unit_id = tr.unit_id AND st.space_id = tr.space_id
        AND st.model_id = tr.model_id AND st.version_number = tr.model_version_number AND st.position = tr.stage_position
      JOIN law_work_item_types AS t ON t.organization_id = wi.organization_id AND t.unit_id = wi.unit_id
        AND t.space_id = wi.space_id AND t.item_type_id = wi.item_type_id AND t.code NOT IN ('expedition', 'determination')
      JOIN law_workflow_states AS s ON s.organization_id = wi.organization_id AND s.unit_id = wi.unit_id
        AND s.space_id = wi.space_id AND s.workflow_id = wi.workflow_id AND s.state_id = wi.state_id AND s.is_terminal = FALSE
      LEFT JOIN law_work_items AS parent ON parent.organization_id = wi.organization_id AND parent.unit_id = wi.unit_id
        AND parent.space_id = wi.space_id AND parent.work_item_id = wi.parent_item_id
      JOIN law_processes AS p ON p.organization_id = wi.organization_id AND p.unit_id = wi.unit_id
        AND p.process_id = COALESCE(parent.process_id, wi.process_id)
      WHERE wi.organization_id = ? AND wi.unit_id = ? AND wi.space_id = ?
        AND ((wi.assignee_issuer = ? AND wi.assignee_subject = ?) OR (? = 1 AND wi.assignment_pending)
          OR (? = 1 AND tr.stage_position IS NOT NULL AND DATE_ADD(tr.stage_entered_at, INTERVAL st.maximum_days DAY) < ? AND st.notify IN ('lead', 'both')))
        AND ${visibility.sql}
      ORDER BY wi.due_at IS NULL, wi.due_at, wi.work_item_id LIMIT 500`,
    [now, ...scope, session.issuer, session.subject, canConfirm ? 1 : 0, canConfirm ? 1 : 0, now, ...visibility.values]);

    const notices: Omit<LawNotification, 'read' | 'firstSeenAt' | 'assigneeName'>[] = (await this.signatures.pending(session, role, spaceId)).map((item) => ({
      key: `signature:${item.id}`, spaceId, type: 'signature' as const, workItemId: item.workItemId, title: item.title, cnj: item.cnj,
      confidentialityLevel: item.confidentialityLevel, dueAt: item.dueAt,
      daysUntilDue: describeDue(item.dueAt ? new Date(item.dueAt) : null, false, now, zone).daysUntilDue,
    }));
    // Setor ativo sem responsável nem suplente: avisa a chefia no mesmo dia, enquanto durar (REI-684). O aviso some quando alguém é indicado, e a chave
    // carrega quem consta no setor: uma nova lacuna (a pessoa indicada saiu) é um aviso novo, não o antigo já lido.
    if (canConfirm) {
      const moves = new SectorMoveService(this.pool);
      for (const sector of (await new SectorService(this.pool).list(session, spaceId)).filter((item) => item.status === 'active' && item.health === 'no_responsible')) {
        notices.push({
          key: `sector_unattended:${sector.id}:${digest(`${sector.responsible?.subject ?? ''}|${sector.deputy?.subject ?? ''}`)}`, spaceId, type: 'sector_unattended', workItemId: sector.id, title: sector.name, cnj: '',
          confidentialityLevel: 0, dueAt: null, daysUntilDue: null,
          sector: { id: sector.id, name: sector.name, headTitle: sector.headTitle, processCount: await moves.countIn(session.tenant, sector.id) },
        });
      }
    }
    const names = await this.names(scope);
    const signed = await this.assignees(scope, notices.map((notice) => notice.workItemId));
    const nameOf = new Map<string, string | null>(notices.map((notice) => [notice.key, names.get(signed.get(notice.workItemId) ?? '') ?? null]));
    const shown: TaskRow[] = [];
    for (const row of rows) {
      const mine = row.assigneeIssuer === session.issuer && row.assigneeSubject === session.subject;
      const found = taskNotices({ ...row, mine, pending: Boolean(row.pending), stageOverdue: Boolean(row.stageOverdue) }, canConfirm, now, zone);
      if (found.length) shown.push(row);
      for (const notice of found) {
        notices.push({
          ...notice, spaceId, workItemId: row.id, title: row.title, cnj: formatCnjNumber(row.cnjDigits),
          confidentialityLevel: row.confidentialityLevel as LawNotification['confidentialityLevel'],
          dueAt: row.dueAt?.toISOString() ?? null,
        });
        nameOf.set(notice.key, names.get(personKey(row.assigneeIssuer, row.assigneeSubject)) ?? null);
      }
    }
    await recordConfidentialAccess(this.pool, session, shown, 'notification.list');
    const [reads] = await this.pool.execute<Array<RowDataPacket & { key: string }>>(`SELECT notification_key AS \`key\`
      FROM law_notification_reads WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND subject = ? AND issuer = ?`,
    [...scope, session.subject, session.issuer]);
    const seen = new Set(reads.map((row) => row.key));
    const firstSeen = await this.firstSeen(scope, session, notices.map((notice) => notice.key), now);
    return notices.map((notice) => ({ ...notice, read: seen.has(notice.key), firstSeenAt: (firstSeen.get(notice.key) ?? now).toISOString(),
      assigneeName: nameOf.get(notice.key) ?? null }));
  }

  /** Display names of the people of the unit, by issuer and subject. */
  private async names(scope: readonly [string, string, string]): Promise<Map<string, string>> {
    const [people] = await this.pool.execute<Array<RowDataPacket & { issuer: string; subject: string; name: string | null }>>(
      `SELECT issuer, subject, display_name AS name FROM law_user_unit_assignments WHERE organization_id = ? AND unit_id = ?`,
      [scope[0], scope[1]]);
    return new Map(people.filter((person) => person.name).map((person) => [personKey(person.issuer, person.subject), lawShortName(person.name)]));
  }

  /** The person each task is assigned to, by task, for the notices that do not come with it. */
  private async assignees(scope: readonly [string, string, string], ids: readonly string[]): Promise<Map<string, string>> {
    const found = new Map<string, string>();
    const unique = [...new Set(ids)];
    for (let from = 0; from < unique.length; from += 500) {
      const chunk = unique.slice(from, from + 500);
      const [rows] = await this.pool.query<Array<RowDataPacket & { id: string; issuer: string | null; subject: string | null }>>(
        `SELECT work_item_id AS id, assignee_issuer AS issuer, assignee_subject AS subject FROM law_work_items
         WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND work_item_id IN (?) AND assignee_subject IS NOT NULL`,
        [...scope, chunk]);
      for (const row of rows) found.set(row.id, personKey(row.issuer, row.subject));
    }
    return found;
  }

  /** Remembers when each notice first appeared for this user, so the inbox can group them by day. */
  private async firstSeen(scope: readonly [string, string, string], session: LawSession, keys: readonly string[],
    now: Date): Promise<Map<string, Date>> {
    for (let from = 0; from < keys.length; from += 500) {
      const rows = keys.slice(from, from + 500).map((key) => [...scope, session.issuer, session.subject, key, now]);
      await this.pool.query(`INSERT IGNORE INTO law_notification_first_seen
        (organization_id, unit_id, space_id, issuer, subject, notification_key, first_seen_at) VALUES ?`, [rows]);
    }
    const [stored] = await this.pool.execute<Array<RowDataPacket & { key: string; at: Date }>>(`SELECT notification_key AS \`key\`, first_seen_at AS at
      FROM law_notification_first_seen WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND subject = ? AND issuer = ?`,
    [...scope, session.subject, session.issuer]);
    return new Map(stored.map((row) => [row.key, row.at]));
  }

  /** Only notices the user has right now can be marked, so the table never takes arbitrary text. */
  async markRead(session: LawSession, role: LawRole, spaceId: string, canConfirm: boolean, keys: readonly string[],
    now = new Date()): Promise<void> {
    // A leitura é gravada por espaço: no escopo agregado a tela marca cada aviso no espaço que ele traz.
    if (isAllSpaces(spaceId)) throw new NotificationWorkspaceNotFoundError();
    // O mesmo relógio da lista: só se marca o aviso que existe nesse instante.
    const current = new Set((await this.list(session, role, spaceId, canConfirm, now)).items.map((item) => item.key));
    for (const key of keys.filter((item) => current.has(item))) {
      await this.pool.execute(`INSERT IGNORE INTO law_notification_reads
        (organization_id, unit_id, space_id, issuer, subject, notification_key) VALUES (?, ?, ?, ?, ?, ?)`,
      [session.tenant.organizationId, session.tenant.unitId, spaceId, session.issuer, session.subject, key]);
    }
  }
}

const spaceParams = {
  type: 'object', additionalProperties: false, required: ['spaceId'],
  properties: { spaceId: { type: 'string', minLength: 1, maxLength: 64 } },
} as const;

/** Espaço inexistente ou inativo; o módulo de mensagens responde o mesmo erro, porque a prévia lê os avisos. */
export const notificationErrors: readonly DomainErrorMapping[] = [
  [NotificationWorkspaceNotFoundError, 404, 'workspace_not_found'],
];

export function registerNotificationRoutes(app: FastifyInstance, pool: Pool, service = new NotificationService(pool)): void {
  registerDomainErrors(app, notificationErrors);
  // Quem lê o trabalho vê os avisos; quem confirma indicações também recebe os de confirmação e os da chefia.
  const handle = async <T>(request: FastifyRequest, reply: FastifyReply,
    action: (session: LawSession, role: LawRole, canConfirm: boolean) => Promise<T>) => {
    const { session, authorization } = lawContext(request);
    const result = await action(session, authorization.role, hasLawPermission(authorization, 'work.confirm_assignment'));
    return result === undefined ? reply.code(204).send() : reply.send(result);
  };
  type Params = { spaceId: string };
  app.get<{ Params: Params }>('/workspaces/:spaceId/notifications', { schema: { params: spaceParams }, config: { permission: 'work.read' } },
    (request, reply) => handle(request, reply, (session, role, canConfirm) =>
      service.list(session, role, request.params.spaceId, canConfirm)));
  app.post<{ Params: Params; Body: { keys: string[] } }>('/workspaces/:spaceId/notifications/read',
    { schema: { params: spaceParams, body: lawNotificationReadSchema }, config: { permission: 'work.read' } },
    (request, reply) => handle(request, reply, (session, role, canConfirm) =>
      service.markRead(session, role, request.params.spaceId, canConfirm, request.body.keys)));
}
