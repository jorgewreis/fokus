import { randomUUID } from 'node:crypto';
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import {
  expeditionWorkspacePreset,
  lawExpeditionRegistrationSchema,
  lawExpeditionSchema,
  type LawExpedition,
  type LawExpeditionRegistration,
  type ExpeditionPriority,
} from '@fokus/contracts';
import type { LawSession } from '@fokus/auth';
import { hasLawPermission, type LawRole } from './authorization.js';
import { isValidCnjNumber } from '@fokus/contracts';

type WorkspaceRow = RowDataPacket & { status: 'active' | 'archived' };
type ProcessRow = RowDataPacket & {
  processId: string; cnjDigits: string; confidentialityLevel: number;
  createdByIssuer: string; createdBySubject: string;
};
type TypeRow = RowDataPacket & {
  id: string; code: string; name: string; workflowId: string; requiresAssignee: number; requiresDueDate: number;
  completionPolicy: 'manual' | 'all_children_of_type_terminal'; completionChildTypeId: string | null;
};
type StageRow = RowDataPacket & { id: string; code: string; name: string; terminal: number };
type ExpeditionItemRow = RowDataPacket & {
  id: string; parentId: string | null; typeCode: string; typeName: string; title: string; stage: string;
  assigneeSubject: string | null; dueAt: Date | string | null; processId: string | null; origin: string;
  priority: ExpeditionPriority; confidentialityLevel: number; createdAt: Date | string;
};

export class ExpeditionWorkspaceNotFoundError extends Error {}
export class ExpeditionCatalogConflictError extends Error {}
export class ExpeditionProcessNotFoundError extends Error {}
export class ExpeditionAssigneeNotFoundError extends Error {}
export class ExpeditionInvalidStateError extends Error {}
export class ExpeditionItemNotFoundError extends Error {}

function canReadProcess(row: ProcessRow, session: LawSession, role: LawRole): boolean {
  if (row.confidentialityLevel === 0) return true;
  if (row.confidentialityLevel === 1) return role === 'lead' || role === 'server';
  return row.createdByIssuer === session.issuer && row.createdBySubject === session.subject;
}

const asIso = (value: Date | string): string => value instanceof Date ? value.toISOString() : new Date(value).toISOString();

export class ExpeditionService {
  constructor(private readonly pool: Pool) {}

