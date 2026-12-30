import type { LawSession } from '@fokus/auth';
import { lawControlEntryPreviewSchema, lawRoleLabel, lawProcessControlRecordsSchema, type LawControlEntry, type LawControlEntryPreview, type LawProcessControlRecords, type LawProcessPersonRole } from '@fokus/contracts';
import type { FastifyInstance } from 'fastify';
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { recordAudit } from './audit-log.js';
import { hasLawPermission, processVisibilitySql, type AuthorizationSnapshot, type LawRole } from './authorization.js';
import { ControlListService, ControlRecordInvalidError } from './control-lists.js';
import { registerDomainErrors, type DomainErrorMapping } from './http-errors.js';
import { lawContext } from './permission-gate.js';
import { formatCnjNumber } from './processes.js';
import { unitToday } from './unit-calendar.js';
import { roleLabelsOf } from './process-class.js';

/**
 * Entrada na lista de controle pela expedição (Jorge, 26/12/2026). O modelo da tarefa aponta a lista, e quem conclui diz as pessoas e a
 * data-base, porque o processo pode ter vários réus e vítimas. A inclusão sai na mesma transação da conclusão. Concluir sem incluir é
 * possível, com o motivo na Auditoria, para que o cadastro incompleto não impeça o trabalho.
 */
type Database = Pick<Pool, 'execute'> | Pick<PoolConnection, 'execute'>;
/** A tarefa alimenta uma lista, e quem conclui ainda não disse quem entra. */
export class ControlEntryRequiredError extends Error {}
/** Incluir exige ver processos e pessoas, como na própria lista. */
export class ControlEntryForbiddenError extends Error {}

/** O que quem conclui respondeu, e se o perfil pode incluir. */
export type ControlEntryAnswer = { entry?: LawControlEntry; allowed: boolean };
export const mayEnterControlList = (authorization: AuthorizationSnapshot): boolean => hasLawPermission(authorization, 'process.read') && hasLawPermission(authorization, 'person.read');

const trackedList = `law_task_model_tracking AS tr
  JOIN law_task_model_versions AS v ON v.organization_id = tr.organization_id AND v.unit_id = tr.unit_id AND v.space_id = tr.space_id AND v.model_id = tr.model_id
    AND v.version_number = tr.model_version_number
  JOIN law_control_lists AS l ON l.organization_id = v.organization_id AND l.unit_id = v.unit_id AND l.list_id = v.control_list_id AND l.archived_at IS NULL`;
const alreadyEntered = `EXISTS (SELECT 1 FROM law_control_list_records AS r WHERE r.organization_id = tr.organization_id AND r.unit_id = tr.unit_id
  AND r.origin_space_id = tr.space_id AND r.origin_task_id = tr.task_id)`;

/** A lista que a tarefa alimenta, pela versão do modelo que ela segue. Lista arquivada não recebe mais ninguém. */
async function targetOf(db: Database, session: LawSession, spaceId: string, taskId: string) {
  const [rows] = await db.execute<Array<RowDataPacket & { listId: string; listName: string; title: string; entered: number }>>(`SELECT l.list_id AS listId, l.name AS listName, wi.title, ${alreadyEntered} AS entered
    FROM ${trackedList}
    JOIN law_work_items AS wi ON wi.organization_id = tr.organization_id AND wi.unit_id = tr.unit_id AND wi.space_id = tr.space_id AND wi.work_item_id = tr.task_id
    WHERE tr.organization_id = ? AND tr.unit_id = ? AND tr.space_id = ? AND tr.task_id = ? LIMIT 1`, [session.tenant.organizationId, session.tenant.unitId, spaceId, taskId]);
  return rows[0] ? { listId: rows[0].listId, listName: rows[0].listName, title: rows[0].title, entered: Boolean(Number(rows[0].entered)) } : null;
}

const taskKey = (spaceId: string, taskId: string) => `${spaceId}/${taskId}`;
/** Das tarefas dadas, as que ao serem concluídas alimentam uma lista e ainda não alimentaram, com o nome dela. */
export async function pendingControlLists(db: Database, session: LawSession, tasks: readonly { spaceId: string; id: string }[]): Promise<(task: { spaceId: string; id: string }) => string | undefined> {
  if (!tasks.length) return () => undefined;
  const [rows] = await db.execute<Array<RowDataPacket & { spaceId: string; taskId: string; name: string }>>(`SELECT tr.space_id AS spaceId, tr.task_id AS taskId, l.name FROM ${trackedList}
    WHERE tr.organization_id = ? AND tr.unit_id = ? AND (tr.space_id, tr.task_id) IN (${tasks.map(() => '(?, ?)').join(', ')}) AND NOT ${alreadyEntered}`,
  [session.tenant.organizationId, session.tenant.unitId, ...tasks.flatMap(({ spaceId, id }) => [spaceId, id])]);
  const names = new Map(rows.map((row) => [taskKey(row.spaceId, row.taskId), row.name]));
  return ({ spaceId, id }) => names.get(taskKey(spaceId, id));
}

