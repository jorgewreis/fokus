import { adjustToBusinessDay, loadCalendarFor } from './unit-calendar.js';
import { randomUUID } from 'node:crypto';
import type { Pool, PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  expeditionWorkspacePreset,
  lawExpeditionRegistrationSchema,
  lawExpeditionTemplateRegistrationSchema,
  lawStandaloneTaskRegistrationSchema,
  lawExpeditionSchema,
  type LawAllocationDraw,
  type LawAllocationCreationMode,
  type LawAllocationOrigin,
  type LawExpedition,
  type LawExpeditionDocument,
  type LawExpeditionFromTemplate,
  type LawExpeditionRegistration,
  type LawExpeditionTemplate,
  type LawExpeditionTemplateRegistration,
  type LawStandaloneTaskRegistration,
  type ExpeditionPriority,
  lawCancellationSchema,
  lawExpeditionUpdateSchema,
  lawExpeditionTaskAdditionSchema,
  type LawExpeditionTaskAddition,
  lawWorkTaskUpdateSchema,
  type LawCancellation,
  type LawExpeditionUpdate,
  type LawWorkTaskUpdate,
  LAW_SIGNATURE_STAGE,
  lawSignatureChoiceSchema,
  type LawSignatureChoice,
  type LawFieldCondition,
  type LawFieldMoment,
} from '@fokus/contracts';
import type { LawSession } from '@fokus/auth';
import { resolveRuleAssignee } from './allocation-rules.js';
import { nextTaskCode, withTaskCode } from './task-code.js';
import { TaskModelService, effectivePriority, resolveModelAssignee, type TaskModelRuleInput, type TaskPriority } from './task-models.js';
import {
  CustomFieldValueError, INITIAL_MODEL_TASK_CODE, isTaskKindCode, resolveCustomFieldValues, type CustomFieldDefinitionForType,
} from './work-item-kinds.js';
import { claimOnExecution, drawLottery } from './allocation.js';
import { formatCnjNumber, ProcessService } from './processes.js';
import { SectorMoveService } from './sector-moves.js';
import { canReadProcessInScope, hasLawPermission, processVisibilitySql, type AuthorizationSnapshot, type LawRole } from './authorization.js';
import { evaluateTemplateConditions, isValidCnjNumber, type LawExpeditionCondition } from '@fokus/contracts';
import { normalizeRegisteredTaskPoints } from './production-score.js';
import {
  requestSignature, SignatureSignerMissingError, SignatureSystemMissingError, SignerNotFoundError, SignerWithoutAccessError,
  withdrawSignature,
  assertStillSigner,
  SignerNoLongerEligibleError,
} from './signatures.js';

type CorrectableRow = RowDataPacket & {
  id: string; parentId: string | null; stateId: string; workflowId: string; stage: string; terminal: number; code: string; createdAt: Date;
  title: string; dueAt: Date | null; origin: string; priority: NonNullable<LawExpeditionUpdate['priority']>; processId: string;
};
type WorkspaceRow = RowDataPacket & { status: 'active' | 'archived' };
type ProcessRow = RowDataPacket & {
  processId: string; cnjDigits: string; confidentialityLevel: number;
  createdByIssuer: string; createdBySubject: string;
};
type TypeRow = RowDataPacket & {
  id: string; code: string; name: string; workflowId: string; requiresAssignee: number; requiresDueDate: number;
  completionPolicy: 'manual' | 'all_children_of_type_terminal'; completionChildTypeId: string | null;
};
type StagedItemRow = RowDataPacket & { id: string; stateId: string; workflowId: string; stage: string; terminal: number; createdAt: Date };
type StageRow = RowDataPacket & { id: string; code: string; name: string; terminal: number };
type ExpeditionItemRow = RowDataPacket & {
  id: string; parentId: string | null; typeCode: string; typeName: string; title: string; stage: string;
  assigneeSubject: string | null; dueAt: Date | string | null; processId: string | null; origin: string;
  priority: ExpeditionPriority; confidentialityLevel: number; createdAt: Date | string;
};

/** Dados que o modelo de tarefa impõe a cada tarefa da expedição: piso de prioridade, pontuação e regras de alocação. */
type ModelTaskTerms = { priority: TaskPriority; points: number; rules: readonly TaskModelRuleInput[];
  modelId: string; version: number; daysPerLevel: number; hasStages: boolean };

type Allocation = { subject: string | null; origin: LawAllocationOrigin | null; draw?: LawAllocationDraw };

const awaitsConfirmation = (allocation: Allocation): boolean => allocation.origin === 'rule' || allocation.origin === 'lottery';

const DAY_MS = 86_400_000;

/** The due date of a standalone task: typed days counted from now, or an instant given by the caller. */
function standaloneDueAt(input: LawStandaloneTaskRegistration): Date | null {
  if ((input.dueAt === undefined) === (input.dueInDays === undefined)) return null;
  const dueAt = input.dueInDays === undefined ? new Date(input.dueAt!) : new Date(Date.now() + input.dueInDays * DAY_MS);
  return Number.isNaN(dueAt.getTime()) ? null : dueAt;
}


/** Expedição aberta em versão anterior do modelo, com as tarefas que tem hoje. */
export interface LawOpenTemplateExpedition {
  id: string; processCnj: string; version: number;
  tasks: readonly { position: number; title: string; dueInDays: number; done: boolean }[];
}

export class ExpeditionWorkspaceNotFoundError extends Error {}
export class ExpeditionCatalogConflictError extends Error {
  /** `repairable`: falta peça do catálogo inicial que initializeCatalog recria; fluxo divergente não se conserta sozinho. */
  constructor(readonly reason = 'unspecified', readonly repairable = false) { super(reason); }
}
export class ExpeditionAssigneeRequiredError extends TypeError {}
export class ExpeditionCustomFieldError extends TypeError {}
export class ExpeditionProcessNotFoundError extends Error {}
export class ExpeditionAssigneeNotFoundError extends Error {}
export class ExpeditionInvalidStateError extends Error {}
export class ExpeditionRuleLimitError extends Error {}
export class ExpeditionTemplateChangedError extends Error {}
export class ExpeditionItemNotFoundError extends Error {}
export class ExpeditionTemplateNotFoundError extends Error {}
export class ExpeditionTemplateConflictError extends Error {}
export class ExpeditionTemplateInUseError extends Error {}
export class ExpeditionClosedError extends Error {}
export class ExpeditionChangeNotAllowedError extends Error {}
export class SignatureRequiredError extends Error {}
export class SignatureNotFoundError extends Error {}
export class SignatureClosedError extends Error {}

type TemplateTask = { title: string; dueInDays: number; entry?: 'always' | 'optional' | 'conditional'; question?: number; position?: number;
  conditions?: readonly LawExpeditionCondition[] };

/** Condições de uma tarefa condicional: as informadas ou, nas versões antigas, a pergunta única com resposta sim. */
const conditionsOf = (task: TemplateTask): readonly LawExpeditionCondition[] =>
  task.conditions ?? (task.question !== undefined ? [{ question: task.question, answer: 'yes' as const }] : []);
type ExpeditionTemplateSource = { templateId: string; version: number; tasks: readonly TemplateTask[] };

const DOCUMENT_TEXT_LIMITS = { type: 80, number: 60, recipient: 200, originSector: 80, fulfillmentSector: 80 } as const;