  async initializeCatalog(session: LawSession, spaceId: string): Promise<void> {
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const [spaces] = await connection.execute<WorkspaceRow[]>(`SELECT status FROM law_work_spaces
        WHERE organization_id = ? AND unit_id = ? AND space_id = ? LIMIT 1 FOR UPDATE`,
      [session.tenant.organizationId, session.tenant.unitId, spaceId]);
      if (spaces[0]?.status !== 'active') throw new ExpeditionWorkspaceNotFoundError();

      const scope = [session.tenant.organizationId, session.tenant.unitId, spaceId] as const;
      const [workflows] = await connection.execute<Array<RowDataPacket & { id: string }>>(`SELECT workflow_id AS id
        FROM law_workflows WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND code = ? LIMIT 1 FOR UPDATE`,
      [...scope, expeditionWorkspacePreset.workflow.code]);
      let workflowId = workflows[0]?.id;
      if (!workflowId) {
        workflowId = randomUUID();
        await connection.execute(`INSERT INTO law_workflows (organization_id, unit_id, space_id, workflow_id, code, name)
          VALUES (?, ?, ?, ?, ?, ?)`, [...scope, workflowId, expeditionWorkspacePreset.workflow.code, expeditionWorkspacePreset.workflow.name]);
      }

      const stageIds = new Map<string, string>();
      for (const [index, stage] of expeditionWorkspacePreset.workflow.stages.entries()) {
        const [existing] = await connection.execute<Array<RowDataPacket & { id: string }>>(`SELECT state_id AS id
          FROM law_workflow_states WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND workflow_id = ? AND code = ? LIMIT 1`,
        [...scope, workflowId, stage.code]);
        const id = existing[0]?.id ?? randomUUID();
        stageIds.set(stage.code, id);
        if (!existing.length) await connection.execute(`INSERT INTO law_workflow_states
          (organization_id, unit_id, space_id, workflow_id, state_id, code, name, category, position, is_terminal)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [...scope, workflowId, id, stage.code, stage.name, stage.category, index + 1, stage.terminal]);
      }
      for (const transition of expeditionWorkspacePreset.workflow.transitions) {
        const fromId = stageIds.get(transition.fromStageCode)!;
        const toId = stageIds.get(transition.toStageCode)!;
        const [existing] = await connection.execute<RowDataPacket[]>(`SELECT transition_id FROM law_workflow_transitions
          WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND workflow_id = ? AND from_state_id = ? AND to_state_id = ? LIMIT 1`,
        [...scope, workflowId, fromId, toId]);
        if (!existing.length) await connection.execute(`INSERT INTO law_workflow_transitions
          (organization_id, unit_id, space_id, workflow_id, transition_id, from_state_id, to_state_id, code, name)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, [...scope, workflowId, randomUUID(), fromId, toId, transition.code, transition.code]);
      }

      const types = new Map<string, string>();
      for (const type of expeditionWorkspacePreset.itemTypes) {
        const [existing] = await connection.execute<Array<RowDataPacket & { id: string; workflowId: string }>>(`SELECT item_type_id AS id, workflow_id AS workflowId
          FROM law_work_item_types WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND code = ? LIMIT 1`, [...scope, type.code]);
        const id = existing[0]?.id ?? randomUUID();
        if (existing[0] && existing[0].workflowId !== workflowId) throw new ExpeditionCatalogConflictError();
        types.set(type.code, id);
      }
      for (const type of expeditionWorkspacePreset.itemTypes) {
        const [existing] = await connection.execute<RowDataPacket[]>(`SELECT item_type_id FROM law_work_item_types
          WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND code = ? LIMIT 1`, [...scope, type.code]);
        if (existing.length) continue;
        const id = types.get(type.code);
        const childTypeId = type.completionChildTypeCode ? (types.get(type.completionChildTypeCode) ?? null) : null;
        if (!id || (type.completionChildTypeCode && !childTypeId)) throw new ExpeditionCatalogConflictError();
        const insertValues: (string | number | boolean | null)[] = [
          session.tenant.organizationId, session.tenant.unitId, spaceId, id, workflowId!, type.code, type.name!,
          Number(type.requiresAssignee ?? false), Number(type.requiresDueDate ?? false),
          type.defaultAssignmentMode ?? 'manual', type.completionPolicy ?? 'manual', childTypeId,
        ];
        await connection.execute(`INSERT INTO law_work_item_types
          (organization_id, unit_id, space_id, item_type_id, workflow_id, code, name, requires_assignee,
           requires_due_date, default_assignment_mode, completion_policy, completion_child_type_id)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, insertValues);
      }
      for (const hierarchy of expeditionWorkspacePreset.hierarchy) {
        const parentTypeId = types.get(hierarchy.parentTypeCode);
        const childTypeId = types.get(hierarchy.childTypeCode);
        if (!parentTypeId || !childTypeId) throw new ExpeditionCatalogConflictError();
        const [existing] = await connection.execute<RowDataPacket[]>(`SELECT hierarchy_rule_id FROM law_work_item_hierarchy_rules
          WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND parent_item_type_id = ? AND child_item_type_id = ? LIMIT 1`,
        [...scope, parentTypeId, childTypeId]);
        if (!existing.length) await connection.execute(`INSERT INTO law_work_item_hierarchy_rules
          (organization_id, unit_id, space_id, hierarchy_rule_id, parent_item_type_id, child_item_type_id, relationship_code, min_children, max_children)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, [
          ...scope, randomUUID(), parentTypeId, childTypeId, hierarchy.relationshipCode,
          hierarchy.minChildren, hierarchy.maxChildren,
        ]);
      }
      await this.audit(connection, session, 'work.expedition_catalog.initialized', 'work_space', spaceId, { version: expeditionWorkspacePreset.version });
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally { connection.release(); }
  }

