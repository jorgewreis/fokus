import { randomUUID } from 'node:crypto';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { isValidCnjNumber, type LawCourtEntry, type LawMovementLink, type LawMovementLinks, type LawMovementSuggestion,
  type LawMovementTaskRef, type LawTypeMovements } from '@fokus/contracts';
import type { LawSession } from '@fokus/auth';
import { hasLawPermission, type LawRole } from './authorization.js';
import { ProcessService } from './processes.js';
import type { CnjTableService } from './cnj-tables.js';

export class MovementProcessNotFoundError extends Error {}
export class MovementLinkConflictError extends Error {}
export class MovementLinkInvalidError extends Error {}

const dayOf = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bahia', year: 'numeric', month: '2-digit', day: '2-digit' });

/** Chave estável do movimento: o DataJud não entrega identificador próprio, então vale o código com a data e hora. */
export const movementKey = (entry: Pick<LawCourtEntry, 'code' | 'at' | 'date'>): string | null =>
  entry.code ? `${entry.code}:${entry.at ?? entry.date ?? ''}` : null;

const entryDay = (entry: LawCourtEntry): string | null =>
  entry.at ? dayOf.format(new Date(entry.at)) : entry.date;

export type SuggestionTask = { id: string; typeId: string; completedAt: string | null };

/**
 * Pareia movimentos do DataJud com tarefas concluídas do mesmo tipo e do mesmo dia (calendário da unidade).
 * Cada movimento e cada tarefa entram em no máximo um par; entre candidatas, vence a conclusão mais próxima.
 */
export function suggestPairs(entries: readonly LawCourtEntry[], tasks: readonly SuggestionTask[],
  codesByType: ReadonlyMap<string, ReadonlySet<number>>, linkedKeys: ReadonlySet<string>, linkedTasks: ReadonlySet<string>,
): Array<{ entry: LawCourtEntry; key: string; task: SuggestionTask }> {
  const free = tasks.filter((task) => task.completedAt && !linkedTasks.has(task.id));
  const used = new Set<string>();
  const pairs: Array<{ entry: LawCourtEntry; key: string; task: SuggestionTask }> = [];
  for (const entry of entries) {
    const key = movementKey(entry);
    const day = entryDay(entry);
    if (!key || !day || linkedKeys.has(key) || !entry.code) continue;
    const anchor = new Date(entry.at ?? `${day}T12:00:00-03:00`).getTime();
    let best: SuggestionTask | null = null;
    let bestGap = Infinity;
    for (const task of free) {
      if (used.has(task.id) || !codesByType.get(task.typeId)?.has(entry.code)) continue;
      if (dayOf.format(new Date(task.completedAt!)) !== day) continue;
      const gap = Math.abs(new Date(task.completedAt!).getTime() - anchor);
      if (gap < bestGap) { best = task; bestGap = gap; }
    }
    if (best) { used.add(best.id); pairs.push({ entry, key, task: best }); }
  }
  return pairs;
}

type TaskRow = RowDataPacket & {
  id: string; spaceId: string; typeId: string; title: string; typeName: string; stage: string; assigneeIssuer: string | null;
  assigneeSubject: string | null; completedAt: Date | null; dueAt: Date | null;
};

export class MovementLinkService {
  private readonly processes: ProcessService;
  constructor(private readonly pool: Pool, private readonly tables?: CnjTableService) { this.processes = new ProcessService(pool); }

  private async readable(session: LawSession, role: LawRole, cnj: string) {
    const process = await this.processes.findByCnj(session, role, cnj);
    if (!process) throw new MovementProcessNotFoundError();
    return process;
  }