/** Inclui na lista quem a conclusão da tarefa indicou. Quem chama tem a tarefa travada e já conferiu o sigilo do processo. */
export async function enterControlList(connection: PoolConnection, pool: Pool, session: LawSession, spaceId: string, taskId: string, processId: string, answer: ControlEntryAnswer | undefined): Promise<void> {
  const target = await targetOf(connection, session, spaceId, taskId);
  if (!target || target.entered) return;
  const entry = answer?.entry;
  if (!entry) throw new ControlEntryRequiredError();
  if ('skipReason' in entry) {
    const reason = entry.skipReason.trim().replace(/\s+/g, ' ');
    if (!reason) throw new ControlRecordInvalidError();
    await recordAudit(connection, session, { action: 'work.control_list.entry_skipped', resourceType: 'work_item', resourceId: taskId, data: { listId: target.listId, list: target.listName, reason } });
    return;
  }
  if (!answer.allowed) throw new ControlEntryForbiddenError();
  await new ControlListService(pool).enter(connection, session, target.listId, { processId, personIds: entry.personIds, baseOn: entry.baseOn, values: entry.values,
    reason: `Conclusão da tarefa ${target.title}`.slice(0, 200), origin: { spaceId, taskId } });
}

export class ControlEntryService {
  constructor(private readonly pool: Pool) {}

  /** O que a tela de concluir pergunta. Nulo: a tarefa não alimenta lista, ou o perfil não abre o processo. */
  async preview(session: LawSession, role: LawRole, spaceId: string, taskId: string, allowed: boolean): Promise<LawControlEntryPreview | null> {
    const target = await targetOf(this.pool, session, spaceId, taskId);
    if (!target) return null;
    const scope = [session.tenant.organizationId, session.tenant.unitId];
    const visibility = processVisibilitySql('p', session, role);
    const [found] = await this.pool.execute<Array<RowDataPacket & { processId: string; cnj: string }>>(`SELECT p.process_id AS processId, p.cnj_digits AS cnj FROM law_work_items AS wi
      LEFT JOIN law_work_items AS parent ON parent.organization_id = wi.organization_id AND parent.unit_id = wi.unit_id AND parent.space_id = wi.space_id AND parent.work_item_id = wi.parent_item_id
      JOIN law_processes AS p ON p.organization_id = wi.organization_id AND p.unit_id = wi.unit_id AND p.process_id = COALESCE(parent.process_id, wi.process_id)
      WHERE wi.organization_id = ? AND wi.unit_id = ? AND wi.space_id = ? AND wi.work_item_id = ? AND ${visibility.sql} LIMIT 1`, [...scope, spaceId, taskId, ...visibility.values]);
    const process = found[0];
    if (!process) return null;
    const today = await unitToday(this.pool, session.tenant);
    const { fields, reviewDays } = await new ControlListService(this.pool).configuration(session, target.listId);
    const base = { list: { id: target.listId, name: target.listName, reviewDays, fields }, entered: target.entered, today, cnj: formatCnjNumber(process.cnj) };
    if (!allowed) return { ...base, people: null };
    const [people] = await this.pool.execute<Array<RowDataPacket & { personId: string; fullName: string; role: LawProcessPersonRole; indicted: number; active: number }>>(`SELECT l.person_id AS personId, l.indicted_on IS NOT NULL AS indicted, pe.full_name AS fullName, l.role_code AS role,
        EXISTS (SELECT 1 FROM law_control_list_records AS r WHERE r.organization_id = l.organization_id AND r.unit_id = l.unit_id AND r.list_id = ? AND r.process_id = l.process_id
          AND r.person_id = l.person_id AND r.closed_on IS NULL) AS active
      FROM law_process_people AS l JOIN law_people AS pe ON pe.organization_id = l.organization_id AND pe.unit_id = l.unit_id AND pe.person_id = l.person_id
      WHERE l.organization_id = ? AND l.unit_id = ? AND l.process_id = ? ORDER BY pe.full_name, l.person_id`, [target.listId, ...scope, process.processId]);
    const labels = (await roleLabelsOf(this.pool, session.tenant, [process.processId])).get(process.processId);
    return { ...base, people: people.map(({ personId, fullName, role: code, indicted, active }) => ({ personId, fullName, role: code, roleLabel: labels && lawRoleLabel(labels, code, Boolean(Number(indicted))), active: Boolean(Number(active)) })) };
  }