/** Rejects blank or padded text and impossible dates before anything is written. */
export function validateDocument(document: LawExpeditionDocument): void {
  for (const [key, limit] of Object.entries(DOCUMENT_TEXT_LIMITS)) {
    const value = (document as unknown as Record<string, string | undefined>)[key];
    if (value === undefined) continue;
    if (value.trim() !== value || !value || value.length > limit) throw new TypeError('Invalid expedition document.');
  }
  if (!document.type) throw new TypeError('Invalid expedition document.');
  const date = document.plannedSendDate;
  if (date !== undefined && (!/^\d{4}-\d{2}-\d{2}$/.test(date) || new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) !== date)) {
    throw new TypeError('Invalid expedition document date.');
  }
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
          WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND workflow_id = ? AND from_state_id = ? AND to_state_id = ?
          AND valid_to IS NULL LIMIT 1`,
        [...scope, workflowId, fromId, toId]);
        if (!existing.length) await connection.execute(`INSERT INTO law_workflow_transitions
          (organization_id, unit_id, space_id, workflow_id, transition_id, from_state_id, to_state_id, code, name)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, [...scope, workflowId, randomUUID(), fromId, toId, transition.code, transition.name]);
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

  async create(session: LawSession, role: LawRole, spaceId: string, input: LawExpeditionRegistration,
    source?: ExpeditionTemplateSource, document?: LawExpeditionDocument, modelTerms: readonly (ModelTaskTerms | undefined)[] = [],
    lotteryFallback = false): Promise<LawExpedition> {
    try {
      return await this.createOnce(session, role, spaceId, input, source, document, modelTerms, lotteryFallback);
    } catch (error) {
      // Tipo, estado ou regra do catálogo inicial que sumiu da unidade é recriado (a operação é idempotente) e a criação tenta de novo uma vez.
      if (!(error instanceof ExpeditionCatalogConflictError) || !error.repairable) throw error;
      await this.initializeCatalog(session, spaceId);
      return await this.createOnce(session, role, spaceId, input, source, document, modelTerms, lotteryFallback);
    }
  }

  /**
   * Processo ainda não cadastrado é cadastrado na hora, só com o número, em sigilo 0 (REI-685). Um processo que já existe mas está
   * fora do acesso de quem cria continua recusado pela verificação de leitura que vem em seguida.
   */
  private async findOrRegisterProcess(session: LawSession, role: LawRole, cnj: string): Promise<ProcessRow | undefined> {
    const find = async () => (await this.pool.execute<ProcessRow[]>(`SELECT process_id AS processId, cnj_digits AS cnjDigits,
      confidentiality_level AS confidentialityLevel, created_by_issuer AS createdByIssuer, created_by_subject AS createdBySubject
      FROM law_processes WHERE organization_id = ? AND unit_id = ? AND cnj_digits = ? LIMIT 1`,
    [session.tenant.organizationId, session.tenant.unitId, cnj.replace(/\D/g, '')]))[0][0];
    const found = await find();
    if (found) return found;
    await new ProcessService(this.pool).createOrReuse(session, role, { cnj, confidentialityLevel: 0, legalPriorities: [] });
    return find();
  }

  /** Vencimento no próximo dia útil da unidade (REI-717): prazo em dias corridos que cai em dia sem expediente passa para o seguinte. */
  private async businessDue(db: Pick<Pool, 'execute'> | Pick<PoolConnection, 'execute'>, session: LawSession, dueAt: Date): Promise<Date> {
    const calendar = await loadCalendarFor(db, { organizationId: session.tenant.organizationId, unitId: session.tenant.unitId }, [dueAt]);
    return adjustToBusinessDay(calendar, dueAt);
  }

  private async createOnce(session: LawSession, role: LawRole, spaceId: string, input: LawExpeditionRegistration,
    source?: ExpeditionTemplateSource, document?: LawExpeditionDocument, modelTerms: readonly (ModelTaskTerms | undefined)[] = [],
    lotteryFallback = false): Promise<LawExpedition> {
    if (document) validateDocument(document);
    if (!isValidCnjNumber(input.processCnj) || input.origin.trim() !== input.origin || !input.origin.trim()
      || input.origin.length > 120 || input.determinationTitle.trim() !== input.determinationTitle
      || input.tasks.some((task) => task.title.trim() !== task.title || task.title.length > 500
        || !Number.isFinite(Date.parse(task.dueAt)))) throw new TypeError('Invalid expedition registration.');
    const process = await this.findOrRegisterProcess(session, role, input.processCnj);
    if (!process || !await canReadProcessInScope(this.pool, process, session, role)) throw new ExpeditionProcessNotFoundError();

    const expeditionId = randomUUID();
    const taskDues = await Promise.all(input.tasks.map((task) => this.businessDue(this.pool, session, new Date(task.dueAt))));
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
        WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND status = 'active' AND code IN ('expedition', 'task')`, [...scope]);
      const typesByCode = new Map(types.map((type) => [type.code, type]));
      const expeditionType = typesByCode.get('expedition'); const taskType = typesByCode.get('task');
      if (!expeditionType || !taskType) {
        const missing = ['expedition', 'task'].filter((code) => !typesByCode.has(code)).join(',');
        throw new ExpeditionCatalogConflictError(`item_types_missing:${missing}`, true);
      }
      if (types.some((type) => type.workflowId !== expeditionType.workflowId)) throw new ExpeditionCatalogConflictError('item_types_workflow_divergent');
      const [stages] = await connection.execute<StageRow[]>(`SELECT state_id AS id, code, name, is_terminal AS terminal
        FROM law_workflow_states WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND workflow_id = ?`,
      [...scope, expeditionType.workflowId]);
      const stageByCode = new Map(stages.map((stage) => [stage.code, stage]));
      const pending = stageByCode.get('pending');
      if (!pending) throw new ExpeditionCatalogConflictError('pending_state_missing', true);
      const [rules] = await connection.execute<Array<RowDataPacket & { id: string; parentTypeId: string; childTypeId: string;
        minChildren: number; maxChildren: number | null }>>(`SELECT hierarchy_rule_id AS id,
        parent_item_type_id AS parentTypeId, child_item_type_id AS childTypeId, min_children AS minChildren,
        max_children AS maxChildren FROM law_work_item_hierarchy_rules
        WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND parent_item_type_id = ?`, [...scope, expeditionType.id]);
      const ruleFor = (childTypeId: string) => rules.find((rule) => rule.childTypeId === childTypeId)?.id;
      const taskRule = ruleFor(taskType.id);
      if (!taskRule) throw new ExpeditionCatalogConflictError('hierarchy_rule_missing:task', true);
      // A quantidade de tarefas da expedição nova tem de respeitar os limites editáveis da regra (REI-541).
      const taskLimits = rules.find((rule) => rule.id === taskRule);
      if (taskLimits && (input.tasks.length < Number(taskLimits.minChildren)
        || (taskLimits.maxChildren !== null && input.tasks.length > Number(taskLimits.maxChildren)))) {
        throw new ExpeditionRuleLimitError();
      }

      const allocations: Allocation[] = [];

      const itemBase = [session.tenant.organizationId, session.tenant.unitId, spaceId] as const;
      await connection.execute(`INSERT INTO law_work_items
        (organization_id, unit_id, space_id, work_item_id, item_type_id, workflow_id, state_id, title, process_id,
         source_template_id, source_template_version, origin, priority, confidentiality_level)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [
        ...itemBase, expeditionId, expeditionType.id, expeditionType.workflowId, pending.id, input.determinationTitle,
        process.processId, source?.templateId ?? null, source?.version ?? null, input.origin, input.priority, process.confidentialityLevel,
      ]);
      const taskIds: string[] = [];
      for (const [index, task] of input.tasks.entries()) {
        const id = randomUUID(); taskIds.push(id);
        const taskTitle = `${await nextTaskCode(connection, session.tenant.organizationId, session.tenant.unitId)} - ${task.title}`;
        // Allocated one at a time, so that a rule by role counts the tasks already created here.
        // A regra do modelo de tarefa vale quando ninguém foi nomeado e nenhum modo foi escolhido: a primeira que servir define o único responsável.
        const terms = modelTerms[index];
        const fromModel = terms?.rules.length && !task.assigneeSubject && !task.allocation
          ? await resolveModelAssignee(connection, session, spaceId, terms.rules, { priority: terms.priority, actClass: input.origin }, process)
          : undefined;
        const allocation = await this.allocate(connection, session, spaceId, taskType.id, process, { ...task, lotteryFallback, ...(fromModel ? { modelSubject: fromModel } : {}) });
        allocations[index] = allocation;
        await connection.execute(`INSERT INTO law_work_items
          (organization_id, unit_id, space_id, work_item_id, item_type_id, workflow_id, state_id, parent_item_id, parent_item_type_id,
           hierarchy_rule_id, title, confidentiality_level, assignee_issuer, assignee_subject, assignment_origin, assignment_pending, due_at${terms ? ', priority' : ''})
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?${terms ? ', ?' : ''})`, [
          ...itemBase, id, taskType.id, taskType.workflowId, pending.id, expeditionId, expeditionType.id, taskRule, taskTitle,
          process.confidentialityLevel, allocation.subject && session.issuer, allocation.subject, allocation.origin, awaitsConfirmation(allocation), taskDues[index]!,
          ...(terms ? [terms.priority] : []),
        ]);
        if (terms) await connection.execute(`INSERT INTO law_work_item_production_values
          (organization_id, unit_id, space_id, work_item_id, task_points, complexity_level) VALUES (?, ?, ?, ?, ?, NULL)`,
        [...itemBase, id, terms.points]);
        if (terms) await connection.execute(`INSERT INTO law_task_model_tracking
          (organization_id, unit_id, space_id, task_id, model_id, model_version_number, base_priority, days_per_level, stage_position)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, [...itemBase, id, terms.modelId, terms.version, terms.priority, terms.daysPerLevel,
          terms.hasStages ? 1 : null]);
        const sourceTask = source?.tasks[taskIds.length - 1];
        if (source && sourceTask) await connection.execute(`INSERT INTO law_expedition_task_snapshots
          (organization_id, unit_id, space_id, expedition_id, task_id, template_id, template_version_number,
           template_position, title, due_in_days, due_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [...itemBase, expeditionId, id, source.templateId,
          source.version, sourceTask.position ?? taskIds.length, task.title, sourceTask.dueInDays, taskDues[index]!]);
      }
      if (document) await connection.execute(`INSERT INTO law_expedition_documents
        (organization_id, unit_id, space_id, expedition_id, document_type, document_number, recipient, origin_sector,
         fulfillment_sector, planned_send_date) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [...itemBase, expeditionId,
        document.type, document.number ?? null, document.recipient ?? null, document.originSector ?? null,
        document.fulfillmentSector ?? null, document.plannedSendDate ?? null]);
      await this.audit(connection, session, 'work.expedition.created', 'work_item', expeditionId, {
        ...(document ? { documentType: document.type } : {}),
        processId: process.processId, origin: input.origin, priority: input.priority, taskIds,
        allocations: allocations.map((allocation, index) => ({ taskId: taskIds[index], assigneeSubject: allocation.subject,
          origin: allocation.origin, ...(allocation.draw ? { draw: allocation.draw } : {}) })),
        ...(source ? { templateId: source.templateId, templateVersion: source.version } : {}),
        ...(modelTerms.some(Boolean) ? { taskModelTerms: taskIds.map((taskId, index) => modelTerms[index]
          ? { taskId, priority: modelTerms[index]!.priority, points: modelTerms[index]!.points } : { taskId }) } : {}),
      });
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally { connection.release(); }
    // Expedição nascida de modelo (de expedição ou de tarefa) cujo ato é Despacho, Sentença... leva o processo do Gabinete ao Cartório (REI-683).
    if (source || modelTerms.some(Boolean)) {
      await new SectorMoveService(this.pool).applyActs(session.tenant, process.processId, [input.determinationTitle, input.origin], 'model').catch(() => false);
    }
    const created = await this.get(session, role, spaceId, expeditionId);
    if (!created) throw new Error('Created expedition could not be read back.');
    return created;
  }

  async createTemplate(session: LawSession, spaceId: string, input: LawExpeditionTemplateRegistration): Promise<LawExpeditionTemplate> {
    this.validateTemplateInput(input);
    const templateId = randomUUID();
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      await this.requireActiveSpace(connection, session, spaceId);
      await connection.execute(`INSERT INTO law_expedition_templates
        (organization_id, unit_id, space_id, template_id, name, current_version_number)
        VALUES (?, ?, ?, ?, ?, 1)`, [session.tenant.organizationId, session.tenant.unitId, spaceId, templateId, input.name]);
      await this.insertTemplateVersion(connection, session, spaceId, templateId, 1, input.tasks, input.questions ?? []);
      await this.audit(connection, session, 'work.expedition_template.published', 'expedition_template', templateId,
        { version: 1, taskCount: input.tasks.length });
      await connection.commit();
    } catch (error) { await connection.rollback(); throw error; }
    finally { connection.release(); }
    const result = await this.getTemplate(session, spaceId, templateId);
    if (!result) throw new Error('Created expedition template could not be read back.');
    return result;
  }

  async publishTemplateVersion(session: LawSession, spaceId: string, templateId: string,
    input: LawExpeditionTemplateRegistration['tasks'], questions: readonly string[] = []): Promise<LawExpeditionTemplate> {
    this.validateTemplateInput({ name: 'version', tasks: input, questions });
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const [templates] = await connection.execute<Array<RowDataPacket & { status: 'active' | 'archived'; version: number }>>(`SELECT status,
        current_version_number AS version FROM law_expedition_templates WHERE organization_id = ? AND unit_id = ? AND space_id = ?
          AND template_id = ? LIMIT 1 FOR UPDATE`, [session.tenant.organizationId, session.tenant.unitId, spaceId, templateId]);
      const template = templates[0];
      if (!template || template.status !== 'active') throw new ExpeditionTemplateNotFoundError();
      const version = Number(template.version) + 1;
      await this.insertTemplateVersion(connection, session, spaceId, templateId, version, input, questions);
      await connection.execute(`UPDATE law_expedition_templates SET current_version_number = ?
        WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND template_id = ?`,
      [version, session.tenant.organizationId, session.tenant.unitId, spaceId, templateId]);
      await this.audit(connection, session, 'work.expedition_template.published', 'expedition_template', templateId,
        { version, taskCount: input.length });
      await connection.commit();
    } catch (error) { await connection.rollback(); throw error; }
    finally { connection.release(); }
    const result = await this.getTemplate(session, spaceId, templateId);
    if (!result) throw new Error('Published expedition template could not be read back.');
    return result;
  }

  async listTemplates(session: LawSession, spaceId: string): Promise<LawExpeditionTemplate[]> {
    const [rows] = await this.pool.execute<Array<RowDataPacket & { id: string }>>(`SELECT template_id AS id
      FROM law_expedition_templates WHERE organization_id = ? AND unit_id = ? AND space_id = ?
      ORDER BY status, name, template_id`, [session.tenant.organizationId, session.tenant.unitId, spaceId]);
    const templates: LawExpeditionTemplate[] = [];
    for (const row of rows) { const template = await this.getTemplate(session, spaceId, row.id); if (template) templates.push(template); }
    return templates;
  }

  async getTemplate(session: LawSession, spaceId: string, templateId: string): Promise<LawExpeditionTemplate | null> {
    const [templates] = await this.pool.execute<Array<RowDataPacket & {
      id: string; name: string; status: 'active' | 'archived'; currentVersion: number;
    }>>(`SELECT template_id AS id, name, status, current_version_number AS currentVersion
      FROM law_expedition_templates WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND template_id = ? LIMIT 1`,
    [session.tenant.organizationId, session.tenant.unitId, spaceId, templateId]);
    const row = templates[0];
    if (!row) return null;
    const [versions] = await this.pool.execute<Array<RowDataPacket & { number: number; publishedAt: Date | string }>>(`SELECT version_number AS number, published_at AS publishedAt
      FROM law_expedition_template_versions WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND template_id = ?
      ORDER BY version_number`, [session.tenant.organizationId, session.tenant.unitId, spaceId, templateId]);
    const resultVersions: LawExpeditionTemplate['versions'][number][] = [];
    for (const version of versions) {
      const [tasks] = await this.pool.execute<Array<RowDataPacket & { position: number; title: string; dueInDays: number;
        entry: 'always' | 'optional' | 'conditional'; question: number | null }>>(`SELECT position, title,
        due_in_days AS dueInDays, entry_mode AS entry, question_position AS question FROM law_expedition_template_version_tasks
          WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND template_id = ? AND version_number = ? ORDER BY position`,
      [session.tenant.organizationId, session.tenant.unitId, spaceId, templateId, version.number]);
      const [questions] = await this.pool.execute<Array<RowDataPacket & { text: string }>>(`SELECT question_text AS text
        FROM law_expedition_template_version_questions WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND template_id = ?
          AND version_number = ? ORDER BY position`, [session.tenant.organizationId, session.tenant.unitId, spaceId, templateId, version.number]);
      const [conditionRows] = await this.pool.execute<Array<RowDataPacket & { task: number; question: number; answer: 'yes' | 'no'; join: 'and' | 'or' | null }>>(
        `SELECT task_position AS task, question_position AS question, expected_answer AS answer, join_with AS \`join\`
         FROM law_expedition_template_task_conditions WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND template_id = ?
           AND version_number = ? ORDER BY task_position, position`, [session.tenant.organizationId, session.tenant.unitId, spaceId, templateId, version.number]);
      resultVersions.push({ number: Number(version.number), publishedAt: asIso(version.publishedAt), tasks: tasks.map((task) => {
        const own = conditionRows.filter((row) => Number(row.task) === Number(task.position));
        // Versões publicadas antes das condições múltiplas têm só a pergunta única, que vale com resposta sim.
        const conditions: LawExpeditionCondition[] = own.length
          ? own.map((row, index) => ({ question: Number(row.question), answer: row.answer, ...(index > 0 && row.join ? { join: row.join } : {}) }))
          : task.entry === 'conditional' && task.question !== null ? [{ question: Number(task.question), answer: 'yes' }] : [];
        return { position: Number(task.position), title: task.title, dueInDays: Number(task.dueInDays), entry: task.entry,
          ...(task.question !== null ? { question: Number(task.question) } : {}), ...(conditions.length ? { conditions } : {}) };
      }), questions: questions.map((question) => question.text) });
    }
    return { id: row.id, name: row.name, status: row.status, currentVersion: Number(row.currentVersion), versions: resultVersions };
  }

  async archiveOrDeleteTemplate(session: LawSession, spaceId: string, templateId: string, permanent: boolean): Promise<void> {
    const connection = await this.pool.getConnection();
    let preservedInUse = false;
    try {
      await connection.beginTransaction();
      const [templates] = await connection.execute<RowDataPacket[]>(`SELECT template_id FROM law_expedition_templates
        WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND template_id = ? LIMIT 1 FOR UPDATE`,
      [session.tenant.organizationId, session.tenant.unitId, spaceId, templateId]);
      if (!templates.length) throw new ExpeditionTemplateNotFoundError();
      // Uso conta também os instantâneos de tarefas: uma expedição migrada guarda referências ao modelo anterior.
      const [usage] = await connection.execute<Array<RowDataPacket & { count: number }>>(`SELECT
        (SELECT COUNT(*) FROM law_work_items WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND source_template_id = ?)
        + (SELECT COUNT(*) FROM law_expedition_task_snapshots WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND template_id = ?)
        AS count`,
      [session.tenant.organizationId, session.tenant.unitId, spaceId, templateId,
        session.tenant.organizationId, session.tenant.unitId, spaceId, templateId]);
      if (!permanent || Number(usage[0]?.count) > 0) {
        await connection.execute(`UPDATE law_expedition_templates SET status = 'archived'
          WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND template_id = ?`,
        [session.tenant.organizationId, session.tenant.unitId, spaceId, templateId]);
        await this.audit(connection, session, 'work.expedition_template.archived', 'expedition_template', templateId,
          { reason: permanent ? 'preserved_for_existing_expeditions' : 'explicit_archive' });
        preservedInUse = permanent;
      } else {
        await this.audit(connection, session, 'work.expedition_template.deleted', 'expedition_template', templateId, { permanent: true });
        await connection.execute(`DELETE FROM law_expedition_template_version_questions WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND template_id = ?`,
          [session.tenant.organizationId, session.tenant.unitId, spaceId, templateId]);
        await connection.execute(`DELETE FROM law_expedition_template_task_conditions WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND template_id = ?`,
          [session.tenant.organizationId, session.tenant.unitId, spaceId, templateId]);
        await connection.execute(`DELETE FROM law_expedition_template_version_tasks WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND template_id = ?`,
          [session.tenant.organizationId, session.tenant.unitId, spaceId, templateId]);
        await connection.execute(`DELETE FROM law_expedition_template_versions WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND template_id = ?`,
          [session.tenant.organizationId, session.tenant.unitId, spaceId, templateId]);
        await connection.execute(`DELETE FROM law_expedition_templates WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND template_id = ?`,
          [session.tenant.organizationId, session.tenant.unitId, spaceId, templateId]);
      }
      await connection.commit();
    } catch (error) { await connection.rollback(); throw error; }
    finally { connection.release(); }
    if (preservedInUse) throw new ExpeditionTemplateInUseError();
  }

  async createFromTemplate(session: LawSession, role: LawRole, spaceId: string, input: LawExpeditionFromTemplate): Promise<LawExpedition> {
    const template = await this.getTemplate(session, spaceId, input.templateId);
    if (!template || template.status !== 'active') throw new ExpeditionTemplateNotFoundError();
    const version = template.versions.find((item) => item.number === template.currentVersion);
    if (input.templateVersion !== undefined && input.templateVersion !== template.currentVersion) throw new ExpeditionTemplateChangedError();
    if (!version || [input.assigneeSubjects, input.allocationModes, input.dueInDays]
      .some((entries) => entries && entries.length !== version.tasks.length)) throw new TypeError('Invalid template assignments.');
    // Task snapshots take the same range as template tasks.
    if (input.dueInDays?.some((days) => !Number.isInteger(days) || days < 1 || days > 3650)) throw new TypeError('Invalid adjusted days.');
    // Always enters; optional enters when the creator included it; conditional enters when its question was answered yes.
    const questions = version.questions ?? [];
    const included = new Set(input.includedPositions ?? []);
    if ([...included].some((position) => version.tasks[position - 1]?.entry !== 'optional')) throw new TypeError('Only optional tasks can be included.');
    if (input.answers && input.answers.length !== questions.length) throw new TypeError('Answer every template question.');
    const needsAnswers = version.tasks.some((task) => task.entry === 'conditional');
    if (needsAnswers && !input.answers) throw new TypeError('Answer every template question.');
    // The adjusted days belong to this expedition; the template version keeps its own.
    const planned = version.tasks.map((task, index) => ({ ...task, dueInDays: input.dueInDays?.[index] ?? task.dueInDays, index }))
      .filter((task) => (task.entry ?? 'always') === 'always' || (task.entry === 'optional' && included.has(task.position))
        || (task.entry === 'conditional' && evaluateTemplateConditions(conditionsOf(task), input.answers ?? []) === true));
    // The days count from the creation of the expedition, in calendar days.
    const created = new Date();
    const tasks = planned.map((task) => ({
      title: task.title, assigneeSubject: input.assigneeSubjects?.[task.index] ?? undefined,
      allocation: input.allocationModes?.[task.index] ?? undefined,
      dueAt: new Date(created.getTime() + task.dueInDays * DAY_MS).toISOString(),
    }));
    // Cada tarefa leva do modelo de tarefa de mesmo nome o piso de prioridade, a pontuação e as regras de alocação.
    const models = await new TaskModelService(this.pool).list(session, spaceId);
    const modelTerms = planned.map((task): ModelTaskTerms | undefined => {
      const model = models.find((candidate) => candidate.status === 'active' && candidate.name.trim().toLowerCase() === task.title.trim().toLowerCase());
      const current = model?.versions.find((candidate) => candidate.number === model.currentVersion);
      return model && current ? { priority: effectivePriority(input.priority, current.minimumPriority), points: current.points, rules: current.rules,
        modelId: model.id, version: current.number, daysPerLevel: current.overdueDaysPerLevel, hasStages: current.stages.length > 0 } : undefined;
    });
    return this.create(session, role, spaceId, {
      processCnj: input.processCnj, origin: input.origin, priority: input.priority,
      // A determinação deixou de ser digitada: sem texto, o modelo de expedição dá o nome.
      determinationTitle: input.determinationTitle ?? template.name, tasks,
    }, { templateId: template.id, version: version.number, tasks: planned }, input.document, modelTerms, true);
  }

  async createStandaloneTask(session: LawSession, role: LawRole, spaceId: string, input: LawStandaloneTaskRegistration): Promise<{
    id: string; expeditionId: null; processId: string; title: string; stage: string; assigneeSubject: string | null;
    dueAt: string; taskPoints: number;
  }> {
    // O modelo de tarefa dá a pontuação, o piso de prioridade, a regra de alocação e o prazo máximo; quem cria não os ajusta.
    let terms: ModelTaskTerms | undefined;
    let maximumDays = 0;
    let modelName = '';
    if (input.taskModelId) {
      const model = (await new TaskModelService(this.pool).list(session, spaceId)).find((candidate) => candidate.id === input.taskModelId && candidate.status === 'active');
      const current = model?.versions.find((candidate) => candidate.number === model.currentVersion);
      if (!model || !current) throw new TypeError('Unknown task model.');
      maximumDays = current.maximumDays;
      modelName = model.name;
      terms = { priority: effectivePriority('medium', current.minimumPriority), points: current.points, rules: current.rules, modelId: model.id,
        version: current.number, daysPerLevel: current.overdueDaysPerLevel, hasStages: current.stages.length > 0 };
    }
    const requestedDue = standaloneDueAt(terms && input.dueAt === undefined && input.dueInDays === undefined ? { ...input, dueInDays: maximumDays } : input);
    if (terms && requestedDue && requestedDue.getTime() > Date.now() + maximumDays * DAY_MS + 60_000) throw new TypeError('Due date beyond the model maximum.');
    if (!isValidCnjNumber(input.processCnj) || (!terms && (!input.title || input.title.trim() !== input.title)) || !requestedDue) {
      throw new TypeError('Invalid standalone task.');
    }
    // O limite do modelo vale para o prazo pedido; o dia sem expediente só empurra o vencimento para o dia útil seguinte.
    const dueAt = await this.businessDue(this.pool, session, requestedDue);
    const initialStage = input.stage ?? 'pending';
    // Waiting for a signature is reached by asking for it, so that the request exists.
    if (initialStage === LAW_SIGNATURE_STAGE) throw new TypeError('Unknown initial stage.');
    const process = await this.findOrRegisterProcess(session, role, input.processCnj);
    if (!process || !await canReadProcessInScope(this.pool, process, session, role)) throw new ExpeditionProcessNotFoundError();
    const id = randomUUID();
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      await this.requireActiveSpace(connection, session, spaceId);
      // Tarefa pode ser de qualquer tipo ativo que não seja expedição ou determinação (REI-566). Sem tipo escolhido, vale o tipo task.
      const [types] = await connection.execute<TypeRow[]>(`SELECT item_type_id AS id, code, name, workflow_id AS workflowId,
        requires_assignee AS requiresAssignee, requires_due_date AS requiresDueDate, completion_policy AS completionPolicy,
        completion_child_type_id AS completionChildTypeId FROM law_work_item_types
        WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND status = 'active' AND code NOT IN ('expedition', 'determination')`,
      [session.tenant.organizationId, session.tenant.unitId, spaceId]);
      const type = input.taskTypeId
        ? types.find((candidate) => candidate.id === input.taskTypeId)
        : types.find((candidate) => candidate.code === 'task');
      if (!type) {
        if (input.taskTypeId) throw new TypeError('Unknown task type.');
        throw new ExpeditionCatalogConflictError();
      }
      const [stage] = await connection.execute<Array<RowDataPacket & { id: string; code: string }>>(`SELECT state_id AS id, code
        FROM law_workflow_states WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND workflow_id = ? AND code = ?
          AND is_terminal = FALSE LIMIT 1`,
      [session.tenant.organizationId, session.tenant.unitId, spaceId, type.workflowId, initialStage]);
      if (!stage[0]) throw new TypeError('Unknown initial stage.');
      const mode = input.allocation ?? 'rule';
      const fromModel = terms?.rules.length && !input.assigneeSubject && !input.allocation
        ? await resolveModelAssignee(connection, session, spaceId, terms.rules, { priority: terms.priority, actClass: '' }, process)
        : undefined;
      // Alocação automática: regra do modelo; sem regra, a chefia cai na regra da unidade e depois no sorteio, e o servidor fica com a tarefa.
      let automatic: { assigneeSubject?: string; allocation?: 'lottery' } = {};
      if (terms && !input.assigneeSubject && !input.allocation && !fromModel) {
        if (role === 'server') automatic = { assigneeSubject: session.subject };
        else if (!await resolveRuleAssignee(connection, session, spaceId, type.id, process)) automatic = { allocation: 'lottery' };
      }
      const allocation = await this.allocate(connection, session, spaceId, type.id, process, { ...input, ...automatic, ...(fromModel ? { modelSubject: fromModel } : {}) });
      // Toda tarefa leva o código da unidade no começo do nome (prefixo, data e hora, sequência); com modelo, o nome é o do modelo e não é digitado.
      // Tarefa avulsa sem modelo (caminho só da API) mantém o nome digitado.
      const title = terms ? `${await nextTaskCode(connection, session.tenant.organizationId, session.tenant.unitId)} - ${modelName}` : (input.title ?? '');
      // Tipo que exige responsável não aceita tarefa sem um: a regra e o sorteio precisam ter resolvido alguém. A autoatribuição
      // continua valendo para o tipo task do modelo inicial, que a usa desde a origem (REI-566).
      const selfClaimOfInitialModel = mode === 'self_claim' && type.code === INITIAL_MODEL_TASK_CODE;
      if (type.requiresAssignee && !allocation.subject && !selfClaimOfInitialModel) throw new ExpeditionAssigneeRequiredError();
      const customValues = await this.resolveCustomValues(connection, session, spaceId, type.id, input.customFieldValues);
      const allowSelfClaimWhenAllocated = Boolean(input.allowSelfClaimWhenAllocated);
      let taskPoints: number;
      try {
        taskPoints = terms ? terms.points : normalizeRegisteredTaskPoints(input.taskPoints);
      } catch {
        throw new TypeError('Invalid taskPoints');
      }
      await connection.execute(`INSERT INTO law_work_items
        (organization_id, unit_id, space_id, work_item_id, item_type_id, workflow_id, state_id, title, process_id,
         origin, priority, confidentiality_level, assignee_issuer, assignee_subject, assignment_origin, assignment_pending,
         allow_self_claim_when_allocated, due_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?, ?, ?, ?, ?, ?)`, [
        session.tenant.organizationId, session.tenant.unitId, spaceId, id, type.id, type.workflowId, stage[0].id,
        title, process.processId, terms?.priority ?? 'medium', process.confidentialityLevel, allocation.subject && session.issuer, allocation.subject,
        allocation.origin, awaitsConfirmation(allocation), allowSelfClaimWhenAllocated, dueAt,
      ]);
      if (terms) await connection.execute(`INSERT INTO law_task_model_tracking
        (organization_id, unit_id, space_id, task_id, model_id, model_version_number, base_priority, days_per_level, stage_position)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, [session.tenant.organizationId, session.tenant.unitId, spaceId, id, terms.modelId,
        terms.version, terms.priority, terms.daysPerLevel, terms.hasStages ? 1 : null]);
      await connection.execute(`INSERT INTO law_work_item_production_values
        (organization_id, unit_id, space_id, work_item_id, task_points, complexity_level)
        VALUES (?, ?, ?, ?, ?, NULL)`, [
        session.tenant.organizationId, session.tenant.unitId, spaceId, id, taskPoints,
      ]);
      for (const value of customValues) {
        await connection.execute(`INSERT INTO law_work_item_custom_values
          (organization_id, unit_id, space_id, work_item_id, item_type_id, field_id, value_json) VALUES (?, ?, ?, ?, ?, ?, ?)`, [
          session.tenant.organizationId, session.tenant.unitId, spaceId, id, type.id, value.fieldId, JSON.stringify(value.value),
        ]);
      }
      await this.audit(connection, session, 'work.task.created_standalone', 'work_item', id,
        { processId: process.processId, expeditionId: null, dueAt: dueAt.toISOString(), initialStage, itemTypeCode: type.code,
          customFieldIds: customValues.map((value) => value.fieldId),
          ...(input.dueInDays === undefined ? {} : { dueInDays: input.dueInDays }),
          allowSelfClaimWhenAllocated, taskPoints, ...(terms ? { taskModelId: terms.modelId, taskModelVersion: terms.version } : {}),
          assigneeSubject: allocation.subject, allocationOrigin: allocation.origin, ...(allocation.draw ? { draw: allocation.draw } : {}) });
      await connection.commit();
      return { id, expeditionId: null, processId: process.processId, title, stage: initialStage,
        assigneeSubject: allocation.subject, dueAt: dueAt.toISOString(), taskPoints };
    } catch (error) { await connection.rollback(); throw error; }
    finally { connection.release(); }
  }

  /** Confere os valores de campos personalizados contra as definições ativas vinculadas ao tipo do item, no momento dado. */
  private async resolveCustomValues(connection: PoolConnection, session: LawSession, spaceId: string, itemTypeId: string,
    provided: LawStandaloneTaskRegistration['customFieldValues'], moment: LawFieldMoment = 'create',
    context: Readonly<Record<string, unknown>> = {}): Promise<ReturnType<typeof resolveCustomFieldValues>> {
    const [rows] = await connection.execute<Array<RowDataPacket & {
      fieldId: string; fieldType: string; isRequired: number;
      definitionJson: string | { options?: Array<{ code: string }>; moment?: LawFieldMoment; visibleWhen?: LawFieldCondition | null } | null;
    }>>(`SELECT d.field_id AS fieldId, d.field_type AS fieldType, d.is_required AS isRequired, d.definition_json AS definitionJson
      FROM law_custom_field_item_types AS l JOIN law_custom_field_definitions AS d ON d.organization_id = l.organization_id
        AND d.unit_id = l.unit_id AND d.space_id = l.space_id AND d.field_id = l.field_id
      WHERE l.organization_id = ? AND l.unit_id = ? AND l.space_id = ? AND l.item_type_id = ? AND d.status = 'active'`,
    [session.tenant.organizationId, session.tenant.unitId, spaceId, itemTypeId]);
    const definitions: CustomFieldDefinitionForType[] = rows.map((row) => {
      const json = typeof row.definitionJson === 'string'
        ? JSON.parse(row.definitionJson) as { options?: Array<{ code: string }>; moment?: LawFieldMoment; visibleWhen?: LawFieldCondition | null }
        : (row.definitionJson ?? {});
      return { fieldId: row.fieldId, fieldType: row.fieldType, isRequired: Boolean(row.isRequired), options: json.options ?? [],
        moment: json.moment ?? 'create', visibleWhen: json.visibleWhen ?? null };
    });
    try {
      return resolveCustomFieldValues(definitions, provided, moment, context);
    } catch (error) {
      if (error instanceof CustomFieldValueError) throw new ExpeditionCustomFieldError();
      throw error;
    }
  }

  /** Ao concluir, grava os campos pedidos na conclusão; os valores da criação entram como contexto das condições e/ou. */
  private async saveCompletionValues(connection: PoolConnection, session: LawSession, spaceId: string, itemTypeId: string,
    workItemId: string, provided: LawStandaloneTaskRegistration['customFieldValues']): Promise<void> {
    const [stored] = await connection.execute<Array<RowDataPacket & { fieldId: string; value: unknown }>>(`SELECT field_id AS fieldId, value_json AS value
      FROM law_work_item_custom_values WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND work_item_id = ?`,
    [session.tenant.organizationId, session.tenant.unitId, spaceId, workItemId]);
    const context = Object.fromEntries(stored.map((row) => [row.fieldId, row.value]));
    const values = await this.resolveCustomValues(connection, session, spaceId, itemTypeId, provided, 'complete', context);
    for (const value of values) {
      await connection.execute(`INSERT INTO law_work_item_custom_values
        (organization_id, unit_id, space_id, work_item_id, item_type_id, field_id, value_json) VALUES (?, ?, ?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE value_json = VALUES(value_json)`, [
        session.tenant.organizationId, session.tenant.unitId, spaceId, workItemId, itemTypeId, value.fieldId, JSON.stringify(value.value),
      ]);
    }
  }

  async migrateExpedition(session: LawSession, role: LawRole, spaceId: string, expeditionId: string, templateId: string): Promise<void> {
    const template = await this.getTemplate(session, spaceId, templateId);
    if (!template || template.status !== 'active') throw new ExpeditionTemplateNotFoundError();
    const version = template.versions.find((item) => item.number === template.currentVersion);
    if (!version) throw new ExpeditionTemplateNotFoundError();
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const [roots] = await connection.execute<Array<RowDataPacket & {
        id: string; processId: string; createdAt: Date | string; sourceTemplateId: string | null; sourceVersion: number | null; terminal: number;
      }>>(`SELECT wi.work_item_id AS id, wi.process_id AS processId, wi.created_at AS createdAt,
        wi.source_template_id AS sourceTemplateId, wi.source_template_version AS sourceVersion,
        (SELECT state.is_terminal FROM law_workflow_states AS state WHERE state.organization_id = wi.organization_id
          AND state.unit_id = wi.unit_id AND state.space_id = wi.space_id AND state.workflow_id = wi.workflow_id
          AND state.state_id = wi.state_id) AS terminal FROM law_work_items AS wi
        JOIN law_work_item_types AS type ON type.organization_id = wi.organization_id AND type.unit_id = wi.unit_id
          AND type.space_id = wi.space_id AND type.item_type_id = wi.item_type_id AND type.code = 'expedition'
        WHERE wi.organization_id = ? AND wi.unit_id = ? AND wi.space_id = ? AND wi.work_item_id = ? AND wi.process_id IS NOT NULL FOR UPDATE`,
      [session.tenant.organizationId, session.tenant.unitId, spaceId, expeditionId]);
      const root = roots[0];
      const [processRows] = await connection.execute<ProcessRow[]>(`SELECT process_id AS processId, cnj_digits AS cnjDigits,
        confidentiality_level AS confidentialityLevel, created_by_issuer AS createdByIssuer, created_by_subject AS createdBySubject
        FROM law_processes WHERE organization_id = ? AND unit_id = ? AND process_id = ? LIMIT 1`,
      [session.tenant.organizationId, session.tenant.unitId, root?.processId ?? '']);
      const migrationProcess = processRows[0];
      if (!root || !migrationProcess) throw new ExpeditionItemNotFoundError();
      if (!root) throw new ExpeditionItemNotFoundError();
      const [processes] = await connection.execute<ProcessRow[]>(`SELECT process_id AS processId, cnj_digits AS cnjDigits,
        confidentiality_level AS confidentialityLevel, created_by_issuer AS createdByIssuer, created_by_subject AS createdBySubject
        FROM law_processes WHERE organization_id = ? AND unit_id = ? AND process_id = ? LIMIT 1`,
      [session.tenant.organizationId, session.tenant.unitId, root.processId]);
      if (!processes[0] || !await canReadProcessInScope(connection, processes[0], session, role)) throw new ExpeditionItemNotFoundError();
      if (root.sourceTemplateId === templateId && Number(root.sourceVersion) === version.number) {
        await connection.commit();
        return;
      }
      // A finished expedition takes no new task; repeating the version it already has stays harmless.
      if (root.terminal) throw new ExpeditionClosedError();
      const [children] = await connection.execute<Array<RowDataPacket & {
        id: string; stateId: string; workflowId: string; stateCode: string; terminal: number; assigneeIssuer: string | null; assigneeSubject: string | null;
      }>>(`SELECT wi.work_item_id AS id, wi.state_id AS stateId, wi.workflow_id AS workflowId, s.code AS stateCode, s.is_terminal AS terminal,
        wi.assignee_issuer AS assigneeIssuer, wi.assignee_subject AS assigneeSubject FROM law_work_items AS wi
        JOIN law_work_item_types AS t ON t.organization_id = wi.organization_id AND t.unit_id = wi.unit_id AND t.space_id = wi.space_id AND t.item_type_id = wi.item_type_id
        JOIN law_workflow_states AS s ON s.organization_id = wi.organization_id AND s.unit_id = wi.unit_id AND s.space_id = wi.space_id
          AND s.workflow_id = wi.workflow_id AND s.state_id = wi.state_id
        WHERE wi.organization_id = ? AND wi.unit_id = ? AND wi.space_id = ? AND wi.parent_item_id = ? AND t.code NOT IN ('expedition', 'determination')
        ORDER BY wi.created_at, wi.work_item_id FOR UPDATE`,
      [session.tenant.organizationId, session.tenant.unitId, spaceId, expeditionId]);
      // In an expedition that came from a template, only the tasks the template created answer for its
      // positions: a task added by hand is never rewritten.
      const positions = new Map<number, (typeof children)[number]>();
      if (root.sourceTemplateId) {
        const [snapshots] = await connection.execute<Array<RowDataPacket & { taskId: string; position: number }>>(`SELECT
          task_id AS taskId, template_position AS position FROM law_expedition_task_snapshots
          WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND expedition_id = ? ORDER BY created_at, template_version_number`,
        [session.tenant.organizationId, session.tenant.unitId, spaceId, expeditionId]);
        for (const snapshot of snapshots) {
          const child = children.find((item) => item.id === snapshot.taskId);
          if (child) positions.set(Number(snapshot.position), child);
        }
      } else {
        children.forEach((child, index) => positions.set(index + 1, child));
      }
      // A base de prazos é a data de início escolhida na criação: cada instantâneo guarda due_at = início + dias.
      const [anchor] = await connection.execute<Array<RowDataPacket & { dueAt: Date | string; dueInDays: number }>>(`SELECT due_at AS dueAt,
        due_in_days AS dueInDays FROM law_expedition_task_snapshots WHERE organization_id = ? AND unit_id = ? AND space_id = ?
          AND expedition_id = ? ORDER BY created_at, template_version_number LIMIT 1`,
      [session.tenant.organizationId, session.tenant.unitId, spaceId, expeditionId]);
      const schedulingBase = anchor[0]
        ? new Date(new Date(anchor[0].dueAt).getTime() - Number(anchor[0].dueInDays) * 86_400_000)
        : new Date(root.createdAt);
      const migrationCalendar = await loadCalendarFor(connection, { organizationId: session.tenant.organizationId, unitId: session.tenant.unitId },
        version.tasks.map((definition) => new Date(schedulingBase.getTime() + definition.dueInDays * 86_400_000)));
      const businessDay = (due: Date): Date => adjustToBusinessDay(migrationCalendar, due);
      for (let index = 0; index < version.tasks.length; index++) {
        const definition = version.tasks[index]!;
        const existing = positions.get(index + 1);
        if (existing?.terminal) {
          const [oldSnapshot] = await connection.execute<Array<RowDataPacket & { title: string; dueInDays: number; dueAt: Date | string }>>(`SELECT title,
            due_in_days AS dueInDays, due_at AS dueAt FROM law_expedition_task_snapshots WHERE organization_id = ? AND unit_id = ? AND space_id = ?
              AND expedition_id = ? AND task_id = ? ORDER BY template_version_number DESC LIMIT 1`,
          [session.tenant.organizationId, session.tenant.unitId, spaceId, expeditionId, existing.id]);
          const preserved = oldSnapshot[0];
          await this.insertTaskSnapshot(connection, session, spaceId, expeditionId, existing.id, templateId, version.number,
            index + 1, preserved?.title ?? definition.title, preserved?.dueInDays ?? definition.dueInDays,
            new Date(preserved?.dueAt ?? businessDay(new Date(schedulingBase.getTime() + definition.dueInDays * 86_400_000))));
          continue;
        }
        const dueAt = businessDay(new Date(schedulingBase.getTime() + definition.dueInDays * 86_400_000));
        if (existing) {
          const [current] = await connection.execute<Array<RowDataPacket & { title: string }>>(`SELECT title FROM law_work_items
            WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND work_item_id = ? LIMIT 1`, [session.tenant.organizationId, session.tenant.unitId, spaceId, existing.id]);
          await connection.execute(`UPDATE law_work_items SET title = ?, due_at = ? WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND work_item_id = ?`,
            [withTaskCode(current[0]?.title ?? '', definition.title), dueAt, session.tenant.organizationId, session.tenant.unitId, spaceId, existing.id]);
          await this.insertTaskSnapshot(connection, session, spaceId, expeditionId, existing.id, templateId, version.number,
            index + 1, definition.title, definition.dueInDays, dueAt);
        } else if ((definition.entry ?? 'always') !== 'always') {
          continue; // Optional and conditional tasks that were not chosen at creation are not added by a migration.
        } else {
          const [types] = await connection.execute<Array<RowDataPacket & { id: string; workflowId: string }>>(`SELECT item_type_id AS id, workflow_id AS workflowId
            FROM law_work_item_types WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND code = 'task' AND status = 'active' LIMIT 1`,
          [session.tenant.organizationId, session.tenant.unitId, spaceId]);
          const type = types[0];
          const [stage] = type ? await connection.execute<Array<RowDataPacket & { id: string }>>(`SELECT state_id AS id FROM law_workflow_states
            WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND workflow_id = ? AND code = 'pending' LIMIT 1`,
          [session.tenant.organizationId, session.tenant.unitId, spaceId, type.workflowId]) : [[]];
          const [rule] = type ? await connection.execute<Array<RowDataPacket & { id: string }>>(`SELECT hierarchy_rule_id AS id FROM law_work_item_hierarchy_rules
            WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND parent_item_type_id = (SELECT item_type_id FROM law_work_items WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND work_item_id = ?)
              AND child_item_type_id = ? LIMIT 1`, [session.tenant.organizationId, session.tenant.unitId, spaceId,
            session.tenant.organizationId, session.tenant.unitId, spaceId, expeditionId, type.id]) : [[]];
          const pendingId = stage[0]?.id; const ruleId = rule[0]?.id;
          if (!type || !pendingId || !ruleId) throw new ExpeditionCatalogConflictError();
          await this.assertRuleCapacity(connection, session, spaceId, ruleId, expeditionId, 1);
          // A tarefa nova segue a regra de atribuição do tipo, como na criação, e entra na fila de confirmação quando couber.
          // Sem regra que resolva um responsável, a tarefa fica livre para ser assumida, como no modelo de autoatribuição.
          const allocation: Allocation = await this.allocate(connection, session, spaceId, type.id, migrationProcess, {})
            .catch((error: unknown) => {
              if (error instanceof ExpeditionAssigneeNotFoundError) return { subject: null, origin: null } satisfies Allocation;
              throw error;
            });
          const taskId = randomUUID();
          await connection.execute(`INSERT INTO law_work_items (organization_id, unit_id, space_id, work_item_id, item_type_id, workflow_id, state_id,
            parent_item_id, parent_item_type_id, hierarchy_rule_id, title, process_id, origin, priority, confidentiality_level,
            assignee_issuer, assignee_subject, assignment_origin, assignment_pending, due_at)
            SELECT ?, ?, ?, ?, ?, ?, ?, ?, parent.item_type_id, ?, ?, parent.process_id, parent.origin, parent.priority, parent.confidentiality_level,
              ?, ?, ?, ?, ? FROM law_work_items AS parent WHERE parent.organization_id = ? AND parent.unit_id = ? AND parent.space_id = ? AND parent.work_item_id = ?`,
          [session.tenant.organizationId, session.tenant.unitId, spaceId, taskId, type.id, type.workflowId, pendingId, expeditionId,
            ruleId, `${await nextTaskCode(connection, session.tenant.organizationId, session.tenant.unitId)} - ${definition.title}`,
            allocation.subject && session.issuer, allocation.subject, allocation.origin,
            awaitsConfirmation(allocation), dueAt, session.tenant.organizationId,
            session.tenant.unitId, spaceId, expeditionId]);
          await this.insertTaskSnapshot(connection, session, spaceId, expeditionId, taskId, templateId, version.number,
            index + 1, definition.title, definition.dueInDays, dueAt);
          // A trilha de atribuição precisa do responsável e da origem da tarefa criada pela migração.
          await this.audit(connection, session, 'work.expedition.task_added', 'work_item', expeditionId, {
            taskId, dueAt: dueAt.toISOString(), assigneeSubject: allocation.subject, origin: allocation.origin,
            ...(allocation.draw ? { draw: allocation.draw } : {}), source: 'template_migration',
          });
        }
      }
      const [rootType] = await connection.execute<Array<RowDataPacket & { id: string }>>(`SELECT item_type_id AS id FROM law_work_item_types
        WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND code = 'expedition' LIMIT 1`,
      [session.tenant.organizationId, session.tenant.unitId, spaceId]);
      if (!rootType[0]) throw new ExpeditionCatalogConflictError();
      await connection.execute(`UPDATE law_work_items SET source_template_id = ?, source_template_version = ?
        WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND work_item_id = ?`,
      [templateId, version.number, session.tenant.organizationId, session.tenant.unitId, spaceId, expeditionId]);
      await this.audit(connection, session, 'work.expedition.migrated_template', 'work_item', expeditionId,
        { templateId, version: version.number, completedTasksPreserved: children.filter((task) => task.terminal).length });
      await connection.commit();
    } catch (error) { await connection.rollback(); throw error; }
    finally { connection.release(); }
  }

  /** Expedições abertas que ainda usam uma versão anterior do modelo, com as tarefas que cada uma tem hoje (REI-677). */
  async openExpeditionsOnOlderVersion(session: LawSession, role: LawRole, spaceId: string, templateId: string): Promise<LawOpenTemplateExpedition[] | null> {
    const template = await this.getTemplate(session, spaceId, templateId);
    if (!template) return null;
    const visibility = processVisibilitySql('p', session, role);
    const [roots] = await this.pool.execute<Array<RowDataPacket & { id: string; cnjDigits: string; version: number }>>(`SELECT root.work_item_id AS id,
      p.cnj_digits AS cnjDigits, root.source_template_version AS version FROM law_work_items AS root
      JOIN law_processes AS p ON p.organization_id = root.organization_id AND p.unit_id = root.unit_id AND p.process_id = root.process_id
      JOIN law_work_item_types AS t ON t.organization_id = root.organization_id AND t.unit_id = root.unit_id
        AND t.space_id = root.space_id AND t.item_type_id = root.item_type_id AND t.code = 'expedition'
      JOIN law_workflow_states AS s ON s.organization_id = root.organization_id AND s.unit_id = root.unit_id AND s.space_id = root.space_id
        AND s.workflow_id = root.workflow_id AND s.state_id = root.state_id AND s.is_terminal = FALSE
      WHERE root.organization_id = ? AND root.unit_id = ? AND root.space_id = ? AND root.source_template_id = ?
        AND root.source_template_version < ? AND ${visibility.sql}
      ORDER BY root.created_at, root.work_item_id`,
    [session.tenant.organizationId, session.tenant.unitId, spaceId, templateId, template.currentVersion, ...visibility.values]);
    const result: LawOpenTemplateExpedition[] = [];
    for (const root of roots) {
      const [tasks] = await this.pool.execute<Array<RowDataPacket & { position: number; title: string; dueInDays: number; done: number }>>(`SELECT
        snap.template_position AS position, snap.title AS title, snap.due_in_days AS dueInDays, s.is_terminal AS done
        FROM law_expedition_task_snapshots AS snap
        JOIN law_work_items AS wi ON wi.organization_id = snap.organization_id AND wi.unit_id = snap.unit_id AND wi.space_id = snap.space_id
          AND wi.work_item_id = snap.task_id
        JOIN law_workflow_states AS s ON s.organization_id = wi.organization_id AND s.unit_id = wi.unit_id AND s.space_id = wi.space_id
          AND s.workflow_id = wi.workflow_id AND s.state_id = wi.state_id
        WHERE snap.organization_id = ? AND snap.unit_id = ? AND snap.space_id = ? AND snap.expedition_id = ?
          AND snap.template_version_number = (SELECT MAX(latest.template_version_number) FROM law_expedition_task_snapshots AS latest
            WHERE latest.organization_id = snap.organization_id AND latest.unit_id = snap.unit_id AND latest.space_id = snap.space_id
              AND latest.task_id = snap.task_id)
        ORDER BY snap.template_position`,
      [session.tenant.organizationId, session.tenant.unitId, spaceId, root.id]);
      result.push({ id: root.id, processCnj: formatCnjNumber(root.cnjDigits), version: Number(root.version),
        tasks: tasks.map((task) => ({ position: Number(task.position), title: task.title, dueInDays: Number(task.dueInDays), done: Boolean(task.done) })) });
    }
    return result;
  }

  async list(session: LawSession, role: LawRole, spaceId: string): Promise<LawExpedition[]> {
    const visibility = processVisibilitySql('p', session, role);
    const [roots] = await this.pool.execute<Array<RowDataPacket & { id: string }>>(`SELECT root.work_item_id AS id
      FROM law_work_items AS root JOIN law_processes AS p ON p.organization_id = root.organization_id
        AND p.unit_id = root.unit_id AND p.process_id = root.process_id
      JOIN law_work_item_types AS t ON t.organization_id = root.organization_id AND t.unit_id = root.unit_id
        AND t.space_id = root.space_id AND t.item_type_id = root.item_type_id
      WHERE root.organization_id = ? AND root.unit_id = ? AND root.space_id = ? AND t.code = 'expedition'
        AND ${visibility.sql}
      ORDER BY root.created_at DESC, root.work_item_id`,
    [session.tenant.organizationId, session.tenant.unitId, spaceId, ...visibility.values]);
    const items: LawExpedition[] = [];
    for (const root of roots) { const item = await this.get(session, role, spaceId, root.id); if (item) items.push(item); }
    return items;
  }

  async get(session: LawSession, role: LawRole, spaceId: string, expeditionId: string): Promise<LawExpedition | null> {
    const visibility = processVisibilitySql('p', session, role);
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
        AND ${visibility.sql}
      ORDER BY CASE wt.code WHEN 'expedition' THEN 0 ELSE 2 END, wi.created_at, wi.work_item_id`,
    [session.tenant.organizationId, session.tenant.unitId, spaceId, expeditionId, ...visibility.values]);
    if (!rows.length) return null;
    const root = rows.find((row) => row.typeCode === 'expedition');
    if (!root || !root.processId) return null;
    if (root.processConfidentialityLevel >= 2) await this.pool.execute(`INSERT INTO law_audit_events
      (event_id, organization_id, unit_id, actor_issuer, actor_subject, action_code, resource_type, resource_id, event_data)
      VALUES (?, ?, ?, ?, ?, 'process.content.accessed', 'process', ?, JSON_OBJECT('source', 'expedition.read'))`,
    [randomUUID(), session.tenant.organizationId, session.tenant.unitId, session.issuer, session.subject, root.processId]);
    const [documents] = await this.pool.execute<Array<RowDataPacket & { type: string; number: string | null; recipient: string | null;
      fulfillmentSector: string | null; plannedSendDate: string | null }>>(`SELECT document_type AS type, document_number AS number,
      recipient, fulfillment_sector AS fulfillmentSector, DATE_FORMAT(planned_send_date, '%Y-%m-%d') AS plannedSendDate
      FROM law_expedition_documents WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND expedition_id = ? LIMIT 1`,
    [session.tenant.organizationId, session.tenant.unitId, spaceId, expeditionId]);
    const doc = documents[0];
    return {
      id: root.id, spaceId, processId: root.processId, origin: root.origin, priority: root.priority,
      stage: root.stage, confidentialityLevel: root.confidentialityLevel as LawExpedition['confidentialityLevel'],
      createdAt: asIso(root.createdAt),
      // Sem o nível de determinação, o título e a etapa são os da própria expedição. O campo continua na resposta por compatibilidade.
      determination: { id: root.id, title: root.title, stage: root.stage },
      document: doc ? { type: doc.type, number: doc.number, recipient: doc.recipient,
        fulfillmentSector: doc.fulfillmentSector, plannedSendDate: doc.plannedSendDate } : null,
      tasks: rows.filter((row) => isTaskKindCode(row.typeCode)).map((row) => ({
        id: row.id, title: row.title, type: row.typeName, stage: row.stage, assigneeSubject: row.assigneeSubject,
        dueAt: asIso(row.dueAt!),
      })),
    };
  }

  /** claimsAllowed follows the unit's assignment policy: when changes are frozen, executing assigns nobody. */
  async transitionTask(session: LawSession, role: LawRole, spaceId: string, workItemId: string, targetStageCode: string,
    claimsAllowed = false, signature?: LawSignatureChoice,
    customFieldValues?: LawStandaloneTaskRegistration['customFieldValues']): Promise<void> {
    if (signature && targetStageCode !== LAW_SIGNATURE_STAGE) throw new ExpeditionInvalidStateError();
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const [items] = await connection.execute<Array<RowDataPacket & {
        itemTypeId: string; workflowId: string; currentStageId: string; currentStage: string; parentId: string | null; code: string;
        assigneeSubject: string | null; createdAt: Date;
      }>>(`SELECT wi.item_type_id AS itemTypeId, wi.workflow_id AS workflowId, wi.state_id AS currentStageId,
        s.code AS currentStage, wi.parent_item_id AS parentId, wi.assignee_subject AS assigneeSubject, wi.created_at AS createdAt, t.code FROM law_work_items AS wi
        JOIN law_work_item_types AS t ON t.organization_id = wi.organization_id AND t.unit_id = wi.unit_id AND t.space_id = wi.space_id AND t.item_type_id = wi.item_type_id
        JOIN law_workflow_states AS s ON s.organization_id = wi.organization_id AND s.unit_id = wi.unit_id AND s.space_id = wi.space_id AND s.workflow_id = wi.workflow_id AND s.state_id = wi.state_id
        WHERE wi.organization_id = ? AND wi.unit_id = ? AND wi.space_id = ? AND wi.work_item_id = ? LIMIT 1 FOR UPDATE`,
      [session.tenant.organizationId, session.tenant.unitId, spaceId, workItemId]);
      const item = items[0];
      if (!item || !isTaskKindCode(item.code)) throw new ExpeditionItemNotFoundError();
      const [processes] = await connection.execute<ProcessRow[]>(`SELECT p.process_id AS processId, p.cnj_digits AS cnjDigits,
        p.confidentiality_level AS confidentialityLevel, p.created_by_issuer AS createdByIssuer, p.created_by_subject AS createdBySubject
        FROM law_work_items AS wi
        LEFT JOIN law_work_items AS parent ON parent.organization_id = wi.organization_id AND parent.unit_id = wi.unit_id
          AND parent.space_id = wi.space_id AND parent.work_item_id = wi.parent_item_id
        JOIN law_processes AS p ON p.organization_id = wi.organization_id AND p.unit_id = wi.unit_id
          AND p.process_id = COALESCE(parent.process_id, wi.process_id)
        WHERE wi.organization_id = ? AND wi.unit_id = ? AND wi.space_id = ? AND wi.work_item_id = ? LIMIT 1`,
      [session.tenant.organizationId, session.tenant.unitId, spaceId, workItemId]);
      if (!processes[0] || !await canReadProcessInScope(connection, processes[0], session, role)) throw new ExpeditionItemNotFoundError();
      const [targets] = await connection.execute<Array<RowDataPacket & { id: string; category: string }>>(`SELECT state_id AS id, category
        FROM law_workflow_states WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND workflow_id = ? AND code = ? LIMIT 1`,
      [session.tenant.organizationId, session.tenant.unitId, spaceId, item.workflowId, targetStageCode]);
      const target = targets[0];
      if (!target) throw new ExpeditionInvalidStateError();
      const [transitions] = await connection.execute<RowDataPacket[]>(`SELECT transition_id FROM law_workflow_transitions
        WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND workflow_id = ? AND from_state_id = ? AND to_state_id = ?
          AND valid_from <= ? AND (valid_to IS NULL OR valid_to > ?) LIMIT 1`,
      [session.tenant.organizationId, session.tenant.unitId, spaceId, item.workflowId, item.currentStageId, target.id, item.createdAt, item.createdAt]);
      if (!transitions.length) throw new ExpeditionInvalidStateError();
      const leavingSignature = item.currentStage === LAW_SIGNATURE_STAGE;
      // Only the signer concludes a task that waits for a signature, from the list of their own.
      if (leavingSignature && target.category === 'completed') throw new SignatureRequiredError();
      if (target.category === 'completed') await this.saveCompletionValues(connection, session, spaceId, item.itemTypeId, workItemId, customFieldValues);
      else if (customFieldValues?.length) throw new ExpeditionCustomFieldError();
      if (targetStageCode === LAW_SIGNATURE_STAGE) {
        await requestSignature(connection, session, spaceId, workItemId, processes[0], signature);
      } else if (leavingSignature) {
        await withdrawSignature(connection, session, spaceId, workItemId);
      }
      await connection.execute(`UPDATE law_work_items SET state_id = ? WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND work_item_id = ?`,
        [target.id, session.tenant.organizationId, session.tenant.unitId, spaceId, workItemId]);
      await this.recordStage(connection, session, spaceId, workItemId, item.workflowId, item.currentStageId, target.id);
      await this.audit(connection, session, 'work.task.stage_changed', 'work_item', workItemId, {
        fromStage: item.currentStage, toStage: targetStageCode,
      });
      if (claimsAllowed && item.assigneeSubject === null && target.category !== 'open') {
        await claimOnExecution(connection, session, spaceId, workItemId);
      }

      if (item.parentId) await this.propagateToExpedition(connection, session, spaceId, item.parentId, targetStageCode);
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally { connection.release(); }
  }

  async taskStageHistory(session: LawSession, role: LawRole, spaceId: string, workItemId: string): Promise<readonly {
    fromStage: string; toStage: string; actorSubject: string; occurredAt: string; reason: string | null;
  }[] | null> {
    const [items] = await this.pool.execute<Array<RowDataPacket & { code: string; processId: string | null; parentProcessId: string | null }>>(`SELECT
      type.code, item.process_id AS processId, parent.process_id AS parentProcessId FROM law_work_items AS item
      JOIN law_work_item_types AS type ON type.organization_id = item.organization_id AND type.unit_id = item.unit_id
        AND type.space_id = item.space_id AND type.item_type_id = item.item_type_id
      LEFT JOIN law_work_items AS parent ON parent.organization_id = item.organization_id AND parent.unit_id = item.unit_id
        AND parent.space_id = item.space_id AND parent.work_item_id = item.parent_item_id
      WHERE item.organization_id = ? AND item.unit_id = ? AND item.space_id = ? AND item.work_item_id = ? LIMIT 1`,
    [session.tenant.organizationId, session.tenant.unitId, spaceId, workItemId]);
    const item = items[0];
    const processId = item?.parentProcessId ?? item?.processId;
    if (!item || !isTaskKindCode(item.code) || !processId) return null;
    const [processes] = await this.pool.execute<ProcessRow[]>(`SELECT process_id AS processId, cnj_digits AS cnjDigits,
      confidentiality_level AS confidentialityLevel, created_by_issuer AS createdByIssuer, created_by_subject AS createdBySubject
      FROM law_processes WHERE organization_id = ? AND unit_id = ? AND process_id = ? LIMIT 1`,
    [session.tenant.organizationId, session.tenant.unitId, processId]);
    if (!processes[0] || !await canReadProcessInScope(this.pool, processes[0], session, role)) return null;
    if (processes[0].confidentialityLevel >= 2) await this.pool.execute(`INSERT INTO law_audit_events
      (event_id, organization_id, unit_id, actor_issuer, actor_subject, action_code, resource_type, resource_id, event_data)
      VALUES (?, ?, ?, ?, ?, 'process.content.accessed', 'process', ?, JSON_OBJECT('source', 'task.stage_history'))`,
    [randomUUID(), session.tenant.organizationId, session.tenant.unitId, session.issuer, session.subject, processes[0].processId]);
    const [history] = await this.pool.execute<Array<RowDataPacket & {
      fromStage: string; toStage: string; actorSubject: string; occurredAt: Date | string; reason: string | null;
    }>>(`SELECT fromState.code AS fromStage, toState.code AS toStage, history.actor_subject AS actorSubject, history.reason,
      history.occurred_at AS occurredAt FROM law_work_item_stage_history AS history
      JOIN law_workflow_states AS fromState ON fromState.organization_id = history.organization_id AND fromState.unit_id = history.unit_id
        AND fromState.space_id = history.space_id AND fromState.workflow_id = history.workflow_id AND fromState.state_id = history.from_state_id
      JOIN law_workflow_states AS toState ON toState.organization_id = history.organization_id AND toState.unit_id = history.unit_id
        AND toState.space_id = history.space_id AND toState.workflow_id = history.workflow_id AND toState.state_id = history.to_state_id
      WHERE history.organization_id = ? AND history.unit_id = ? AND history.space_id = ? AND history.work_item_id = ?
      ORDER BY history.occurred_at, history.event_id`,
    [session.tenant.organizationId, session.tenant.unitId, spaceId, workItemId]);
    return history.map((entry) => ({ fromStage: entry.fromStage, toStage: entry.toStage,
      actorSubject: entry.actorSubject, occurredAt: asIso(entry.occurredAt), reason: entry.reason }));
  }

  // A started task starts its expedition; the expedition concludes once no task remains open.
  private async propagateToExpedition(connection: PoolConnection, session: LawSession, spaceId: string,
    expeditionId: string, taskStageCode: string, reason: string | null = null): Promise<void> {
    const scope = [session.tenant.organizationId, session.tenant.unitId, spaceId] as const;
    const [roots] = await connection.execute<StagedItemRow[]>(`SELECT wi.work_item_id AS id, wi.state_id AS stateId,
      wi.workflow_id AS workflowId, state.code AS stage, state.is_terminal AS terminal, wi.created_at AS createdAt FROM law_work_items AS wi
      JOIN law_work_item_types AS type ON type.organization_id = wi.organization_id AND type.unit_id = wi.unit_id
        AND type.space_id = wi.space_id AND type.item_type_id = wi.item_type_id AND type.code = 'expedition'
      JOIN law_workflow_states AS state ON state.organization_id = wi.organization_id AND state.unit_id = wi.unit_id
        AND state.space_id = wi.space_id AND state.workflow_id = wi.workflow_id AND state.state_id = wi.state_id
      WHERE wi.organization_id = ? AND wi.unit_id = ? AND wi.space_id = ? AND wi.work_item_id = ? FOR UPDATE`,
    [...scope, expeditionId]);
    const root = roots[0];
    if (!root || root.terminal) return;
    const [remaining] = await connection.execute<Array<RowDataPacket & { count: number }>>(`SELECT COUNT(*) AS count
      FROM law_work_items AS child JOIN law_work_item_types AS type ON type.organization_id = child.organization_id
        AND type.unit_id = child.unit_id AND type.space_id = child.space_id AND type.item_type_id = child.item_type_id
      JOIN law_workflow_states AS state ON state.organization_id = child.organization_id AND state.unit_id = child.unit_id
        AND state.space_id = child.space_id AND state.workflow_id = child.workflow_id AND state.state_id = child.state_id
      WHERE child.organization_id = ? AND child.unit_id = ? AND child.space_id = ? AND child.parent_item_id = ?
        AND type.code NOT IN ('expedition', 'determination') AND state.is_terminal = FALSE`, [...scope, expeditionId]);
    let next: 'in_progress' | 'completed';
    if (Number(remaining[0]?.count) === 0) next = 'completed';
    else if (root.stage === 'pending' && ['in_progress', LAW_SIGNATURE_STAGE, 'completed'].includes(taskStageCode)) next = 'in_progress';
    else return;
    if (!await this.moveItem(connection, session, spaceId, root, next, reason)) return;
    await this.audit(connection, session, next === 'completed' ? 'work.expedition.completed' : 'work.expedition.started',
      'work_item', expeditionId, { reason: next === 'completed' ? 'all_tasks_terminal' : 'task_started' });
  }

  /** The signer's single click: records the signature made elsewhere and concludes the task. */
  async completeSignature(session: LawSession, role: LawRole, spaceId: string, signatureId: string): Promise<void> {
    const scope = [session.tenant.organizationId, session.tenant.unitId, spaceId] as const;
    const [requests] = await this.pool.execute<Array<RowDataPacket & { workItemId: string }>>(`SELECT work_item_id AS workItemId
      FROM law_signature_requests WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND signature_id = ?
        AND signer_issuer = ? AND signer_subject = ? LIMIT 1`, [...scope, signatureId, session.issuer, session.subject]);
    const workItemId = requests[0]?.workItemId;
    if (!workItemId) throw new SignatureNotFoundError();
    await this.correcting(session, role, spaceId, workItemId, async (connection, item) => {
      await assertStillSigner(connection, session);
      // Read again now that the task is locked: it may have been returned meanwhile.
      const [pending] = await connection.execute<Array<RowDataPacket & { systemName: string }>>(`SELECT system_name AS systemName
        FROM law_signature_requests WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND signature_id = ?
          AND status = 'pending' FOR UPDATE`, [...scope, signatureId]);
      if (!pending[0] || item.stage !== LAW_SIGNATURE_STAGE) throw new SignatureClosedError();
      await connection.execute(`UPDATE law_signature_requests SET status = 'signed', closed_by_issuer = ?, closed_by_subject = ?,
        closed_at = CURRENT_TIMESTAMP(3) WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND signature_id = ?`,
      [session.issuer, session.subject, ...scope, signatureId]);
      if (!await this.moveItem(connection, session, spaceId, { ...item, stage: 'signed' }, 'completed')) throw new ExpeditionInvalidStateError();
      await this.audit(connection, session, 'work.signature.completed', 'work_item', item.id,
        { signatureId, systemName: pending[0].systemName });
      if (item.parentId) await this.propagateToExpedition(connection, session, spaceId, item.parentId, 'completed');
    }).catch((error) => {
      // A finished task has no signature left to give.
      throw error instanceof ExpeditionClosedError ? new SignatureClosedError() : error;
    });
  }

  /**
   * Cancels a task, or an expedition with everything still open in it. Nothing is erased: the reason
   * stays in the stage history and in the audit. Finished items are left as they are.
   */
  async cancel(session: LawSession, role: LawRole, spaceId: string, workItemId: string, reason: string | undefined,
    mayCancelExpedition: boolean): Promise<void> {
    const text = reason?.trim() || null;
    if (text && text.length > 500) throw new TypeError('A cancellation reason is too long.');
    await this.correcting(session, role, spaceId, workItemId, async (connection, item) => {
      if (isTaskKindCode(item.code)) {
        if (!await this.moveItem(connection, session, spaceId, item, 'cancelled', text)) throw new ExpeditionInvalidStateError();
        await this.audit(connection, session, 'work.task.cancelled', 'work_item', item.id, { fromStage: item.stage, reason: text });
        if (item.parentId) await this.propagateToExpedition(connection, session, spaceId, item.parentId, 'cancelled', text);
        return;
      }
      if (!mayCancelExpedition) throw new ExpeditionChangeNotAllowedError();
      const children = await this.openChildren(connection, session, spaceId, item.id);
      for (const child of children) {
        if (!await this.moveItem(connection, session, spaceId, child, 'cancelled', text)) throw new ExpeditionInvalidStateError();
        await this.audit(connection, session, `work.${isTaskKindCode(child.code) ? 'task' : child.code}.cancelled`, 'work_item', child.id,
          { fromStage: child.stage, expeditionId: item.id, reason: text });
      }
      if (!await this.moveItem(connection, session, spaceId, item, 'cancelled', text)) throw new ExpeditionInvalidStateError();
      await this.audit(connection, session, 'work.expedition.cancelled', 'work_item', item.id,
        { fromStage: item.stage, reason: text, cancelledItemIds: children.map((child) => child.id) });
    });
  }

  /**
   * Concludes an expedition by hand (REI-541). Open tasks are closed as cancelled, with the actor,
   * the date and the reason recorded in the stage history, and the expedition is completed.
   */
  async conclude(session: LawSession, role: LawRole, spaceId: string, workItemId: string,
    mayConcludeExpedition: boolean): Promise<void> {
    await this.correcting(session, role, spaceId, workItemId, async (connection, item) => {
      if (item.code !== 'expedition') throw new ExpeditionItemNotFoundError();
      if (!mayConcludeExpedition) throw new ExpeditionChangeNotAllowedError();
      const children = await this.openChildren(connection, session, spaceId, item.id);
      for (const child of children) {
        if (!await this.moveItem(connection, session, spaceId, child, 'cancelled', 'Encerrada pela conclusão da expedição')) {
          throw new ExpeditionInvalidStateError();
        }
        await this.audit(connection, session, `work.${isTaskKindCode(child.code) ? 'task' : child.code}.cancelled`, 'work_item', child.id,
          { fromStage: child.stage, expeditionId: item.id, reason: 'expedition_concluded' });
      }
      if (!await this.moveItem(connection, session, spaceId, item, 'completed', null)) throw new ExpeditionInvalidStateError();
      await this.audit(connection, session, 'work.expedition.completed', 'work_item', item.id,
        { fromStage: item.stage, closedItemIds: children.map((child) => child.id) });
    });
  }

  async updateTask(session: LawSession, role: LawRole, spaceId: string, workItemId: string, input: LawWorkTaskUpdate): Promise<void> {
    if (input.title !== undefined && (!input.title.trim() || input.title.trim() !== input.title || input.title.length > 500)) {
      throw new TypeError('Invalid task title.');
    }
    const requestedDue = input.dueAt === undefined ? undefined : new Date(input.dueAt);
    if ((requestedDue && Number.isNaN(requestedDue.getTime())) || (input.title === undefined && !requestedDue)) throw new TypeError('Invalid task change.');
    const dueAt = requestedDue && await this.businessDue(this.pool, session, requestedDue);
    await this.correcting(session, role, spaceId, workItemId, async (connection, item) => {
      if (!isTaskKindCode(item.code)) throw new ExpeditionItemNotFoundError();
      const changes: Record<string, { from: string | null; to: string }> = {};
      if (input.title !== undefined && input.title !== item.title) changes.title = { from: item.title, to: input.title };
      if (dueAt && dueAt.getTime() !== item.dueAt?.getTime()) changes.dueAt = { from: item.dueAt?.toISOString() ?? null, to: dueAt.toISOString() };
      if (!Object.keys(changes).length) return;
      await connection.execute(`UPDATE law_work_items SET title = ?, due_at = ?
        WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND work_item_id = ?`,
      [input.title ?? item.title, dueAt ?? item.dueAt, session.tenant.organizationId, session.tenant.unitId, spaceId, item.id]);
      await this.audit(connection, session, 'work.task.updated', 'work_item', item.id, { changes });
    });
  }

  /** Corrects the registration of an expedition that is still open. */
  async updateExpedition(session: LawSession, role: LawRole, spaceId: string, expeditionId: string,
    input: LawExpeditionUpdate): Promise<void> {
    const texts = [[input.origin, 120], [input.determinationTitle, 500]] as const;
    if (texts.some(([value, max]) => value !== undefined && (!value.trim() || value.trim() !== value || value.length > max))
      || (input.origin === undefined && input.determinationTitle === undefined && input.priority === undefined)) {
      throw new TypeError('Invalid expedition change.');
    }
    await this.correcting(session, role, spaceId, expeditionId, async (connection, item) => {
      if (item.code !== 'expedition') throw new ExpeditionItemNotFoundError();
      const previous = { origin: item.origin, priority: item.priority, determinationTitle: item.title };
      const next = { origin: input.origin ?? previous.origin, priority: input.priority ?? previous.priority,
        determinationTitle: input.determinationTitle ?? previous.determinationTitle };
      const changes = Object.fromEntries((Object.keys(next) as (keyof typeof next)[])
        .filter((key) => next[key] !== previous[key]).map((key) => [key, { from: previous[key], to: next[key] }]));
      if (!Object.keys(changes).length) return;
      const scope = [session.tenant.organizationId, session.tenant.unitId, spaceId] as const;
      // Tasks show the priority of their expedition, so only the root has to change.
      await connection.execute(`UPDATE law_work_items SET title = ?, origin = ?, priority = ?
        WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND work_item_id = ?`,
      [next.determinationTitle, next.origin, next.priority, ...scope, item.id]);
      await this.audit(connection, session, 'work.expedition.updated', 'work_item', item.id, { changes });
    });
  }

  /** Confere se acrescentar filhos a um item respeita o máximo editável da regra de hierarquia (REI-541). */
  private async assertRuleCapacity(connection: PoolConnection, session: LawSession, spaceId: string, ruleId: string,
    parentId: string, adding: number): Promise<void> {
    const [rows] = await connection.execute<Array<RowDataPacket & { maxChildren: number | null; existing: number }>>(`SELECT rule.max_children AS maxChildren,
      (SELECT COUNT(*) FROM law_work_items AS child WHERE child.organization_id = rule.organization_id
        AND child.unit_id = rule.unit_id AND child.space_id = rule.space_id AND child.parent_item_id = ?
        AND child.hierarchy_rule_id = rule.hierarchy_rule_id) AS existing
      FROM law_work_item_hierarchy_rules AS rule
      WHERE rule.organization_id = ? AND rule.unit_id = ? AND rule.space_id = ? AND rule.hierarchy_rule_id = ? LIMIT 1`,
    [parentId, session.tenant.organizationId, session.tenant.unitId, spaceId, ruleId]);
    const row = rows[0];
    if (!row) throw new ExpeditionCatalogConflictError();
    if (row.maxChildren !== null && Number(row.existing) + adding > Number(row.maxChildren)) throw new ExpeditionRuleLimitError();
  }

  /** Adds a pending task to an expedition that is still open. */
  async addTask(session: LawSession, role: LawRole, spaceId: string, expeditionId: string,
    input: LawExpeditionTaskAddition): Promise<{ id: string }> {
    if (!input.title.trim() || input.title.trim() !== input.title || input.title.length > 500
      || !Number.isInteger(input.dueInDays) || input.dueInDays < 0 || input.dueInDays > 3650) {
      throw new TypeError('Invalid task.');
    }
    const id = randomUUID();
    const dueAt = await this.businessDue(this.pool, session, new Date(Date.now() + input.dueInDays * DAY_MS));
    await this.correcting(session, role, spaceId, expeditionId, async (connection, item, process) => {
      if (item.code !== 'expedition') throw new ExpeditionItemNotFoundError();
      const scope = [session.tenant.organizationId, session.tenant.unitId, spaceId] as const;
      const [catalog] = await connection.execute<Array<RowDataPacket & {
        typeId: string; workflowId: string; parentTypeId: string; ruleId: string; stateId: string;
      }>>(`SELECT child.item_type_id AS typeId, child.workflow_id AS workflowId, rule.parent_item_type_id AS parentTypeId,
          rule.hierarchy_rule_id AS ruleId, state.state_id AS stateId
        FROM law_work_items AS root
        JOIN law_work_item_hierarchy_rules AS rule ON rule.organization_id = root.organization_id AND rule.unit_id = root.unit_id
          AND rule.space_id = root.space_id AND rule.parent_item_type_id = root.item_type_id
        JOIN law_work_item_types AS child ON child.organization_id = rule.organization_id AND child.unit_id = rule.unit_id
          AND child.space_id = rule.space_id AND child.item_type_id = rule.child_item_type_id
          AND child.code NOT IN ('expedition', 'determination') AND child.status = 'active'
        JOIN law_workflow_states AS state ON state.organization_id = child.organization_id AND state.unit_id = child.unit_id
          AND state.space_id = child.space_id AND state.workflow_id = child.workflow_id AND state.code = 'pending'
        WHERE root.organization_id = ? AND root.unit_id = ? AND root.space_id = ? AND root.work_item_id = ? LIMIT 1`,
      [...scope, item.id]);
      const type = catalog[0];
      if (!type) throw new ExpeditionCatalogConflictError();
      await this.assertRuleCapacity(connection, session, spaceId, type.ruleId, item.id, 1);
      const allocation = await this.allocate(connection, session, spaceId, type.typeId, process, input);
      await connection.execute(`INSERT INTO law_work_items
        (organization_id, unit_id, space_id, work_item_id, item_type_id, workflow_id, state_id, parent_item_id, parent_item_type_id,
         hierarchy_rule_id, title, confidentiality_level, assignee_issuer, assignee_subject, assignment_origin, assignment_pending, due_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [
        ...scope, id, type.typeId, type.workflowId, type.stateId, item.id, type.parentTypeId, type.ruleId,
        `${await nextTaskCode(connection, session.tenant.organizationId, session.tenant.unitId)} - ${input.title}`,
        process.confidentialityLevel, allocation.subject && session.issuer, allocation.subject, allocation.origin,
        awaitsConfirmation(allocation), dueAt,
      ]);
      await this.audit(connection, session, 'work.expedition.task_added', 'work_item', item.id, {
        taskId: id, dueAt: dueAt.toISOString(), dueInDays: input.dueInDays, assigneeSubject: allocation.subject,
        origin: allocation.origin, ...(allocation.draw ? { draw: allocation.draw } : {}),
      });
    });
    return { id };
  }

  /** Locks a task or an expedition the profile may read, refusing what is already finished. */
  private async correcting(session: LawSession, role: LawRole, spaceId: string, workItemId: string,
    change: (connection: PoolConnection, item: CorrectableRow, process: ProcessRow) => Promise<void>): Promise<void> {
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const [items] = await connection.execute<CorrectableRow[]>(`SELECT wi.work_item_id AS id, wi.parent_item_id AS parentId,
        wi.state_id AS stateId, wi.workflow_id AS workflowId, state.code AS stage, state.is_terminal AS terminal, type.code, wi.created_at AS createdAt,
        wi.title, wi.due_at AS dueAt, wi.origin, wi.priority, COALESCE(parent.process_id, wi.process_id) AS processId
        FROM law_work_items AS wi
        JOIN law_work_item_types AS type ON type.organization_id = wi.organization_id AND type.unit_id = wi.unit_id
          AND type.space_id = wi.space_id AND type.item_type_id = wi.item_type_id AND type.code NOT IN ('determination')
        JOIN law_workflow_states AS state ON state.organization_id = wi.organization_id AND state.unit_id = wi.unit_id
          AND state.space_id = wi.space_id AND state.workflow_id = wi.workflow_id AND state.state_id = wi.state_id
        LEFT JOIN law_work_items AS parent ON parent.organization_id = wi.organization_id AND parent.unit_id = wi.unit_id
          AND parent.space_id = wi.space_id AND parent.work_item_id = wi.parent_item_id
        WHERE wi.organization_id = ? AND wi.unit_id = ? AND wi.space_id = ? AND wi.work_item_id = ? FOR UPDATE`,
      [session.tenant.organizationId, session.tenant.unitId, spaceId, workItemId]);
      const item = items[0];
      if (!item) throw new ExpeditionItemNotFoundError();
      const [processes] = await connection.execute<ProcessRow[]>(`SELECT process_id AS processId, cnj_digits AS cnjDigits,
        confidentiality_level AS confidentialityLevel, created_by_issuer AS createdByIssuer, created_by_subject AS createdBySubject
        FROM law_processes WHERE organization_id = ? AND unit_id = ? AND process_id = ? LIMIT 1`,
      [session.tenant.organizationId, session.tenant.unitId, item.processId]);
      if (!processes[0] || !await canReadProcessInScope(connection, processes[0], session, role)) throw new ExpeditionItemNotFoundError();
      // Only after the secrecy check: a hidden item does not reveal whether it is finished.
      if (item.terminal) throw new ExpeditionClosedError();
      await change(connection, item, processes[0]);
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally { connection.release(); }
  }

  private async openChildren(connection: PoolConnection, session: LawSession, spaceId: string,
    expeditionId: string): Promise<Array<StagedItemRow & { code: string }>> {
    const [children] = await connection.execute<Array<StagedItemRow & { code: string }>>(`SELECT wi.work_item_id AS id,
      wi.state_id AS stateId, wi.workflow_id AS workflowId, state.code AS stage, state.is_terminal AS terminal, wi.created_at AS createdAt, type.code
      FROM law_work_items AS wi
      JOIN law_work_item_types AS type ON type.organization_id = wi.organization_id AND type.unit_id = wi.unit_id
        AND type.space_id = wi.space_id AND type.item_type_id = wi.item_type_id
      JOIN law_workflow_states AS state ON state.organization_id = wi.organization_id AND state.unit_id = wi.unit_id
        AND state.space_id = wi.space_id AND state.workflow_id = wi.workflow_id AND state.state_id = wi.state_id
      WHERE wi.organization_id = ? AND wi.unit_id = ? AND wi.space_id = ? AND wi.parent_item_id = ? AND state.is_terminal = FALSE
      ORDER BY wi.created_at, wi.work_item_id FOR UPDATE`,
    [session.tenant.organizationId, session.tenant.unitId, spaceId, expeditionId]);
    return children;
  }

  // Moves an item only along a registered transition and appends its stage history.
  private async moveItem(connection: PoolConnection, session: LawSession, spaceId: string,
    item: StagedItemRow, targetStageCode: string, reason: string | null = null): Promise<boolean> {
    const scope = [session.tenant.organizationId, session.tenant.unitId, spaceId] as const;
    const [targets] = await connection.execute<Array<RowDataPacket & { id: string }>>(`SELECT target.state_id AS id
      FROM law_workflow_states AS target JOIN law_workflow_transitions AS route
        ON route.organization_id = target.organization_id AND route.unit_id = target.unit_id AND route.space_id = target.space_id
          AND route.workflow_id = target.workflow_id AND route.to_state_id = target.state_id
      WHERE target.organization_id = ? AND target.unit_id = ? AND target.space_id = ? AND target.workflow_id = ?
        AND target.code = ? AND route.from_state_id = ?
        AND route.valid_from <= ? AND (route.valid_to IS NULL OR route.valid_to > ?) LIMIT 1`,
    [...scope, item.workflowId, targetStageCode, item.stateId, item.createdAt, item.createdAt]);
    const target = targets[0];
    if (!target) return false;
    if (item.stage === LAW_SIGNATURE_STAGE) await withdrawSignature(connection, session, spaceId, item.id);
    await connection.execute(`UPDATE law_work_items SET state_id = ? WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND work_item_id = ?`,
      [target.id, ...scope, item.id]);
    await this.recordStage(connection, session, spaceId, item.id, item.workflowId, item.stateId, target.id, reason);
    return true;
  }

  private async recordStage(connection: PoolConnection, session: LawSession, spaceId: string, workItemId: string,
    workflowId: string, fromStateId: string, toStateId: string, reason: string | null = null): Promise<void> {
    const eventId = randomUUID();
    const scope = [session.tenant.organizationId, session.tenant.unitId, spaceId] as const;
    await connection.execute(`INSERT INTO law_work_item_stage_history
      (organization_id, unit_id, space_id, event_id, work_item_id, workflow_id, from_state_id, to_state_id, reason, actor_issuer, actor_subject)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [...scope,
      eventId, workItemId, workflowId, fromStateId, toStateId, reason, session.issuer, session.subject]);
    // The caller holds the item lock and owns the transaction. Derive both head keys from the
    // just-inserted history row, so the pointer cannot name a different item or tenant.
    const [head] = await connection.execute<ResultSetHeader>(`INSERT INTO law_work_item_stage_heads
      (organization_id, unit_id, space_id, work_item_id, event_id)
      SELECT organization_id, unit_id, space_id, work_item_id, event_id FROM law_work_item_stage_history
      WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND work_item_id = ? AND event_id = ?
      ON DUPLICATE KEY UPDATE event_id = VALUES(event_id)`, [...scope, workItemId, eventId]);
    if (head.affectedRows < 1) throw new Error('Stage head was not recorded.');
  }

  private async audit(connection: PoolConnection, session: LawSession, action: string, resourceType: string, resourceId: string, eventData: Record<string, unknown>): Promise<void> {
    await connection.execute(`INSERT INTO law_audit_events
      (event_id, organization_id, unit_id, actor_issuer, actor_subject, action_code, resource_type, resource_id, event_data)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, [randomUUID(), session.tenant.organizationId, session.tenant.unitId,
      session.issuer, session.subject, action, resourceType, resourceId, JSON.stringify(eventData)]);
  }

  private validateTemplateInput(input: LawExpeditionTemplateRegistration): void {
    if (!input.name.trim() || input.name.trim() !== input.name || input.name.length > 160 || input.tasks.length < 1 || input.tasks.length > 100
      || input.tasks.some((task) => !task.title.trim() || task.title.trim() !== task.title || task.title.length > 500
        || !Number.isInteger(task.dueInDays) || task.dueInDays < 1 || task.dueInDays > 3650)) {
      throw new TypeError('Invalid expedition template.');
    }
    const questions = input.questions ?? [];
    if (questions.length > 20 || questions.some((text) => !text.trim() || text.trim() !== text || text.length > 200)
      || new Set(questions.map((text) => text.toLowerCase())).size !== questions.length) throw new TypeError('Invalid expedition template questions.');
    for (const task of input.tasks) {
      const entry = task.entry ?? 'always';
      if (entry === 'conditional') {
        const conditions = conditionsOf(task);
        if (conditions.length < 1 || conditions.length > 6) throw new TypeError('A conditional task needs from one to six conditions.');
        conditions.forEach((condition, index) => {
          if (!Number.isInteger(condition.question) || condition.question < 1 || condition.question > questions.length
            || (condition.answer !== 'yes' && condition.answer !== 'no')
            || (index === 0 ? condition.join !== undefined : condition.join !== 'and' && condition.join !== 'or')) {
            throw new TypeError('A conditional task needs valid conditions on the template questions.');
          }
        });
      } else if (task.question !== undefined || task.conditions !== undefined) throw new TypeError('Only a conditional task depends on a question.');
    }
    if (!input.tasks.some((task) => (task.entry ?? 'always') === 'always')) throw new TypeError('A template needs at least one task that always enters.');
  }

  private async requireActiveSpace(connection: PoolConnection, session: LawSession, spaceId: string): Promise<void> {
    const [spaces] = await connection.execute<WorkspaceRow[]>(`SELECT status FROM law_work_spaces
      WHERE organization_id = ? AND unit_id = ? AND space_id = ? LIMIT 1 FOR UPDATE`,
    [session.tenant.organizationId, session.tenant.unitId, spaceId]);
    if (spaces[0]?.status !== 'active') throw new ExpeditionWorkspaceNotFoundError();
  }

  private async insertTemplateVersion(connection: PoolConnection, session: LawSession, spaceId: string, templateId: string,
    version: number, tasks: readonly TemplateTask[], questions: readonly string[] = []): Promise<void> {
    await connection.execute(`INSERT INTO law_expedition_template_versions
      (organization_id, unit_id, space_id, template_id, version_number, created_by_issuer, created_by_subject)
      VALUES (?, ?, ?, ?, ?, ?, ?)`, [session.tenant.organizationId, session.tenant.unitId, spaceId,
      templateId, version, session.issuer, session.subject]);
    for (const [index, task] of tasks.entries()) {
      await connection.execute(`INSERT INTO law_expedition_template_version_tasks
        (organization_id, unit_id, space_id, template_id, version_number, position, title, due_in_days, entry_mode, question_position)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [session.tenant.organizationId, session.tenant.unitId, spaceId,
        templateId, version, index + 1, task.title, task.dueInDays, task.entry ?? 'always',
        (task.entry ?? 'always') === 'conditional' ? conditionsOf(task)[0]?.question ?? null : null]);
      if ((task.entry ?? 'always') === 'conditional') {
        for (const [position, condition] of conditionsOf(task).entries()) {
          await connection.execute(`INSERT INTO law_expedition_template_task_conditions
            (organization_id, unit_id, space_id, template_id, version_number, task_position, position, question_position, expected_answer, join_with)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [session.tenant.organizationId, session.tenant.unitId, spaceId, templateId, version,
            index + 1, position + 1, condition.question, condition.answer, position === 0 ? null : condition.join ?? 'and']);
        }
      }
    }
    for (const [index, text] of questions.entries()) {
      await connection.execute(`INSERT INTO law_expedition_template_version_questions
        (organization_id, unit_id, space_id, template_id, version_number, position, question_text) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [session.tenant.organizationId, session.tenant.unitId, spaceId, templateId, version, index + 1, text]);
    }
  }

  /**
   * A named person is a manual allocation. Without one, the task is indicated by the type's rule
   * (the default) or by lottery, both waiting for the lead's confirmation, or is left unheld for
   * whoever executes it.
   */
  private async allocate(connection: PoolConnection, session: LawSession, spaceId: string, taskTypeId: string,
    process: ProcessRow, request: { assigneeSubject?: string; modelSubject?: string; allocation?: LawAllocationCreationMode; lotteryFallback?: boolean }): Promise<Allocation> {
    const { organizationId, unitId } = session.tenant;
    if (request.assigneeSubject && request.allocation) throw new TypeError('A named assignee takes no allocation mode.');
    const mode = request.allocation ?? 'rule';
    if (!request.assigneeSubject && mode === 'self_claim') return { subject: null, origin: null };
    if (!request.assigneeSubject && mode === 'lottery') {
      const result = await drawLottery(connection, session, process);
      if (!result) throw new ExpeditionAssigneeNotFoundError();
      return { subject: result.subject, origin: 'lottery', draw: result.draw };
    }
    const subject = request.assigneeSubject || request.modelSubject || await resolveRuleAssignee(connection, session, spaceId, taskTypeId, process);
    if (!subject) {
      // Sem regra que sirva (nem do modelo de tarefa nem da unidade), a tarefa vai para o sorteio por carga, como na tarefa avulsa.
      const result = request.lotteryFallback ? await drawLottery(connection, session, process) : null;
      if (!result) throw new ExpeditionAssigneeNotFoundError();
      return { subject: result.subject, origin: 'lottery', draw: result.draw };
    }
    const [members] = await connection.execute<RowDataPacket[]>(`SELECT a.subject FROM law_user_unit_assignments AS a
      JOIN law_user_unit_roles AS r ON r.issuer = a.issuer AND r.subject = a.subject
        AND r.organization_id = a.organization_id AND r.unit_id = a.unit_id AND r.status = 'active'
      WHERE a.issuer = ? AND a.subject = ? AND a.organization_id = ? AND a.unit_id = ? AND a.status = 'active' LIMIT 1`,
    [session.issuer, subject, organizationId, unitId]);
    if (!members.length) throw new ExpeditionAssigneeNotFoundError();
    if (request.assigneeSubject) {
      // Responsável nomeado precisa poder ler o processo; senão a tarefa fica invisível para quem deve executá-la.
      const [roleRows] = await connection.execute<Array<RowDataPacket & { role: LawRole }>>(`SELECT role_code AS role FROM law_user_unit_roles
        WHERE issuer = ? AND subject = ? AND organization_id = ? AND unit_id = ? AND status = 'active' LIMIT 1`,
      [session.issuer, subject, organizationId, unitId]);
      const assigneeRole = roleRows[0]?.role;
      if (!assigneeRole || !await canReadProcessInScope(connection, process, { ...session, subject }, assigneeRole)) {
        throw new ExpeditionAssigneeNotFoundError();
      }
    }
    return { subject, origin: request.assigneeSubject ? 'manual' : 'rule' };
  }

  /** Grava o instantâneo da tarefa para a versão do modelo; uma reaplicação da mesma versão mantém o instantâneo já existente. */
  private async insertTaskSnapshot(connection: PoolConnection, session: LawSession, spaceId: string, expeditionId: string,
    taskId: string, templateId: string, version: number, position: number, title: string, dueInDays: number, dueAt: Date): Promise<void> {
    await connection.execute(`INSERT INTO law_expedition_task_snapshots
      (organization_id, unit_id, space_id, expedition_id, task_id, template_id, template_version_number,
       template_position, title, due_in_days, due_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE created_at = created_at`, [session.tenant.organizationId, session.tenant.unitId, spaceId,
      expeditionId, taskId, templateId, version, position, title, dueInDays, dueAt]);
  }
}

/** Creating needs work.create; naming who will do a task is a manual allocation and also needs work.assign. */
export function mayCreate(authorization: AuthorizationSnapshot, assignees: readonly (string | null | undefined)[]): boolean {
  return hasLawPermission(authorization, 'work.create')
    && (assignees.every((assignee) => !assignee) || hasLawPermission(authorization, 'work.assign'));
}

const signatureRefusals = [
  [SignatureRequiredError, 'signature_required'],
  [SignatureSignerMissingError, 'signature_signer_missing'],
  [SignatureSystemMissingError, 'signature_system_missing'],
  [SignerNotFoundError, 'invalid_signer'],
  [SignerWithoutAccessError, 'signer_without_access'],
] as const;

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
      if (error instanceof ExpeditionRuleLimitError) return reply.header('Cache-Control', 'no-store').code(409).send({ error: 'expedition_catalog_conflict' });
      throw error;
    }
  });
  app.get<{ Params: { spaceId: string } }>('/workspaces/:spaceId/expedition-templates', { schema: { params } }, async (request, reply) => {
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    const authorization = await app.authorizationService.resolve(session);
    if (!authorization || !hasLawPermission(authorization, 'work.read')) return reply.header('Cache-Control', 'no-store').code(403).send({ error: 'permission_denied' });
    return reply.header('Cache-Control', 'no-store').send(await service.listTemplates(session, request.params.spaceId));
  });
  app.get<{ Params: { spaceId: string; templateId: string } }>('/workspaces/:spaceId/expedition-templates/:templateId', { schema: { params: {
    type: 'object', additionalProperties: false, required: ['spaceId', 'templateId'], properties: {
      spaceId: { type: 'string', minLength: 1, maxLength: 64 }, templateId: { type: 'string', format: 'uuid' },
    },
  } } }, async (request, reply) => {
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    const authorization = await app.authorizationService.resolve(session);
    if (!authorization || !hasLawPermission(authorization, 'work.read')) return reply.header('Cache-Control', 'no-store').code(403).send({ error: 'permission_denied' });
    const result = await service.getTemplate(session, request.params.spaceId, request.params.templateId);
    if (!result) return reply.header('Cache-Control', 'no-store').code(404).send({ error: 'expedition_template_not_found' });
    return reply.header('Cache-Control', 'no-store').send(result);
  });
  app.get<{ Params: { spaceId: string; templateId: string } }>('/workspaces/:spaceId/expedition-templates/:templateId/open-expeditions', { schema: { params: {
    type: 'object', additionalProperties: false, required: ['spaceId', 'templateId'], properties: {
      spaceId: { type: 'string', minLength: 1, maxLength: 64 }, templateId: { type: 'string', format: 'uuid' },
    },
  } } }, async (request, reply) => {
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    const authorization = await app.authorizationService.resolve(session);
    if (!authorization || !hasLawPermission(authorization, 'work.catalog.manage')) return reply.header('Cache-Control', 'no-store').code(403).send({ error: 'permission_denied' });
    const result = await service.openExpeditionsOnOlderVersion(session, authorization.role, request.params.spaceId, request.params.templateId);
    if (!result) return reply.header('Cache-Control', 'no-store').code(404).send({ error: 'expedition_template_not_found' });
    return reply.header('Cache-Control', 'no-store').send(result);
  });
  app.post<{ Params: { spaceId: string }; Body: LawExpeditionTemplateRegistration }>('/workspaces/:spaceId/expedition-templates', {
    schema: { params, body: lawExpeditionTemplateRegistrationSchema },
  }, async (request, reply) => {
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    const authorization = await app.authorizationService.resolve(session);
    if (!authorization || !hasLawPermission(authorization, 'work.catalog.manage')) return reply.header('Cache-Control', 'no-store').code(403).send({ error: 'permission_denied' });
    try { return reply.header('Cache-Control', 'no-store').code(201).send(await service.createTemplate(session, request.params.spaceId, request.body)); }
    catch (error) {
      if (error instanceof ExpeditionWorkspaceNotFoundError) return reply.header('Cache-Control', 'no-store').code(404).send({ error: 'workspace_not_found' });
      if (error instanceof TypeError) return reply.header('Cache-Control', 'no-store').code(422).send({ error: 'invalid_expedition_template' });
      throw error;
    }
  });
  app.post<{ Params: { spaceId: string; templateId: string }; Body: { tasks: readonly TemplateTask[]; questions?: readonly string[] } }>('/workspaces/:spaceId/expedition-templates/:templateId/versions', {
    schema: { params: { type: 'object', additionalProperties: false, required: ['spaceId', 'templateId'], properties: {
      spaceId: { type: 'string', minLength: 1, maxLength: 64 }, templateId: { type: 'string', format: 'uuid' },
    } }, body: { type: 'object', additionalProperties: false, required: ['tasks'], properties: {
      tasks: (lawExpeditionTemplateRegistrationSchema as { properties: { tasks: Record<string, unknown> } }).properties.tasks,
      questions: (lawExpeditionTemplateRegistrationSchema as { properties: { questions: Record<string, unknown> } }).properties.questions,
    } } },
  }, async (request, reply) => {
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    const authorization = await app.authorizationService.resolve(session);
    if (!authorization || !hasLawPermission(authorization, 'work.catalog.manage')) return reply.header('Cache-Control', 'no-store').code(403).send({ error: 'permission_denied' });
    try { return reply.header('Cache-Control', 'no-store').send(await service.publishTemplateVersion(session, request.params.spaceId, request.params.templateId, request.body.tasks, request.body.questions ?? [])); }
    catch (error) {
      if (error instanceof ExpeditionTemplateNotFoundError) return reply.header('Cache-Control', 'no-store').code(404).send({ error: 'expedition_template_not_found' });
      if (error instanceof TypeError) return reply.header('Cache-Control', 'no-store').code(422).send({ error: 'invalid_expedition_template' });
      throw error;
    }
  });
  app.delete<{ Params: { spaceId: string; templateId: string }; Body: { permanent: boolean } }>('/workspaces/:spaceId/expedition-templates/:templateId', {
    schema: { params: { type: 'object', additionalProperties: false, required: ['spaceId', 'templateId'], properties: {
      spaceId: { type: 'string', minLength: 1, maxLength: 64 }, templateId: { type: 'string', format: 'uuid' },
    } }, body: { type: 'object', additionalProperties: false, required: ['permanent'], properties: { permanent: { type: 'boolean' } } } },
  }, async (request, reply) => {
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    const authorization = await app.authorizationService.resolve(session);
    if (!authorization || !hasLawPermission(authorization, 'work.catalog.manage')) return reply.header('Cache-Control', 'no-store').code(403).send({ error: 'permission_denied' });
    try {
      await service.archiveOrDeleteTemplate(session, request.params.spaceId, request.params.templateId, request.body.permanent);
      return reply.header('Cache-Control', 'no-store').code(204).send();
    } catch (error) {
      if (error instanceof ExpeditionTemplateNotFoundError) return reply.header('Cache-Control', 'no-store').code(404).send({ error: 'expedition_template_not_found' });
      if (error instanceof ExpeditionTemplateInUseError) return reply.header('Cache-Control', 'no-store').code(409).send({ error: 'template_archived_in_use' });
      throw error;
    }
  });
  app.post<{ Params: { spaceId: string }; Body: LawExpeditionFromTemplate }>('/workspaces/:spaceId/expeditions/from-template', {
    schema: { params, body: { type: 'object', additionalProperties: false,
      required: ['processCnj', 'origin', 'priority', 'templateId'], properties: {
        processCnj: { type: 'string', minLength: 20, maxLength: 25 }, origin: { type: 'string', minLength: 1, maxLength: 120 },
        priority: { type: 'string', enum: ['low', 'medium', 'high', 'urgent', 'critical'] },
        determinationTitle: { type: 'string', minLength: 1, maxLength: 500 }, templateId: { type: 'string', format: 'uuid' },
        templateVersion: { type: 'integer', minimum: 1 },
        document: { type: 'object', additionalProperties: false, required: ['type'], properties: {
          type: { type: 'string', minLength: 1, maxLength: 80 }, number: { type: 'string', minLength: 1, maxLength: 60 },
          recipient: { type: 'string', minLength: 1, maxLength: 200 }, originSector: { type: 'string', minLength: 1, maxLength: 80 },
          fulfillmentSector: { type: 'string', minLength: 1, maxLength: 80 }, plannedSendDate: { type: 'string', minLength: 10, maxLength: 10 },
        } },
        includedPositions: { type: 'array', maxItems: 100, items: { type: 'integer', minimum: 1, maximum: 100 } },
        answers: { type: 'array', maxItems: 20, items: { type: 'boolean' } },
        // Sem dueInDays nem assigneeSubjects: prazo, pontuação, prioridade mínima e regra pertencem ao modelo de tarefa.
        allocationModes: { type: 'array', minItems: 1, maxItems: 100,
          items: { type: ['string', 'null'], enum: ['rule', 'lottery', 'self_claim', null] } },
      } } },
  }, async (request, reply) => {
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    const authorization = await app.authorizationService.resolve(session);
    if (!authorization || !mayCreate(authorization, [])) return reply.header('Cache-Control', 'no-store').code(403).send({ error: 'permission_denied' });
    try {
      const result = await service.createFromTemplate(session, authorization.role, request.params.spaceId, request.body);
      return reply.header('Cache-Control', 'no-store').code(201).send(result);
    } catch (error) {
      if (error instanceof ExpeditionTemplateChangedError) return reply.header('Cache-Control', 'no-store').code(409).send({ error: 'template_changed' });
      if (error instanceof ExpeditionTemplateNotFoundError) return reply.header('Cache-Control', 'no-store').code(404).send({ error: 'expedition_template_not_found' });
      if (error instanceof ExpeditionProcessNotFoundError) return reply.header('Cache-Control', 'no-store').code(404).send({ error: 'process_not_found' });
      if (error instanceof ExpeditionAssigneeNotFoundError) return reply.header('Cache-Control', 'no-store').code(422).send({ error: 'invalid_assignee' });
      if (error instanceof ExpeditionCatalogConflictError) return reply.header('Cache-Control', 'no-store').code(409).send({ error: 'expedition_catalog_conflict', reason: error.reason });
      if (error instanceof ExpeditionRuleLimitError) return reply.header('Cache-Control', 'no-store').code(409).send({ error: 'hierarchy_rule_limit' });
      if (error instanceof TypeError) return reply.header('Cache-Control', 'no-store').code(422).send({ error: 'invalid_expedition' });
      throw error;
    }
  });
  app.post<{ Params: { spaceId: string }; Body: LawStandaloneTaskRegistration }>('/workspaces/:spaceId/standalone-tasks', {
    schema: { params, body: lawStandaloneTaskRegistrationSchema },
  }, async (request, reply) => {
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    const authorization = await app.authorizationService.resolve(session);
    if (!authorization || !mayCreate(authorization, [request.body.assigneeSubject])) return reply.header('Cache-Control', 'no-store').code(403).send({ error: 'permission_denied' });
    try { return reply.header('Cache-Control', 'no-store').code(201).send(await service.createStandaloneTask(session, authorization.role, request.params.spaceId, request.body)); }
    catch (error) {
      if (error instanceof ExpeditionWorkspaceNotFoundError) return reply.header('Cache-Control', 'no-store').code(404).send({ error: 'workspace_not_found' });
      if (error instanceof ExpeditionCatalogConflictError) return reply.header('Cache-Control', 'no-store').code(409).send({ error: 'expedition_catalog_unavailable' });
      if (error instanceof ExpeditionRuleLimitError) return reply.header('Cache-Control', 'no-store').code(409).send({ error: 'hierarchy_rule_limit' });
      if (error instanceof ExpeditionProcessNotFoundError) return reply.header('Cache-Control', 'no-store').code(404).send({ error: 'process_not_found' });
      if (error instanceof ExpeditionAssigneeNotFoundError) return reply.header('Cache-Control', 'no-store').code(422).send({ error: 'invalid_assignee' });
      if (error instanceof ExpeditionAssigneeRequiredError) return reply.header('Cache-Control', 'no-store').code(422).send({ error: 'assignee_required' });
      if (error instanceof ExpeditionCustomFieldError) return reply.header('Cache-Control', 'no-store').code(422).send({ error: 'invalid_custom_field' });
      if (error instanceof TypeError) return reply.header('Cache-Control', 'no-store').code(422).send({ error: 'invalid_standalone_task' });
      throw error;
    }
  });
  app.post<{ Params: { spaceId: string; expeditionId: string }; Body: { templateId: string } }>('/workspaces/:spaceId/expeditions/:expeditionId/migrate-template', {
    schema: { params: { type: 'object', additionalProperties: false, required: ['spaceId', 'expeditionId'], properties: {
      spaceId: { type: 'string', minLength: 1, maxLength: 64 }, expeditionId: { type: 'string', minLength: 1, maxLength: 64 },
    } }, body: { type: 'object', additionalProperties: false, required: ['templateId'], properties: { templateId: { type: 'string', format: 'uuid' } } } },
  }, async (request, reply) => {
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    const authorization = await app.authorizationService.resolve(session);
    if (!authorization || !hasLawPermission(authorization, 'work.update')) return reply.header('Cache-Control', 'no-store').code(403).send({ error: 'permission_denied' });
    try {
      await service.migrateExpedition(session, authorization.role, request.params.spaceId, request.params.expeditionId, request.body.templateId);
      return reply.header('Cache-Control', 'no-store').code(204).send();
    } catch (error) {
      if (error instanceof ExpeditionTemplateNotFoundError) return reply.header('Cache-Control', 'no-store').code(404).send({ error: 'expedition_template_not_found' });
      if (error instanceof ExpeditionAssigneeNotFoundError) return reply.header('Cache-Control', 'no-store').code(422).send({ error: 'invalid_assignee' });
      if (error instanceof ExpeditionItemNotFoundError) return reply.header('Cache-Control', 'no-store').code(404).send({ error: 'work_item_not_found' });
      if (error instanceof ExpeditionClosedError) return reply.header('Cache-Control', 'no-store').code(409).send({ error: 'work_item_closed' });
      if (error instanceof ExpeditionCatalogConflictError) return reply.header('Cache-Control', 'no-store').code(409).send({ error: 'expedition_catalog_unavailable' });
      if (error instanceof ExpeditionRuleLimitError) return reply.header('Cache-Control', 'no-store').code(409).send({ error: 'hierarchy_rule_limit' });
      throw error;
    }
  });
  app.post<{ Params: { spaceId: string }; Body: LawExpeditionRegistration }>('/workspaces/:spaceId/expeditions', {
    schema: { params, body: lawExpeditionRegistrationSchema, response: { 201: lawExpeditionSchema } },
  }, async (request, reply) => {
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    const authorization = await app.authorizationService.resolve(session);
    if (!authorization || !mayCreate(authorization, request.body.tasks.map((task) => task.assigneeSubject))) return reply.header('Cache-Control', 'no-store').code(403).send({ error: 'permission_denied' });
    try {
      const result = await service.create(session, authorization.role, request.params.spaceId, request.body);
      return reply.header('Cache-Control', 'no-store').code(201).send(result);
    } catch (error) {
      if (error instanceof ExpeditionWorkspaceNotFoundError) return reply.header('Cache-Control', 'no-store').code(404).send({ error: 'workspace_not_found' });
      if (error instanceof ExpeditionCatalogConflictError) return reply.header('Cache-Control', 'no-store').code(409).send({ error: 'expedition_catalog_unavailable' });
      if (error instanceof ExpeditionRuleLimitError) return reply.header('Cache-Control', 'no-store').code(409).send({ error: 'hierarchy_rule_limit' });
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
  app.get<{ Params: { spaceId: string; workItemId: string } }>('/workspaces/:spaceId/work-items/:workItemId/stage-history', {
    schema: { params: { type: 'object', additionalProperties: false, required: ['spaceId', 'workItemId'], properties: {
      spaceId: { type: 'string', minLength: 1, maxLength: 64 }, workItemId: { type: 'string', minLength: 1, maxLength: 64 },
    } }, response: { 200: { type: 'array', items: { type: 'object', additionalProperties: false,
      required: ['fromStage', 'toStage', 'actorSubject', 'occurredAt', 'reason'], properties: {
        reason: { type: ['string', 'null'], maxLength: 500 },
        fromStage: { type: 'string', minLength: 1, maxLength: 80 }, toStage: { type: 'string', minLength: 1, maxLength: 80 },
        actorSubject: { type: 'string', minLength: 1, maxLength: 255 }, occurredAt: { type: 'string', format: 'date-time' },
      } } } } },
  }, async (request, reply) => {
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    const authorization = await app.authorizationService.resolve(session);
    if (!authorization || !hasLawPermission(authorization, 'work.read')) return reply.header('Cache-Control', 'no-store').code(403).send({ error: 'permission_denied' });
    const history = await service.taskStageHistory(session, authorization.role, request.params.spaceId, request.params.workItemId);
    if (!history) return reply.header('Cache-Control', 'no-store').code(404).send({ error: 'work_item_not_found' });
    return reply.header('Cache-Control', 'no-store').send(history);
  });
  app.patch<{ Params: { spaceId: string; workItemId: string }; Body: { stage: string; signature?: LawSignatureChoice; customFieldValues?: { fieldId: string; value: unknown }[] } }>('/workspaces/:spaceId/work-items/:workItemId/stage', {
    schema: { params: { type: 'object', additionalProperties: false, required: ['spaceId', 'workItemId'], properties: {
      spaceId: { type: 'string', minLength: 1, maxLength: 64 }, workItemId: { type: 'string', minLength: 1, maxLength: 64 },
    } }, body: { type: 'object', additionalProperties: false, required: ['stage'], properties: {
      stage: { type: 'string', minLength: 1, maxLength: 80 }, signature: lawSignatureChoiceSchema,
      customFieldValues: { type: 'array', maxItems: 50, items: { type: 'object', additionalProperties: false, required: ['fieldId', 'value'],
        properties: { fieldId: { type: 'string', minLength: 1, maxLength: 64 }, value: {} } } },
    } } },
  }, async (request, reply) => {
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    const authorization = await app.authorizationService.resolve(session);
    if (!authorization || !hasLawPermission(authorization, 'work.update')) return reply.header('Cache-Control', 'no-store').code(403).send({ error: 'permission_denied' });
    try { await service.transitionTask(session, authorization.role, request.params.spaceId, request.params.workItemId, request.body.stage,
      Boolean(authorization.policies.assignment_changes_enabled), request.body.signature, request.body.customFieldValues); return reply.header('Cache-Control', 'no-store').code(204).send(); }
    catch (error) {
      if (error instanceof ExpeditionCustomFieldError) return reply.header('Cache-Control', 'no-store').code(422).send({ error: 'invalid_custom_field' });
      if (error instanceof ExpeditionItemNotFoundError) return reply.header('Cache-Control', 'no-store').code(404).send({ error: 'work_item_not_found' });
      if (error instanceof ExpeditionInvalidStateError) return reply.header('Cache-Control', 'no-store').code(409).send({ error: 'invalid_stage_transition' });
      const refusal = signatureRefusals.find(([type]) => error instanceof type);
      if (refusal) return reply.header('Cache-Control', 'no-store').code(409).send({ error: refusal[1] });
      throw error;
    }
  });

  app.post<{ Params: { spaceId: string; signatureId: string } }>('/workspaces/:spaceId/signatures/:signatureId/completion', {
    schema: { params: { type: 'object', additionalProperties: false, required: ['spaceId', 'signatureId'], properties: {
      spaceId: { type: 'string', minLength: 1, maxLength: 64 }, signatureId: { type: 'string', minLength: 1, maxLength: 64 },
    } } },
  }, async (request, reply) => {
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    const authorization = await app.authorizationService.resolve(session);
    reply.header('Cache-Control', 'no-store');
    if (!authorization || !hasLawPermission(authorization, 'work.update')) return reply.code(403).send({ error: 'permission_denied' });
    try {
      await service.completeSignature(session, authorization.role, request.params.spaceId, request.params.signatureId);
      return reply.code(204).send();
    } catch (error) {
      if (error instanceof SignatureNotFoundError || error instanceof ExpeditionItemNotFoundError) {
        return reply.code(404).send({ error: 'signature_not_found' });
      }
      if (error instanceof SignatureClosedError) return reply.code(409).send({ error: 'signature_closed' });
      if (error instanceof SignerNoLongerEligibleError) return reply.code(403).send({ error: 'signer_not_eligible' });
      throw error;
    }
  });

  const itemParams = { type: 'object', additionalProperties: false, required: ['spaceId', 'workItemId'], properties: {
    spaceId: { type: 'string', minLength: 1, maxLength: 64 }, workItemId: { type: 'string', minLength: 1, maxLength: 64 },
  } } as const;
  const expeditionParams = { type: 'object', additionalProperties: false, required: ['spaceId', 'expeditionId'], properties: {
    spaceId: { type: 'string', minLength: 1, maxLength: 64 }, expeditionId: { type: 'string', minLength: 1, maxLength: 64 },
  } } as const;
  type ItemParams = { spaceId: string; workItemId: string };
  const correct = async (request: FastifyRequest, reply: FastifyReply,
    action: (session: LawSession, authorization: AuthorizationSnapshot) => Promise<void>) => {
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    const authorization = await app.authorizationService.resolve(session);
    reply.header('Cache-Control', 'no-store');
    if (!authorization || !hasLawPermission(authorization, 'work.update')) return reply.code(403).send({ error: 'permission_denied' });
    try {
      await action(session, authorization);
      return reply.code(204).send();
    } catch (error) {
      if (error instanceof ExpeditionChangeNotAllowedError) return reply.code(403).send({ error: 'permission_denied' });
      if (error instanceof ExpeditionItemNotFoundError) return reply.code(404).send({ error: 'work_item_not_found' });
      if (error instanceof ExpeditionClosedError) return reply.code(409).send({ error: 'work_item_closed' });
      if (error instanceof ExpeditionInvalidStateError) return reply.code(409).send({ error: 'invalid_stage_transition' });
      if (error instanceof TypeError) return reply.code(422).send({ error: 'invalid_change' });
      throw error;
    }
  };
  app.post<{ Params: ItemParams; Body: LawCancellation }>('/workspaces/:spaceId/work-items/:workItemId/cancellation',
    { schema: { params: itemParams, body: lawCancellationSchema } },
    (request, reply) => correct(request, reply, (session, authorization) => service.cancel(session, authorization.role,
      request.params.spaceId, request.params.workItemId, request.body.reason, hasLawPermission(authorization, 'work.assign'))));
  app.post<{ Params: { spaceId: string; expeditionId: string }; Body: LawExpeditionTaskAddition }>(
    '/workspaces/:spaceId/expeditions/:expeditionId/tasks', { schema: { params: expeditionParams, body: lawExpeditionTaskAdditionSchema } },
    async (request, reply) => {
      const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
      const authorization = await app.authorizationService.resolve(session);
      reply.header('Cache-Control', 'no-store');
      if (!authorization || !mayCreate(authorization, [request.body.assigneeSubject])) return reply.code(403).send({ error: 'permission_denied' });
      try {
        return reply.code(201).send(await service.addTask(session, authorization.role,
          request.params.spaceId, request.params.expeditionId, request.body));
      } catch (error) {
        if (error instanceof ExpeditionItemNotFoundError) return reply.code(404).send({ error: 'work_item_not_found' });
        if (error instanceof ExpeditionClosedError) return reply.code(409).send({ error: 'work_item_closed' });
        if (error instanceof ExpeditionAssigneeNotFoundError) return reply.code(422).send({ error: 'invalid_assignee' });
        if (error instanceof ExpeditionCatalogConflictError) return reply.code(409).send({ error: 'expedition_catalog_unavailable' });
        if (error instanceof ExpeditionRuleLimitError) return reply.code(409).send({ error: 'hierarchy_rule_limit' });
        if (error instanceof TypeError) return reply.code(422).send({ error: 'invalid_change' });
        throw error;
      }
    });
  app.post<{ Params: ItemParams }>('/workspaces/:spaceId/work-items/:workItemId/conclusion',
    { schema: { params: itemParams } },
    (request, reply) => correct(request, reply, (session, authorization) => service.conclude(session, authorization.role,
      request.params.spaceId, request.params.workItemId, hasLawPermission(authorization, 'work.assign'))));
  app.patch<{ Params: ItemParams; Body: LawWorkTaskUpdate }>('/workspaces/:spaceId/work-items/:workItemId',
    { schema: { params: itemParams, body: lawWorkTaskUpdateSchema } },
    (request, reply) => correct(request, reply, (session, authorization) => service.updateTask(session, authorization.role,
      request.params.spaceId, request.params.workItemId, request.body)));
  app.patch<{ Params: { spaceId: string; expeditionId: string }; Body: LawExpeditionUpdate }>('/workspaces/:spaceId/expeditions/:expeditionId',
    { schema: { params: expeditionParams, body: lawExpeditionUpdateSchema } },
    (request, reply) => correct(request, reply, (session, authorization) => service.updateExpedition(session, authorization.role,
      request.params.spaceId, request.params.expeditionId, request.body)));
}