  /** Tarefas concluídas do processo (diretas ou filhas da expedição), com a hora da última conclusão. */
  private async completedTasks(session: LawSession, processId: string): Promise<TaskRow[]> {
    const [rows] = await this.pool.execute<TaskRow[]>(`SELECT wi.work_item_id AS id, wi.space_id AS spaceId, wi.item_type_id AS typeId,
        wi.title, t.name AS typeName, s.name AS stage, wi.assignee_issuer AS assigneeIssuer, wi.assignee_subject AS assigneeSubject,
        wi.due_at AS dueAt,
        (SELECT MAX(h.occurred_at) FROM law_work_item_stage_history h
          JOIN law_workflow_states hs ON hs.organization_id = h.organization_id AND hs.unit_id = h.unit_id AND hs.space_id = h.space_id
            AND hs.workflow_id = h.workflow_id AND hs.state_id = h.to_state_id AND hs.category = 'completed'
          WHERE h.organization_id = wi.organization_id AND h.unit_id = wi.unit_id AND h.space_id = wi.space_id
            AND h.work_item_id = wi.work_item_id) AS completedAt
      FROM law_work_items AS wi
      JOIN law_work_item_types AS t ON t.organization_id = wi.organization_id AND t.unit_id = wi.unit_id
        AND t.space_id = wi.space_id AND t.item_type_id = wi.item_type_id AND t.code NOT IN ('expedition', 'determination')
      JOIN law_workflow_states AS s ON s.organization_id = wi.organization_id AND s.unit_id = wi.unit_id
        AND s.space_id = wi.space_id AND s.workflow_id = wi.workflow_id AND s.state_id = wi.state_id AND s.category = 'completed'
      LEFT JOIN law_work_items AS parent ON parent.organization_id = wi.organization_id AND parent.unit_id = wi.unit_id
        AND parent.space_id = wi.space_id AND parent.work_item_id = wi.parent_item_id
      WHERE wi.organization_id = ? AND wi.unit_id = ? AND COALESCE(parent.process_id, wi.process_id) = ?
      ORDER BY wi.created_at LIMIT 200`, [session.tenant.organizationId, session.tenant.unitId, processId]);
    return rows;
  }

  private async names(session: LawSession): Promise<Map<string, string>> {
    const [people] = await this.pool.execute<Array<RowDataPacket & { issuer: string; subject: string; name: string | null }>>(
      'SELECT issuer, subject, display_name AS name FROM law_user_unit_assignments WHERE organization_id = ? AND unit_id = ?',
      [session.tenant.organizationId, session.tenant.unitId]);
    return new Map(people.filter((p) => p.name).map((p) => [`${p.issuer}\0${p.subject}`, p.name!]));
  }

  async forProcess(session: LawSession, role: LawRole, cnj: string): Promise<LawMovementLinks> {
    const process = await this.readable(session, role, cnj);
    const org = [session.tenant.organizationId, session.tenant.unitId] as const;
    const [consulted] = await this.pool.execute<Array<RowDataPacket & { entries: LawCourtEntry[] | null }>>(
      `SELECT result_entries AS entries FROM law_court_consultations
       WHERE organization_id = ? AND unit_id = ? AND process_id = ? AND source = 'datajud'`, [...org, process.id]);
    const entries = (consulted[0]?.entries ?? []).filter((entry) => entry.code);
    const tasks = await this.completedTasks(session, process.id);
    const names = await this.names(session);
    const ref = (row: TaskRow): LawMovementTaskRef => ({
      id: row.id, title: row.title, typeName: row.typeName, stage: row.stage,
      assigneeName: row.assigneeIssuer ? names.get(`${row.assigneeIssuer}\0${row.assigneeSubject}`) ?? null : null,
      completedAt: row.completedAt ? new Date(row.completedAt).toISOString() : null, dueAt: row.dueAt ? new Date(row.dueAt).toISOString() : null,
    });
    const byId = new Map(tasks.map((row) => [row.id, row]));

    const [linkRows] = await this.pool.execute<Array<RowDataPacket & { taskId: string; key: string; code: number; at: string | null; linkedAt: Date }>>(
      `SELECT work_item_id AS taskId, movement_key AS \`key\`, movement_code AS code, movement_at AS at, linked_at AS linkedAt
       FROM law_task_movement_links WHERE organization_id = ? AND unit_id = ? AND process_id = ?`, [...org, process.id]);
    const links: LawMovementLink[] = [];
    for (const row of linkRows) {
      const found = byId.get(row.taskId);
      const task = found ? ref(found) : await this.taskRef(session, row.taskId, names);
      if (task) links.push({ movementKey: row.key, code: row.code, at: row.at, task, linkedAt: row.linkedAt.toISOString() });
    }

    const [mapRows] = await this.pool.execute<Array<RowDataPacket & { typeId: string; code: number }>>(
      'SELECT item_type_id AS typeId, movement_code AS code FROM law_task_type_cnj_movements WHERE organization_id = ? AND unit_id = ?', [...org]);
    const codesByType = new Map<string, Set<number>>();
    for (const row of mapRows) (codesByType.get(row.typeId) ?? codesByType.set(row.typeId, new Set()).get(row.typeId)!).add(row.code);

    const linkedTasks = new Set(linkRows.map((row) => row.taskId));
    const pairs = suggestPairs(entries, tasks.map((row) => ({
      id: row.id, typeId: row.typeId, completedAt: row.completedAt ? new Date(row.completedAt).toISOString() : null,
    })), codesByType, new Set(linkRows.map((row) => row.key)), linkedTasks);
    const suggestions: LawMovementSuggestion[] = pairs.map((pair) => ({
      movementKey: pair.key, code: pair.entry.code!, at: pair.entry.at ?? pair.entry.date, task: ref(byId.get(pair.task.id)!),
    }));
    const candidates = tasks.filter((row) => !linkedTasks.has(row.id)).map(ref);
    return { links, suggestions, candidates };
  }