  /** Registros do processo em todas as listas da unidade, os ativos primeiro. Quem chama já conferiu o sigilo do processo. */
  async ofProcess(session: LawSession, processId: string): Promise<LawProcessControlRecords> {
    const [rows] = await this.pool.execute<Array<RowDataPacket & { id: string; listId: string; list: string; archived: number; personName: string; baseOn: string; nextReviewOn: string | null; closedOn: string | null; closeReason: string | null }>>(`SELECT
        r.record_id AS id, r.list_id AS listId, l.name AS list, l.archived_at IS NOT NULL AS archived, pe.full_name AS personName, DATE_FORMAT(r.base_on, '%Y-%m-%d') AS baseOn,
        DATE_FORMAT(r.next_review_on, '%Y-%m-%d') AS nextReviewOn, DATE_FORMAT(r.closed_on, '%Y-%m-%d') AS closedOn, r.close_reason AS closeReason
      FROM law_control_list_records AS r
      JOIN law_control_lists AS l ON l.organization_id = r.organization_id AND l.unit_id = r.unit_id AND l.list_id = r.list_id
      JOIN law_people AS pe ON pe.organization_id = r.organization_id AND pe.unit_id = r.unit_id AND pe.person_id = r.person_id
      WHERE r.organization_id = ? AND r.unit_id = ? AND r.process_id = ?
      ORDER BY r.closed_on IS NOT NULL, r.closed_on DESC, l.name, pe.full_name, r.record_id LIMIT 100`, [session.tenant.organizationId, session.tenant.unitId, processId]);
    return { today: await unitToday(this.pool, session.tenant), records: rows.map((row) => ({ id: row.id, listId: row.listId, list: row.list, archived: Boolean(Number(row.archived)), personName: row.personName,
      baseOn: row.baseOn, nextReviewOn: row.nextReviewOn, closedOn: row.closedOn, closeReason: row.closeReason })) };
  }
}

/** Lista que um modelo de tarefa pode alimentar: ativa e com registros próprios. A de réus presos se preenche sozinha. Fica travada até a versão ser gravada. */
export async function acceptsEntries(connection: PoolConnection, session: LawSession, listId: string): Promise<boolean> {
  const [rows] = await connection.execute<RowDataPacket[]>(`SELECT 1 FROM law_control_lists WHERE organization_id = ? AND unit_id = ? AND list_id = ? AND source = 'manual' AND archived_at IS NULL FOR SHARE`,
    [session.tenant.organizationId, session.tenant.unitId, listId]);
  return rows.length > 0;
}

export const controlEntryErrors: readonly DomainErrorMapping[] = [
  [ControlEntryRequiredError, 409, 'control_entry_required'],
  [ControlEntryForbiddenError, 403, 'control_entry_forbidden'],
];

const text = (maxLength: number) => ({ type: 'string', minLength: 1, maxLength }) as const;
type FindProcess = (session: LawSession, role: LawRole, cnj: string) => Promise<{ id: string } | null>;

export function registerControlEntryRoutes(app: FastifyInstance, pool: Pool, find: FindProcess, isValidCnj: (cnj: string) => boolean, service = new ControlEntryService(pool)): void {
  registerDomainErrors(app, controlEntryErrors);
  app.get<{ Params: { spaceId: string; workItemId: string } }>('/workspaces/:spaceId/work-items/:workItemId/control-entry', {
    schema: { params: { type: 'object', additionalProperties: false, required: ['spaceId', 'workItemId'], properties: { spaceId: text(64), workItemId: text(64) } }, response: { 200: lawControlEntryPreviewSchema } },
    config: { permission: 'work.update' },
  }, async (request) => {
    const { session, authorization } = lawContext(request);
    return { control: await service.preview(session, authorization.role, request.params.spaceId, request.params.workItemId, mayEnterControlList(authorization)) };
  });
  app.get<{ Params: { cnj: string } }>('/processes/:cnj/control-records', {
    schema: { params: { type: 'object', additionalProperties: false, required: ['cnj'], properties: { cnj: text(25) } }, response: { 200: lawProcessControlRecordsSchema } },
    config: { permission: ['work.read', 'process.read', 'person.read'] },
  }, async (request, reply) => {
    const { session, authorization } = lawContext(request);
    if (!isValidCnj(request.params.cnj)) return reply.code(422).send({ error: 'invalid_cnj' });
    const process = await find(session, authorization.role, request.params.cnj);
    if (!process) return reply.code(404).send({ error: 'process_not_found' });
    return service.ofProcess(session, process.id);
  });
}