  async create(session: LawSession, role: LawRole, spaceId: string, input: LawExpeditionRegistration): Promise<LawExpedition> {
    if (!isValidCnjNumber(input.processCnj) || input.origin.trim() !== input.origin || !input.origin.trim()
      || input.origin.length > 120 || input.determinationTitle.trim() !== input.determinationTitle
      || input.tasks.some((task) => task.title.trim() !== task.title || task.title.length > 500
        || !Number.isFinite(Date.parse(task.dueAt)))) throw new TypeError('Invalid expedition registration.');
    const digits = input.processCnj.replace(/\D/g, '');
    const [processRows] = await this.pool.execute<ProcessRow[]>(`SELECT process_id AS processId, cnj_digits AS cnjDigits,
      confidentiality_level AS confidentialityLevel, created_by_issuer AS createdByIssuer, created_by_subject AS createdBySubject
      FROM law_processes WHERE organization_id = ? AND unit_id = ? AND cnj_digits = ? LIMIT 1`,
    [session.tenant.organizationId, session.tenant.unitId, digits]);
    const process = processRows[0];
    if (!process || !canReadProcess(process, session, role)) throw new ExpeditionProcessNotFoundError();

    const expeditionId = randomUUID();
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const scope = [session.tenant.organizationId, session.tenant.unitId, spaceId] as const;
      const [spaces] = await connection.execute<WorkspaceRow[]>(`SELECT status FROM law_work_spaces
        WHERE organization_id = ? AND unit_id = ? AND space_id = ? LIMIT 1 FOR UPDATE`, [...scope]);
      if (spaces[0]?.status !== 'active') throw new ExpeditionWorkspaceNotFoundError();
      const [types] = await connection.execute<TypeRow[]>(`SELECT item_type_id AS id, code, name, workflow_id AS workflowId,
        requires_assignee AS requiresAssignee, requires_due_date AS requiresDueDate, completion_policy AS completionPolicy,
        completion_child_type_id AS completionChildTypeId FROM law_work_item_types
        WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND status = 'active' AND code IN ('expedition', 'determination', 'task')`, [...scope]);
      const typesByCode = new Map(types.map((type) => [type.code, type]));
      const expeditionType = typesByCode.get('expedition'); const determinationType = typesByCode.get('determination'); const taskType = typesByCode.get('task');
      if (!expeditionType || !determinationType || !taskType || types.some((type) => type.workflowId !== expeditionType.workflowId)) throw new ExpeditionCatalogConflictError();
      const [stages] = await connection.execute<StageRow[]>(`SELECT state_id AS id, code, name, is_terminal AS terminal
        FROM law_workflow_states WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND workflow_id = ?`,
      [...scope, expeditionType.workflowId]);
      const stageByCode = new Map(stages.map((stage) => [stage.code, stage]));
      const pending = stageByCode.get('pending');
      if (!pending) throw new ExpeditionCatalogConflictError();
      const [rules] = await connection.execute<Array<RowDataPacket & { id: string; parentTypeId: string; childTypeId: string }>>(`SELECT hierarchy_rule_id AS id,
        parent_item_type_id AS parentTypeId, child_item_type_id AS childTypeId FROM law_work_item_hierarchy_rules
        WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND parent_item_type_id = ?`, [...scope, expeditionType.id]);
      const ruleFor = (childTypeId: string) => rules.find((rule) => rule.childTypeId === childTypeId)?.id;
      const determinationRule = ruleFor(determinationType.id); const taskRule = ruleFor(taskType.id);
      if (!determinationRule || !taskRule) throw new ExpeditionCatalogConflictError();

      const assignees = [...new Set(input.tasks.map((task) => task.assigneeSubject))];
      for (const subject of assignees) {
        const [rows] = await connection.execute<RowDataPacket[]>(`SELECT a.issuer FROM law_user_unit_assignments AS a
          JOIN law_user_unit_roles AS r ON r.issuer = a.issuer AND r.subject = a.subject
            AND r.organization_id = a.organization_id AND r.unit_id = a.unit_id AND r.status = 'active'
          WHERE a.issuer = ? AND a.subject = ? AND a.organization_id = ? AND a.unit_id = ? AND a.status = 'active' LIMIT 1`,
        [session.issuer, subject, session.tenant.organizationId, session.tenant.unitId]);
        if (!rows.length) throw new ExpeditionAssigneeNotFoundError();
      }

      const determinationId = randomUUID();
      const itemBase = [session.tenant.organizationId, session.tenant.unitId, spaceId] as const;
      await connection.execute(`INSERT INTO law_work_items
        (organization_id, unit_id, space_id, work_item_id, item_type_id, workflow_id, state_id, title, process_id, origin, priority, confidentiality_level)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [
        ...itemBase, expeditionId, expeditionType.id, expeditionType.workflowId, pending.id, input.determinationTitle,
        process.processId, input.origin, input.priority, process.confidentialityLevel,
      ]);
      await connection.execute(`INSERT INTO law_work_items
        (organization_id, unit_id, space_id, work_item_id, item_type_id, workflow_id, state_id, parent_item_id, parent_item_type_id,
         hierarchy_rule_id, title, confidentiality_level)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [
        ...itemBase, determinationId, determinationType.id, determinationType.workflowId, pending.id,
        expeditionId, expeditionType.id, determinationRule, input.determinationTitle, process.confidentialityLevel,
      ]);
      const taskIds: string[] = [];
      for (const task of input.tasks) {
        const id = randomUUID(); taskIds.push(id);
        await connection.execute(`INSERT INTO law_work_items
          (organization_id, unit_id, space_id, work_item_id, item_type_id, workflow_id, state_id, parent_item_id, parent_item_type_id,
           hierarchy_rule_id, title, confidentiality_level, assignee_issuer, assignee_subject, due_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [
          ...itemBase, id, taskType.id, taskType.workflowId, pending.id, expeditionId, expeditionType.id, taskRule, task.title,
          process.confidentialityLevel, session.issuer, task.assigneeSubject, new Date(task.dueAt),
        ]);
      }
      await this.audit(connection, session, 'work.expedition.created', 'work_item', expeditionId, {
        processId: process.processId, origin: input.origin, priority: input.priority, determinationId, taskIds,
      });
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally { connection.release(); }
    const created = await this.get(session, role, spaceId, expeditionId);
    if (!created) throw new Error('Created expedition could not be read back.');
    return created;
  }

  async list(session: LawSession, role: LawRole, spaceId: string): Promise<LawExpedition[]> {
    const [roots] = await this.pool.execute<Array<RowDataPacket & { id: string }>>(`SELECT root.work_item_id AS id
      FROM law_work_items AS root JOIN law_processes AS p ON p.organization_id = root.organization_id
        AND p.unit_id = root.unit_id AND p.process_id = root.process_id
      JOIN law_work_item_types AS t ON t.organization_id = root.organization_id AND t.unit_id = root.unit_id
        AND t.space_id = root.space_id AND t.item_type_id = root.item_type_id
      WHERE root.organization_id = ? AND root.unit_id = ? AND root.space_id = ? AND t.code = 'expedition'
        AND (p.confidentiality_level = 0 OR (p.confidentiality_level = 1 AND ? IN ('lead', 'server'))
          OR (p.confidentiality_level >= 2 AND p.created_by_issuer = ? AND p.created_by_subject = ?))
      ORDER BY root.created_at DESC, root.work_item_id`,
    [session.tenant.organizationId, session.tenant.unitId, spaceId, role, session.issuer, session.subject]);
    const items: LawExpedition[] = [];
    for (const root of roots) { const item = await this.get(session, role, spaceId, root.id); if (item) items.push(item); }
    return items;
  }

  async get(session: LawSession, role: LawRole, spaceId: string, expeditionId: string): Promise<LawExpedition | null> {
    const [rows] = await this.pool.execute<ExpeditionItemRow[]>(`SELECT wi.work_item_id AS id, wi.parent_item_id AS parentId,
      wt.code AS typeCode, wt.name AS typeName, wi.title, s.code AS stage, wi.assignee_subject AS assigneeSubject,
      wi.due_at AS dueAt, wi.process_id AS processId, wi.origin, wi.priority, wi.confidentiality_level AS confidentialityLevel,
      wi.created_at AS createdAt, p.cnj_digits AS cnjDigits, p.created_by_issuer AS processCreatorIssuer,
      p.created_by_subject AS processCreatorSubject, p.confidentiality_level AS processConfidentialityLevel
      FROM law_work_items AS root
      JOIN law_work_item_types AS rootType ON rootType.organization_id = root.organization_id AND rootType.unit_id = root.unit_id
        AND rootType.space_id = root.space_id AND rootType.item_type_id = root.item_type_id AND rootType.code = 'expedition'
      JOIN law_processes AS p ON p.organization_id = root.organization_id AND p.unit_id = root.unit_id AND p.process_id = root.process_id
      JOIN law_work_items AS wi ON wi.organization_id = root.organization_id AND wi.unit_id = root.unit_id AND wi.space_id = root.space_id
        AND (wi.work_item_id = root.work_item_id OR wi.parent_item_id = root.work_item_id)
      JOIN law_work_item_types AS wt ON wt.organization_id = wi.organization_id AND wt.unit_id = wi.unit_id
        AND wt.space_id = wi.space_id AND wt.item_type_id = wi.item_type_id
      JOIN law_workflow_states AS s ON s.organization_id = wi.organization_id AND s.unit_id = wi.unit_id
        AND s.space_id = wi.space_id AND s.workflow_id = wi.workflow_id AND s.state_id = wi.state_id
      WHERE root.organization_id = ? AND root.unit_id = ? AND root.space_id = ? AND root.work_item_id = ?
        AND (p.confidentiality_level = 0 OR (p.confidentiality_level = 1 AND ? IN ('lead', 'server'))
          OR (p.confidentiality_level >= 2 AND p.created_by_issuer = ? AND p.created_by_subject = ?))
      ORDER BY CASE wt.code WHEN 'expedition' THEN 0 WHEN 'determination' THEN 1 ELSE 2 END, wi.created_at, wi.work_item_id`,
    [session.tenant.organizationId, session.tenant.unitId, spaceId, expeditionId, role, session.issuer, session.subject]);
    if (!rows.length) return null;
    const root = rows.find((row) => row.typeCode === 'expedition');
    const determination = rows.find((row) => row.typeCode === 'determination');
    if (!root || !determination || !root.processId) return null;
    return {
      id: root.id, spaceId, processId: root.processId, origin: root.origin, priority: root.priority,
      stage: root.stage, confidentialityLevel: root.confidentialityLevel as LawExpedition['confidentialityLevel'],
      createdAt: asIso(root.createdAt),
      determination: { id: determination.id, title: determination.title, stage: determination.stage },
      tasks: rows.filter((row) => row.typeCode === 'task').map((row) => ({
        id: row.id, title: row.title, type: row.typeName, stage: row.stage, assigneeSubject: row.assigneeSubject!,
        dueAt: asIso(row.dueAt!),
      })),
    };
  }

  async transitionTask(session: LawSession, role: LawRole, spaceId: string, workItemId: string, targetStageCode: string): Promise<void> {
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const [items] = await connection.execute<Array<RowDataPacket & {
        itemTypeId: string; workflowId: string; currentStageId: string; currentStage: string; parentId: string | null; code: string;
      }>>(`SELECT wi.item_type_id AS itemTypeId, wi.workflow_id AS workflowId, wi.state_id AS currentStageId,
        s.code AS currentStage, wi.parent_item_id AS parentId, t.code FROM law_work_items AS wi
        JOIN law_work_item_types AS t ON t.organization_id = wi.organization_id AND t.unit_id = wi.unit_id AND t.space_id = wi.space_id AND t.item_type_id = wi.item_type_id
        JOIN law_workflow_states AS s ON s.organization_id = wi.organization_id AND s.unit_id = wi.unit_id AND s.space_id = wi.space_id AND s.workflow_id = wi.workflow_id AND s.state_id = wi.state_id
        WHERE wi.organization_id = ? AND wi.unit_id = ? AND wi.space_id = ? AND wi.work_item_id = ? LIMIT 1 FOR UPDATE`,
      [session.tenant.organizationId, session.tenant.unitId, spaceId, workItemId]);
      const item = items[0];
      if (!item || item.code !== 'task' || !item.parentId) throw new ExpeditionItemNotFoundError();
      const [processes] = await connection.execute<ProcessRow[]>(`SELECT p.process_id AS processId, p.cnj_digits AS cnjDigits,
        p.confidentiality_level AS confidentialityLevel, p.created_by_issuer AS createdByIssuer, p.created_by_subject AS createdBySubject
        FROM law_work_items AS root JOIN law_processes AS p ON p.organization_id = root.organization_id
          AND p.unit_id = root.unit_id AND p.process_id = root.process_id
        WHERE root.organization_id = ? AND root.unit_id = ? AND root.space_id = ? AND root.work_item_id = ? LIMIT 1`,
      [session.tenant.organizationId, session.tenant.unitId, spaceId, item.parentId]);
      if (!processes[0] || !canReadProcess(processes[0], session, role)) throw new ExpeditionItemNotFoundError();
      const [targets] = await connection.execute<Array<RowDataPacket & { id: string; terminal: number }>>(`SELECT state_id AS id, is_terminal AS terminal
        FROM law_workflow_states WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND workflow_id = ? AND code = ? LIMIT 1`,
      [session.tenant.organizationId, session.tenant.unitId, spaceId, item.workflowId, targetStageCode]);
      const target = targets[0];
      if (!target) throw new ExpeditionInvalidStateError();
      const [transitions] = await connection.execute<RowDataPacket[]>(`SELECT transition_id FROM law_workflow_transitions
        WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND workflow_id = ? AND from_state_id = ? AND to_state_id = ? LIMIT 1`,
      [session.tenant.organizationId, session.tenant.unitId, spaceId, item.workflowId, item.currentStageId, target.id]);
      if (!transitions.length) throw new ExpeditionInvalidStateError();
      await connection.execute(`UPDATE law_work_items SET state_id = ? WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND work_item_id = ?`,
        [target.id, session.tenant.organizationId, session.tenant.unitId, spaceId, workItemId]);
      await this.audit(connection, session, 'work.task.stage_changed', 'work_item', workItemId, {
        fromStage: item.currentStage, toStage: targetStageCode,
      });

      if (target.terminal) {
        const [remaining] = await connection.execute<Array<RowDataPacket & { count: number }>>(`SELECT COUNT(*) AS count
          FROM law_work_items AS child JOIN law_work_item_types AS type ON type.organization_id = child.organization_id
            AND type.unit_id = child.unit_id AND type.space_id = child.space_id AND type.item_type_id = child.item_type_id
          JOIN law_workflow_states AS state ON state.organization_id = child.organization_id AND state.unit_id = child.unit_id
            AND state.space_id = child.space_id AND state.workflow_id = child.workflow_id AND state.state_id = child.state_id
          WHERE child.organization_id = ? AND child.unit_id = ? AND child.space_id = ? AND child.parent_item_id = ?
            AND type.code = 'task' AND state.is_terminal = FALSE`,
        [session.tenant.organizationId, session.tenant.unitId, spaceId, item.parentId]);
        if (Number(remaining[0]?.count) === 0) {
          const [parent] = await connection.execute<Array<RowDataPacket & { stateId: string; workflowId: string; stage: string }>>(`SELECT wi.state_id AS stateId,
            wi.workflow_id AS workflowId, state.code AS stage FROM law_work_items AS wi JOIN law_workflow_states AS state
            ON state.organization_id = wi.organization_id AND state.unit_id = wi.unit_id AND state.space_id = wi.space_id
              AND state.workflow_id = wi.workflow_id AND state.state_id = wi.state_id
            WHERE wi.organization_id = ? AND wi.unit_id = ? AND wi.space_id = ? AND wi.work_item_id = ? FOR UPDATE`,
          [session.tenant.organizationId, session.tenant.unitId, spaceId, item.parentId]);
          const root = parent[0];
          if (root && root.stage !== 'completed' && root.stage !== 'cancelled') {
            const [complete] = await connection.execute<Array<RowDataPacket & { id: string }>>(`SELECT state_id AS id FROM law_workflow_states
              WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND workflow_id = ? AND code = 'completed' LIMIT 1`,
            [session.tenant.organizationId, session.tenant.unitId, spaceId, root.workflowId]);
            const [allowed] = await connection.execute<RowDataPacket[]>(`SELECT transition_id FROM law_workflow_transitions
              WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND workflow_id = ? AND from_state_id = ? AND to_state_id = ? LIMIT 1`,
            [session.tenant.organizationId, session.tenant.unitId, spaceId, root.workflowId, root.stateId, complete[0]?.id]);
            if (complete[0] && allowed.length) {
              await connection.execute(`UPDATE law_work_items SET state_id = ? WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND work_item_id = ?`,
                [complete[0].id, session.tenant.organizationId, session.tenant.unitId, spaceId, item.parentId]);
              await this.audit(connection, session, 'work.expedition.completed', 'work_item', item.parentId, { reason: 'all_tasks_terminal' });
            }
          }
        }
      }
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally { connection.release(); }
  }

  private async audit(connection: PoolConnection, session: LawSession, action: string, resourceType: string, resourceId: string, eventData: Record<string, unknown>): Promise<void> {
    await connection.execute(`INSERT INTO law_audit_events
      (event_id, organization_id, unit_id, actor_issuer, actor_subject, action_code, resource_type, resource_id, event_data)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, [randomUUID(), session.tenant.organizationId, session.tenant.unitId,
      session.issuer, session.subject, action, resourceType, resourceId, JSON.stringify(eventData)]);
  }
}

export function registerExpeditionRoutes(app: FastifyInstance, pool: Pool): void {
  const service = new ExpeditionService(pool);
  const params = { type: 'object', additionalProperties: false, required: ['spaceId'], properties: { spaceId: { type: 'string', minLength: 1, maxLength: 64 } } } as const;
  app.post<{ Params: { spaceId: string } }>('/workspaces/:spaceId/expedition-catalog/initialize', { schema: { params } }, async (request, reply) => {
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    const authorization = await app.authorizationService.resolve(session);
    if (!authorization || !hasLawPermission(authorization, 'work.catalog.manage')) return reply.header('Cache-Control', 'no-store').code(403).send({ error: 'permission_denied' });
    try { await service.initializeCatalog(session, request.params.spaceId); return reply.header('Cache-Control', 'no-store').code(204).send(); }
    catch (error) {
      if (error instanceof ExpeditionWorkspaceNotFoundError) return reply.header('Cache-Control', 'no-store').code(404).send({ error: 'workspace_not_found' });
      if (error instanceof ExpeditionCatalogConflictError) return reply.header('Cache-Control', 'no-store').code(409).send({ error: 'expedition_catalog_conflict' });
      throw error;
    }
  });
  app.post<{ Params: { spaceId: string }; Body: LawExpeditionRegistration }>('/workspaces/:spaceId/expeditions', {
    schema: { params, body: lawExpeditionRegistrationSchema, response: { 201: lawExpeditionSchema } },
  }, async (request, reply) => {
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    const authorization = await app.authorizationService.resolve(session);
    if (!authorization || !hasLawPermission(authorization, 'work.create')) return reply.header('Cache-Control', 'no-store').code(403).send({ error: 'permission_denied' });
    try {
      const result = await service.create(session, authorization.role, request.params.spaceId, request.body);
      return reply.header('Cache-Control', 'no-store').code(201).send(result);
    } catch (error) {
      if (error instanceof ExpeditionWorkspaceNotFoundError) return reply.header('Cache-Control', 'no-store').code(404).send({ error: 'workspace_not_found' });
      if (error instanceof ExpeditionCatalogConflictError) return reply.header('Cache-Control', 'no-store').code(409).send({ error: 'expedition_catalog_unavailable' });
      if (error instanceof ExpeditionProcessNotFoundError) return reply.header('Cache-Control', 'no-store').code(404).send({ error: 'process_not_found' });
      if (error instanceof ExpeditionAssigneeNotFoundError) return reply.header('Cache-Control', 'no-store').code(422).send({ error: 'invalid_assignee' });
      if (error instanceof TypeError) return reply.header('Cache-Control', 'no-store').code(422).send({ error: 'invalid_expedition' });
      throw error;
    }
  });
  app.get<{ Params: { spaceId: string } }>('/workspaces/:spaceId/expeditions', { schema: { params } }, async (request, reply) => {
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    const authorization = await app.authorizationService.resolve(session);
    if (!authorization || !hasLawPermission(authorization, 'work.read')) return reply.header('Cache-Control', 'no-store').code(403).send({ error: 'permission_denied' });
    return reply.header('Cache-Control', 'no-store').send(await service.list(session, authorization.role, request.params.spaceId));
  });
  app.get<{ Params: { spaceId: string; expeditionId: string } }>('/workspaces/:spaceId/expeditions/:expeditionId', { schema: { params: {
    type: 'object', additionalProperties: false, required: ['spaceId', 'expeditionId'], properties: {
      spaceId: { type: 'string', minLength: 1, maxLength: 64 }, expeditionId: { type: 'string', minLength: 1, maxLength: 64 },
    },
  }, response: { 200: lawExpeditionSchema } } }, async (request, reply) => {
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    const authorization = await app.authorizationService.resolve(session);
    if (!authorization || !hasLawPermission(authorization, 'work.read')) return reply.header('Cache-Control', 'no-store').code(403).send({ error: 'permission_denied' });
    const result = await service.get(session, authorization.role, request.params.spaceId, request.params.expeditionId);
    if (!result) return reply.header('Cache-Control', 'no-store').code(404).send({ error: 'expedition_not_found' });
    return reply.header('Cache-Control', 'no-store').send(result);
  });
  app.patch<{ Params: { spaceId: string; workItemId: string }; Body: { stage: string } }>('/workspaces/:spaceId/work-items/:workItemId/stage', {
    schema: { params: { type: 'object', additionalProperties: false, required: ['spaceId', 'workItemId'], properties: {
      spaceId: { type: 'string', minLength: 1, maxLength: 64 }, workItemId: { type: 'string', minLength: 1, maxLength: 64 },
    } }, body: { type: 'object', additionalProperties: false, required: ['stage'], properties: { stage: { type: 'string', minLength: 1, maxLength: 80 } } } },
  }, async (request, reply) => {
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    const authorization = await app.authorizationService.resolve(session);
    if (!authorization || !hasLawPermission(authorization, 'work.update')) return reply.header('Cache-Control', 'no-store').code(403).send({ error: 'permission_denied' });
    try { await service.transitionTask(session, authorization.role, request.params.spaceId, request.params.workItemId, request.body.stage); return reply.header('Cache-Control', 'no-store').code(204).send(); }
    catch (error) {
      if (error instanceof ExpeditionItemNotFoundError) return reply.header('Cache-Control', 'no-store').code(404).send({ error: 'work_item_not_found' });
      if (error instanceof ExpeditionInvalidStateError) return reply.header('Cache-Control', 'no-store').code(409).send({ error: 'invalid_stage_transition' });
      throw error;
    }
  });
}