  private async taskRef(session: LawSession, id: string, names: Map<string, string>): Promise<LawMovementTaskRef | null> {
    const [rows] = await this.pool.execute<TaskRow[]>(`SELECT wi.work_item_id AS id, wi.title, t.name AS typeName, s.name AS stage,
        wi.assignee_issuer AS assigneeIssuer, wi.assignee_subject AS assigneeSubject, wi.due_at AS dueAt, NULL AS completedAt
      FROM law_work_items wi JOIN law_work_item_types t ON t.organization_id = wi.organization_id AND t.unit_id = wi.unit_id
        AND t.space_id = wi.space_id AND t.item_type_id = wi.item_type_id
      JOIN law_workflow_states s ON s.organization_id = wi.organization_id AND s.unit_id = wi.unit_id AND s.space_id = wi.space_id
        AND s.workflow_id = wi.workflow_id AND s.state_id = wi.state_id
      WHERE wi.organization_id = ? AND wi.unit_id = ? AND wi.work_item_id = ? LIMIT 1`,
    [session.tenant.organizationId, session.tenant.unitId, id]);
    const row = rows[0];
    if (!row) return null;
    return { id: row.id, title: row.title, typeName: row.typeName, stage: row.stage, completedAt: null,
      assigneeName: row.assigneeIssuer ? names.get(`${row.assigneeIssuer}\0${row.assigneeSubject}`) ?? null : null,
      dueAt: row.dueAt ? new Date(row.dueAt).toISOString() : null };
  }

  /** Confirma o vínculo. Revalida no servidor: o movimento tem de existir na consulta e a tarefa tem de ser do processo. */
  async link(session: LawSession, role: LawRole, cnj: string, workItemId: string, key: string): Promise<void> {
    const forProcess = await this.forProcess(session, role, cnj);
    const process = await this.readable(session, role, cnj);
    const task = forProcess.candidates.find((item) => item.id === workItemId);
    if (!task) throw new MovementLinkInvalidError();
    const [consulted] = await this.pool.execute<Array<RowDataPacket & { entries: LawCourtEntry[] | null }>>(
      `SELECT result_entries AS entries FROM law_court_consultations
       WHERE organization_id = ? AND unit_id = ? AND process_id = ? AND source = 'datajud'`,
      [session.tenant.organizationId, session.tenant.unitId, process.id]);
    const entry = (consulted[0]?.entries ?? []).find((item) => movementKey(item) === key);
    if (!entry?.code) throw new MovementLinkInvalidError();
    const [rows] = await this.pool.execute<Array<RowDataPacket & { spaceId: string }>>(
      `SELECT space_id AS spaceId FROM law_work_items WHERE organization_id = ? AND unit_id = ? AND work_item_id = ? LIMIT 1`,
      [session.tenant.organizationId, session.tenant.unitId, workItemId]);
    if (!rows[0]) throw new MovementLinkInvalidError();
    try {
      await this.pool.execute(`INSERT INTO law_task_movement_links (organization_id, unit_id, space_id, work_item_id, process_id,
        movement_key, movement_code, movement_at, linked_by_issuer, linked_by_subject) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [session.tenant.organizationId, session.tenant.unitId, rows[0].spaceId, workItemId, process.id, key, entry.code,
        entry.at ?? entry.date, session.issuer, session.subject]);
    } catch (error) {
      if ((error as { code?: string }).code === 'ER_DUP_ENTRY') throw new MovementLinkConflictError();
      throw error;
    }
    await this.audit(session, 'work.movement.linked', workItemId, { movementKey: key, processId: process.id });
  }

  async unlink(session: LawSession, role: LawRole, cnj: string, workItemId: string): Promise<boolean> {
    const process = await this.readable(session, role, cnj);
    const [result] = await this.pool.execute(`DELETE FROM law_task_movement_links
      WHERE organization_id = ? AND unit_id = ? AND process_id = ? AND work_item_id = ?`,
    [session.tenant.organizationId, session.tenant.unitId, process.id, workItemId]);
    const removed = (result as { affectedRows: number }).affectedRows > 0;
    if (removed) await this.audit(session, 'work.movement.unlinked', workItemId, { processId: process.id });
    return removed;
  }

  private async audit(session: LawSession, action: string, resourceId: string, data: Record<string, unknown>): Promise<void> {
    await this.pool.execute(`INSERT INTO law_audit_events
      (event_id, organization_id, unit_id, actor_issuer, actor_subject, action_code, resource_type, resource_id, event_data)
      VALUES (?, ?, ?, ?, ?, ?, 'work_item', ?, ?)`,
    [randomUUID(), session.tenant.organizationId, session.tenant.unitId, session.issuer, session.subject, action, resourceId, JSON.stringify(data)]);
  }

  /** O mapa de códigos do CNJ por tipo de tarefa do espaço. */
  async typeMovements(session: LawSession, spaceId: string): Promise<LawTypeMovements[]> {
    const [types] = await this.pool.execute<Array<RowDataPacket & { id: string; name: string }>>(
      `SELECT item_type_id AS id, name FROM law_work_item_types WHERE organization_id = ? AND unit_id = ? AND space_id = ?
         AND status = 'active' AND code NOT IN ('expedition', 'determination') ORDER BY name`,
      [session.tenant.organizationId, session.tenant.unitId, spaceId]);
    const [codes] = await this.pool.execute<Array<RowDataPacket & { typeId: string; code: number; name: string | null }>>(
      `SELECT m.item_type_id AS typeId, m.movement_code AS code, c.name FROM law_task_type_cnj_movements m
       LEFT JOIN law_cnj_table_items c ON c.kind = 'movement' AND c.code = m.movement_code
       WHERE m.organization_id = ? AND m.unit_id = ? AND m.space_id = ? ORDER BY m.movement_code`,
      [session.tenant.organizationId, session.tenant.unitId, spaceId]);
    return types.map((type) => ({ typeId: type.id, typeName: type.name,
      movements: codes.filter((row) => row.typeId === type.id).map((row) => ({ code: row.code, name: row.name })) }));
  }

  async setTypeMovements(session: LawSession, spaceId: string, typeId: string, codes: readonly number[]): Promise<boolean> {
    const unique = [...new Set(codes)];
    const known = (await this.typeMovements(session, spaceId)).some((type) => type.typeId === typeId);
    if (!known) return false;
    for (const code of unique) if (!(await this.tables?.resolve('movement', code))) throw new MovementLinkInvalidError();
    const scope = [session.tenant.organizationId, session.tenant.unitId, spaceId, typeId];
    await this.pool.execute(`DELETE FROM law_task_type_cnj_movements
      WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND item_type_id = ?`, scope);
    for (const code of unique) {
      await this.pool.execute(`INSERT INTO law_task_type_cnj_movements (organization_id, unit_id, space_id, item_type_id, movement_code)
        VALUES (?, ?, ?, ?, ?)`, [...scope, code]);
    }
    await this.audit(session, 'work.type.movements.updated', typeId, { spaceId, codes: unique });
    return true;
  }
}

const cnjParams = { type: 'object', additionalProperties: false, required: ['cnj'], properties: { cnj: { type: 'string', minLength: 1, maxLength: 25 } } } as const;

export function registerMovementLinkRoutes(app: FastifyInstance, pool: Pool, tables: CnjTableService,
  service = new MovementLinkService(pool, tables)): void {
  const session = (request: FastifyRequest) => (request as unknown as { lawSession: LawSession }).lawSession;
  const guard = async (request: FastifyRequest, reply: FastifyReply, ...needs: Array<'process.read' | 'work.update' | 'work.catalog.manage' | 'work.read'>) => {
    reply.header('Cache-Control', 'no-store');
    const authorization = await app.authorizationService.resolve(session(request));
    if (!authorization || !needs.every((need) => hasLawPermission(authorization, need))) { reply.code(403).send({ error: 'permission_denied' }); return null; }
    return authorization;
  };
  const failure = (reply: FastifyReply, error: unknown) => {
    if (error instanceof MovementProcessNotFoundError) return reply.code(404).send({ error: 'process_not_found' });
    if (error instanceof MovementLinkConflictError) return reply.code(409).send({ error: 'movement_link_conflict' });
    if (error instanceof MovementLinkInvalidError) return reply.code(422).send({ error: 'movement_link_invalid' });
    throw error;
  };
  type CnjRoute = { Params: { cnj: string } };

  app.get<CnjRoute>('/processes/:cnj/movement-links', { schema: { params: cnjParams } }, async (request, reply) => {
    const authorization = await guard(request, reply, 'process.read');
    if (!authorization) return reply;
    if (!isValidCnjNumber(request.params.cnj)) return reply.code(422).send({ error: 'invalid_cnj' });
    try { return await service.forProcess(session(request), authorization.role, request.params.cnj); } catch (error) { return failure(reply, error); }
  });

  app.post<CnjRoute & { Body: { workItemId: string; movementKey: string } }>('/processes/:cnj/movement-links', {
    schema: { params: cnjParams, body: { type: 'object', additionalProperties: false, required: ['workItemId', 'movementKey'], properties: {
      workItemId: { type: 'string', minLength: 1, maxLength: 64 }, movementKey: { type: 'string', minLength: 3, maxLength: 80 } } } },
  }, async (request, reply) => {
    const authorization = await guard(request, reply, 'process.read', 'work.update');
    if (!authorization) return reply;
    if (!isValidCnjNumber(request.params.cnj)) return reply.code(422).send({ error: 'invalid_cnj' });
    try {
      await service.link(session(request), authorization.role, request.params.cnj, request.body.workItemId, request.body.movementKey);
      return reply.code(204).send();
    } catch (error) { return failure(reply, error); }
  });

  app.delete<{ Params: { cnj: string; workItemId: string } }>('/processes/:cnj/movement-links/:workItemId', {
    schema: { params: { type: 'object', additionalProperties: false, required: ['cnj', 'workItemId'], properties: {
      cnj: { type: 'string', minLength: 1, maxLength: 25 }, workItemId: { type: 'string', minLength: 1, maxLength: 64 } } } },
  }, async (request, reply) => {
    const authorization = await guard(request, reply, 'process.read', 'work.update');
    if (!authorization) return reply;
    if (!isValidCnjNumber(request.params.cnj)) return reply.code(422).send({ error: 'invalid_cnj' });
    try {
      const removed = await service.unlink(session(request), authorization.role, request.params.cnj, request.params.workItemId);
      return removed ? reply.code(204).send() : reply.code(404).send({ error: 'movement_link_not_found' });
    } catch (error) { return failure(reply, error); }
  });

  const spaceParams = { type: 'object', additionalProperties: false, required: ['spaceId'], properties: { spaceId: { type: 'string', minLength: 1, maxLength: 64 } } } as const;
  app.get<{ Params: { spaceId: string } }>('/workspaces/:spaceId/task-types/movements', { schema: { params: spaceParams } }, async (request, reply) => {
    if (!(await guard(request, reply, 'work.read'))) return reply;
    return { types: await service.typeMovements(session(request), request.params.spaceId) };
  });

  app.put<{ Params: { spaceId: string; typeId: string }; Body: { codes: number[] } }>('/workspaces/:spaceId/task-types/:typeId/movements', {
    schema: { params: { type: 'object', additionalProperties: false, required: ['spaceId', 'typeId'], properties: {
      spaceId: { type: 'string', minLength: 1, maxLength: 64 }, typeId: { type: 'string', minLength: 1, maxLength: 64 } } },
    body: { type: 'object', additionalProperties: false, required: ['codes'], properties: {
      codes: { type: 'array', maxItems: 50, items: { type: 'integer', minimum: 1, maximum: 4_294_967_295 } } } } },
  }, async (request, reply) => {
    if (!(await guard(request, reply, 'work.catalog.manage'))) return reply;
    try {
      const ok = await service.setTypeMovements(session(request), request.params.spaceId, request.params.typeId, request.body.codes);
      return ok ? reply.code(204).send() : reply.code(404).send({ error: 'task_type_not_found' });
    } catch (error) { return failure(reply, error); }
  });
}
