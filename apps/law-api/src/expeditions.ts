import { adjustToBusinessDay, doubledBy, loadCalendarFor, processRunsInRecess, processTermDoubling, recountProcessDeadlines, termDays } from './unit-calendar.js';
import { concreteRule, countDeadline, deadlineCalendar, DEFAULT_DEADLINE_RULE, DeadlineEngine, type DeadlineRule, type TaskDeadlineRule } from './deadline-engine.js';
import { processDeadlineRule } from './process-competence.js';
import { randomUUID } from 'node:crypto';
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { expeditionWorkspacePreset, type LawAllocationDraw, type LawAllocationCreationMode, type LawAllocationOrigin, type LawExpedition, type LawExpeditionDocument, type LawExpeditionFromTemplate, type LawExpeditionMovementInput, type LawExpeditionRegistration, type LawExpeditionTemplate, type LawExpeditionTemplateRegistration, type LawStandaloneTaskRegistration, type ExpeditionPriority, type LawExpeditionTaskAddition, type LawExpeditionUpdate, type LawWorkTaskUpdate, LAW_SIGNATURE_STAGE } from '@fokus/contracts';
import type { LawSession } from '@fokus/auth';
import { resolveRuleAssignee } from './allocation-rules.js';
import { nextTaskCode, withTaskCode } from './task-code.js';
import { TaskModelService, effectivePriority, resolveModelAssignee, type TaskModel, type TaskModelRuleInput, type TaskPriority } from './task-models.js';
import { modelOfTemplateTask, withCurrentModel } from './template-task-models.js';
import { INITIAL_MODEL_TASK_CODE, isTaskKindCode } from './work-item-kinds.js';
import { claimOnExecution, drawLottery, writeAssignee } from './allocation.js';
import { confirmExecutor, executors, hasExecuted, idleTasks } from './expedition-executor.js';
import { formatCnjNumber, ProcessService } from './processes.js';
import { SectorMoveService } from './sector-moves.js';
import { dropOriginMovement, originMovement, readOriginMovement, saveOriginMovement } from './expedition-movements.js';
import { canReadProcessInScope, processVisibilitySql, type LawRole } from './authorization.js';
import { isValidCnjNumber, templateCondition, templateQuestion, type LawDoubledTerm, type LawExpeditionCondition, type LawExpeditionConditionInput, type LawExpeditionTemplatePriority, type LawTemplateQuestionInput } from '@fokus/contracts';
import { chosenOptions, conditionsOf, currentStep, insertPlan, lockingStep, plannedTasks, readAnswers, readPlan, readQuestions, readSequence, resolvedTasks, saveAnswers, type ExpeditionScope, type PlannedTask } from './expedition-sequence.js';
import { normalizeRegisteredTaskPoints } from './production-score.js';
import { retryingDeadlock } from './deadlock-retry.js';
import { recordStage } from './stage-history.js';
import { sectorAssignee } from './sector-distribution.js';
import { isSignatureTask, syncSignatureTask } from './signature-tasks.js';
import { withdrawSignature, assertStillSigner } from './signatures.js';
import { ExpeditionWorkspaceNotFoundError, ExpeditionCatalogConflictError, ExpeditionAssigneeRequiredError, ExpeditionProcessNotFoundError, ExpeditionAssigneeNotFoundError, ExpeditionInvalidStateError, ExpeditionAnswerLockedError, ExpeditionRuleLimitError, ExpeditionTemplateChangedError, ExpeditionItemNotFoundError, ExpeditionTemplateNotFoundError, ExpeditionTemplateInUseError, ExpeditionClosedError, ExpeditionChangeNotAllowedError, SignatureRequiredError, SignatureNotFoundError, SignatureClosedError } from './expedition-errors.js';
import { recordAudit } from './audit-log.js';
import { decideControlReview, type ControlReviewAnswer } from './control-reviews.js';
import { enterControlList, type ControlEntryAnswer } from './control-entries.js';
import { cancelNumbers, issuedNumbers, issueNumber, itemKey } from './document-numbers.js';
export * from './expedition-errors.js';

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
  priority: ExpeditionPriority; confidentialityLevel: number; createdAt: Date | string; sourceTemplateId: string | null; sourceVersion: number | null;
};

/** Dados que o modelo de tarefa impõe a cada tarefa da expedição: piso de prioridade, pontuação e regras de alocação. */
type ModelTaskTerms = { priority: TaskPriority; points: number; rules: readonly TaskModelRuleInput[];
  modelId: string; version: number; daysPerLevel: number; hasStages: boolean; sectorId: string | null; signature: boolean;
  /** Origem da contagem do prazo, pela regra do modelo de tarefa (REI-841). */
  deadline: { rule: DeadlineRule; startedAt: Date; days: number;
    /** De quem é o prazo, que diz se ele dobra neste processo. `days` é sempre o prazo simples. */
    defense?: boolean; publicTerm?: boolean } };

/** O que a tarefa leva do modelo de tarefa que segue; sem modelo em uso, nada. */
function termsOf(model: TaskModel | undefined, priority: TaskPriority, startedAt: Date, days: number, ofProcess: DeadlineRule, template: LawExpeditionTemplatePriority = {}): ModelTaskTerms | undefined {
  const current = model?.versions.find((version) => version.number === model.currentVersion);
  // O piso e a subida por atraso são da expedição. O modelo de tarefa só os dá quando o de expedição não diz (REI-662).
  return model && current ? { priority: effectivePriority(priority, template.minimumPriority ?? current.minimumPriority), points: current.points, rules: current.rules,
    modelId: model.id, version: current.number, daysPerLevel: template.overdueDaysPerLevel ?? current.overdueDaysPerLevel, hasStages: current.stages.length > 0, sectorId: current.sectorId, signature: current.isSignature,
    deadline: { rule: concreteRule(current.deadlineRule, ofProcess), startedAt, days, defense: current.defenseTerm, publicTerm: current.publicTerm } } : undefined;
}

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


export type TemplateTask = { title: string; dueInDays: number; taskModelId?: string; deadlineRule?: TaskDeadlineRule; defenseTerm?: boolean; publicTerm?: boolean; entry?: 'always' | 'optional' | 'conditional'; question?: number; position?: number;
  startsWithPrevious?: boolean; conditions?: readonly LawExpeditionConditionInput[] };

type ExpeditionTemplateSource = { templateId: string; version: number; tasks: readonly TemplateTask[];
  /** Todas as tarefas que entram; as do primeiro passo são as de `tasks`. */
  plan: readonly PlannedTask[]; answers: readonly number[] };

/** Regras de um modelo de expedição antes de gravar (usadas também pela carga inicial, REI-693). Lança TypeError. */
export function validateExpeditionTemplateInput(input: LawExpeditionTemplateRegistration): void {
  if (!input.name.trim() || input.name.trim() !== input.name || input.name.length > 160 || input.tasks.length < 1 || input.tasks.length > 100
    || input.tasks.some((task) => !task.title.trim() || task.title.trim() !== task.title || task.title.length > 500
      || !Number.isInteger(task.dueInDays) || task.dueInDays < 1 || task.dueInDays > 3650)) {
    throw new TypeError('Invalid expedition template.');
  }
  const questions = (input.questions ?? []).map(templateQuestion);
  const clean = (text: string, limit: number) => Boolean(text.trim()) && text.trim() === text && text.length <= limit;
  const distinct = (texts: readonly string[]) => new Set(texts.map((text) => text.toLowerCase())).size === texts.length;
  if (questions.length > 20 || !questions.every(({ text, options }) => clean(text, 200) && options.length >= 2 && options.length <= 10
    && options.every((option) => clean(option, 80)) && distinct(options)) || !distinct(questions.map(({ text }) => text))) throw new TypeError('Invalid expedition template questions.');
  if (input.overdueDaysPerLevel !== undefined && (!Number.isInteger(input.overdueDaysPerLevel) || input.overdueDaysPerLevel < 1 || input.overdueDaysPerLevel > 90)) throw new TypeError('Invalid escalation.');
  for (const task of input.tasks) {
    const entry = task.entry ?? 'always';
    if (entry === 'conditional') {
      const conditions = conditionsOf(task);
      if (conditions.length < 1 || conditions.length > 6) throw new TypeError('A conditional task needs from one to six conditions.');
      conditions.forEach((condition, index) => {
        if (!Number.isInteger(condition.question) || condition.question < 1 || condition.question > questions.length
          || !Number.isInteger(condition.option) || condition.option < 1 || condition.option > questions[condition.question - 1]!.options.length
          || (index === 0 ? condition.join !== undefined : condition.join !== 'and' && condition.join !== 'or')) {
          throw new TypeError('A conditional task needs valid conditions on the template questions.');
        }
      });
    } else if (task.question !== undefined || task.conditions !== undefined) throw new TypeError('Only a conditional task depends on a question.');
  }
  if (!input.tasks.some((task) => (task.entry ?? 'always') === 'always')) throw new TypeError('A template needs at least one task that always enters.');
}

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

/** Expedição aberta pelo próprio sistema: o setor que a recebe e o que se grava junto com ela. O prazo vem pronto e não é adiado. */
type SystemOpening = { sectorId: string; within: (connection: PoolConnection, expeditionId: string, taskIds: readonly string[]) => Promise<void> };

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
    lotteryFallback = false, movement?: LawExpeditionMovementInput): Promise<LawExpedition> {
    try {
      return await this.createOnce(session, role, spaceId, input, source, document, modelTerms, lotteryFallback, undefined, movement);
    } catch (error) {
      // Tipo, estado ou regra do catálogo inicial que sumiu da unidade é recriado (a operação é idempotente) e a criação tenta de novo uma vez.
      if (!(error instanceof ExpeditionCatalogConflictError) || !error.repairable) throw error;
      await this.initializeCatalog(session, spaceId);
      return await this.createOnce(session, role, spaceId, input, source, document, modelTerms, lotteryFallback, undefined, movement);
    }
  }

  /** Expedição que o sistema abre sozinho, com acesso a qualquer processo da unidade: a tarefa vai para quem o setor indicar e possa abri-lo. */
  async openBySystem(session: LawSession, spaceId: string, input: LawExpeditionRegistration, sectorId: string, within: SystemOpening['within']): Promise<void> {
    const open = () => retryingDeadlock(() => this.createOnce(session, 'lead', spaceId, input, undefined, undefined, [], false, { sectorId, within }));
    try { await open(); } catch (error) {
      if (!(error instanceof ExpeditionCatalogConflictError) || !error.repairable) throw error;
      await this.initializeCatalog(session, spaceId);
      await open();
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
  private async businessDue(db: Pick<Pool, 'execute'> | Pick<PoolConnection, 'execute'>, session: LawSession, dueAt: Date, runsInRecess: boolean): Promise<Date> {
    const calendar = await loadCalendarFor(db, { organizationId: session.tenant.organizationId, unitId: session.tenant.unitId }, [dueAt]);
    return adjustToBusinessDay(runsInRecess ? calendar.withoutRecess() : calendar, dueAt);
  }

  private async createOnce(session: LawSession, role: LawRole, spaceId: string, input: LawExpeditionRegistration,
    source?: ExpeditionTemplateSource, document?: LawExpeditionDocument, modelTerms: readonly (ModelTaskTerms | undefined)[] = [],
    lotteryFallback = false, system?: SystemOpening, movement?: LawExpeditionMovementInput): Promise<LawExpedition> {
    if (document) validateDocument(document);
    if (!isValidCnjNumber(input.processCnj) || input.origin.trim() !== input.origin || !input.origin.trim()
      || input.origin.length > 120 || input.determinationTitle.trim() !== input.determinationTitle
      || input.tasks.some((task) => task.title.trim() !== task.title || task.title.length > 500
        || !Number.isFinite(Date.parse(task.dueAt)))) throw new TypeError('Invalid expedition registration.');
    const process = await this.findOrRegisterProcess(session, role, input.processCnj);
    if (!process || !await canReadProcessInScope(this.pool, process, session, role)) throw new ExpeditionProcessNotFoundError();
    const linked = movement ? await originMovement(this.pool, session.tenant, process.processId, input.origin, movement) : null;

    const expeditionId = randomUUID();
    // Com modelo de tarefa, o prazo é contado pela regra dele, como na tarefa avulsa; sem modelo, a data pedida só vai ao próximo dia útil.
    const engine = new DeadlineEngine(this.pool);
    const runsInRecess = await processRunsInRecess(this.pool, session.tenant, process.processId);
    const doubling = await processTermDoubling(this.pool, session.tenant, process.processId);
    // Tarefa de modelo de expedição sem modelo de tarefa: os dias do modelo, contados corridos do mesmo início.
    const deadlines = input.tasks.map((task, index): ModelTaskTerms['deadline'] | undefined => {
      const days = source?.tasks[index]?.dueInDays;
      return modelTerms[index]?.deadline ?? (days === undefined ? undefined : { startedAt: new Date(Date.parse(task.dueAt) - days * DAY_MS), days, rule: DEFAULT_DEADLINE_RULE });
    });
    const taskDues = await Promise.all(input.tasks.map((task, index) => {
      const deadline = deadlines[index];
      return deadline ? engine.count(session.tenant, deadline.startedAt, termDays(deadline.days, doubledBy(deadline, doubling)), deadline.rule, runsInRecess) : system ? new Date(task.dueAt) : this.businessDue(this.pool, session, new Date(task.dueAt), runsInRecess);
    }));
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
      const taskCount = source?.plan.length ?? input.tasks.length;
      if (taskLimits && (taskCount < Number(taskLimits.minChildren)
        || (taskLimits.maxChildren !== null && taskCount > Number(taskLimits.maxChildren)))) {
        throw new ExpeditionRuleLimitError();
      }

      const allocations: Allocation[] = [];

      const itemBase = [session.tenant.organizationId, session.tenant.unitId, spaceId] as const;
      await connection.execute(`INSERT INTO law_work_items
        (organization_id, unit_id, space_id, work_item_id, item_type_id, workflow_id, state_id, title, process_id,
         source_template_id, source_template_version, origin, priority, confidentiality_level, deadline_started_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [
        ...itemBase, expeditionId, expeditionType.id, expeditionType.workflowId, pending.id, input.determinationTitle,
        process.processId, source?.templateId ?? null, source?.version ?? null, input.origin, input.priority, process.confidentialityLevel,
        // O início da expedição fica nela: o da tarefa some quando alguém troca o prazo à mão.
        modelTerms.find((terms) => terms?.deadline)?.deadline?.startedAt ?? null,
      ]);
      const taskIds: string[] = [];
      for (const [index, task] of input.tasks.entries()) {
        const id = randomUUID(); taskIds.push(id);
        const taskTitle = `${await nextTaskCode(connection, session.tenant.organizationId, session.tenant.unitId)} - ${task.title}`;
        // Allocated one at a time, so that a rule by role counts the tasks already created here.
        // A regra do modelo de tarefa vale quando ninguém foi nomeado e nenhum modo foi escolhido: a primeira que servir define o único responsável.
        const terms = modelTerms[index];
        const allocation = await this.allocate(connection, session, spaceId, taskType.id, process, { ...task, lotteryFallback, ...(system ? await this.fromSector(connection, session, spaceId, system.sectorId, process)
          : task.assigneeSubject || task.allocation ? {} : await this.indicated(connection, session, spaceId, terms, input.origin, process)) });
        allocations[index] = allocation;
        await connection.execute(`INSERT INTO law_work_items
          (organization_id, unit_id, space_id, work_item_id, item_type_id, workflow_id, state_id, parent_item_id, parent_item_type_id,
           hierarchy_rule_id, title, confidentiality_level, assignee_issuer, assignee_subject, assignment_origin, assignment_pending, due_at${terms ? ', priority' : ''})
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?${terms ? ', ?' : ''})`, [
          ...itemBase, id, taskType.id, taskType.workflowId, pending.id, expeditionId, expeditionType.id, taskRule, taskTitle,
          process.confidentialityLevel, allocation.subject && session.issuer, allocation.subject, allocation.origin, awaitsConfirmation(allocation), taskDues[index]!,
          ...(terms ? [terms.priority] : []),
        ]);
        if (terms) await this.followModel(connection, session, spaceId, id, terms);
        else if (deadlines[index]) await this.saveDeadline(connection, session, spaceId, id, deadlines[index]);
        const sourceTask = source?.tasks[taskIds.length - 1];
        if (source && sourceTask) await connection.execute(`INSERT INTO law_expedition_task_snapshots
          (organization_id, unit_id, space_id, expedition_id, task_id, template_id, template_version_number,
           template_position, title, due_in_days, due_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [...itemBase, expeditionId, id, source.templateId,
          source.version, sourceTask.position ?? taskIds.length, task.title, sourceTask.dueInDays, taskDues[index]!]);
      }
      if (source) {
        const planScope: ExpeditionScope = [...itemBase, expeditionId];
        await insertPlan(connection, planScope, source.plan, new Map(source.tasks.map((task, index) => [task.position ?? index + 1, taskIds[index]!])));
        await saveAnswers(connection, planScope, source.answers);
      }
      if (document) await connection.execute(`INSERT INTO law_expedition_documents
        (organization_id, unit_id, space_id, expedition_id, document_type, document_number, recipient, origin_sector,
         fulfillment_sector, planned_send_date) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [...itemBase, expeditionId,
        document.type, document.number ?? null, document.recipient ?? null, document.originSector ?? null,
        document.fulfillmentSector ?? null, document.plannedSendDate ?? null]);
      if (linked) await saveOriginMovement(connection, [...itemBase, expeditionId], process.processId, linked);
      await this.audit(connection, session, 'work.expedition.created', 'work_item', expeditionId, {
        ...(linked ? { movementKey: linked.key } : {}),
        ...(document ? { documentType: document.type } : {}),
        processId: process.processId, origin: input.origin, priority: input.priority, taskIds,
        allocations: allocations.map((allocation, index) => ({ taskId: taskIds[index], assigneeSubject: allocation.subject,
          origin: allocation.origin, ...(allocation.draw ? { draw: allocation.draw } : {}) })),
        ...(source ? { templateId: source.templateId, templateVersion: source.version } : {}),
        ...(modelTerms.some(Boolean) ? { taskModelTerms: taskIds.map((taskId, index) => modelTerms[index]
          ? { taskId, priority: modelTerms[index]!.priority, points: modelTerms[index]!.points } : { taskId }) } : {}),
      });
      await system?.within(connection, expeditionId, taskIds);
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally { connection.release(); }
    // Expedição nascida de modelo (de expedição ou de tarefa) cujo ato está na lista da unidade leva o processo ao setor desse ato (REI-932).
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
        (organization_id, unit_id, space_id, template_id, name, current_version_number, suggestion_key)
        VALUES (?, ?, ?, ?, ?, 1, ?)`, [session.tenant.organizationId, session.tenant.unitId, spaceId, templateId, input.name, input.suggestion ?? null]);
      await this.insertTemplateVersion(connection, session, spaceId, templateId, 1, input.tasks, input.questions ?? [], input);
      await this.closeDraft(connection, session, spaceId, input.draftId);
      await this.audit(connection, session, 'work.expedition_template.published', 'expedition_template', templateId,
        { version: 1, taskCount: input.tasks.length, ...(input.suggestion ? { suggestion: input.suggestion } : {}) });
      await connection.commit();
    } catch (error) { await connection.rollback(); throw error; }
    finally { connection.release(); }
    const result = await this.getTemplate(session, spaceId, templateId);
    if (!result) throw new Error('Created expedition template could not be read back.');
    return result;
  }

  async publishTemplateVersion(session: LawSession, spaceId: string, templateId: string,
    input: LawExpeditionTemplateRegistration['tasks'], questions: readonly LawTemplateQuestionInput[] = [],
    extra: LawExpeditionTemplatePriority & { draftId?: string; name?: string } = {}): Promise<LawExpeditionTemplate> {
    this.validateTemplateInput({ ...extra, name: extra.name ?? 'version', tasks: input, questions });
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      // Mesma trava do arquivamento do modelo de tarefa: sem ela, a versão nova poderia nascer apontando para um modelo recém-arquivado.
      await this.requireActiveSpace(connection, session, spaceId);
      const [templates] = await connection.execute<Array<RowDataPacket & { status: 'active' | 'archived'; version: number }>>(`SELECT status,
        current_version_number AS version FROM law_expedition_templates WHERE organization_id = ? AND unit_id = ? AND space_id = ?
          AND template_id = ? LIMIT 1 FOR UPDATE`, [session.tenant.organizationId, session.tenant.unitId, spaceId, templateId]);
      const template = templates[0];
      if (!template || template.status !== 'active') throw new ExpeditionTemplateNotFoundError();
      const version = Number(template.version) + 1;
      await this.insertTemplateVersion(connection, session, spaceId, templateId, version, input, questions, extra);
      await this.closeDraft(connection, session, spaceId, extra.draftId);
      await connection.execute(`UPDATE law_expedition_templates SET current_version_number = ?, name = COALESCE(?, name)
        WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND template_id = ?`,
      [version, extra.name ?? null, session.tenant.organizationId, session.tenant.unitId, spaceId, templateId]);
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
    const models = await new TaskModelService(this.pool).list(session, spaceId);
    for (const row of rows) { const template = await this.getTemplate(session, spaceId, row.id, models); if (template) templates.push(template); }
    return templates;
  }

  async getTemplate(session: LawSession, spaceId: string, templateId: string, known?: readonly TaskModel[], db: Pick<Pool, 'execute'> | Pick<PoolConnection, 'execute'> = this.pool): Promise<LawExpeditionTemplate | null> {
    const models = known ?? await new TaskModelService(this.pool).list(session, spaceId, db);
    const [templates] = await db.execute<Array<RowDataPacket & {
      id: string; name: string; status: 'active' | 'archived'; currentVersion: number; suggestion: string | null;
    }>>(`SELECT template_id AS id, name, status, current_version_number AS currentVersion, suggestion_key AS suggestion
      FROM law_expedition_templates WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND template_id = ? LIMIT 1`,
    [session.tenant.organizationId, session.tenant.unitId, spaceId, templateId]);
    const row = templates[0];
    if (!row) return null;
    const [versions] = await db.execute<Array<RowDataPacket & { number: number; publishedAt: Date | string; minimumPriority: TaskPriority | null; overdueDaysPerLevel: number | null }>>(`SELECT version_number AS number, published_at AS publishedAt,
      minimum_priority AS minimumPriority, overdue_days_per_level AS overdueDaysPerLevel
      FROM law_expedition_template_versions WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND template_id = ?
      ORDER BY version_number`, [session.tenant.organizationId, session.tenant.unitId, spaceId, templateId]);
    const resultVersions: LawExpeditionTemplate['versions'][number][] = [];
    for (const version of versions) {
      const [tasks] = await db.execute<Array<RowDataPacket & { position: number; title: string; dueInDays: number;
        entry: 'always' | 'optional' | 'conditional'; question: number | null; taskModelId: string | null; startsWithPrevious: number }>>(`SELECT position, title,
        starts_with_previous AS startsWithPrevious,
        due_in_days AS dueInDays, entry_mode AS entry, question_position AS question, task_model_id AS taskModelId FROM law_expedition_template_version_tasks
          WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND template_id = ? AND version_number = ? ORDER BY position`,
      [session.tenant.organizationId, session.tenant.unitId, spaceId, templateId, version.number]);
      const questions = await readQuestions(db, [session.tenant.organizationId, session.tenant.unitId, spaceId], templateId, Number(version.number));
      const [conditionRows] = await db.execute<Array<RowDataPacket & { task: number; question: number; answer: 'yes' | 'no'; option: number | null; join: 'and' | 'or' | null }>>(
        `SELECT task_position AS task, question_position AS question, expected_answer AS answer, expected_option AS \`option\`, join_with AS \`join\`
         FROM law_expedition_template_task_conditions WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND template_id = ?
           AND version_number = ? ORDER BY task_position, position`, [session.tenant.organizationId, session.tenant.unitId, spaceId, templateId, version.number]);
      resultVersions.push({ number: Number(version.number), publishedAt: asIso(version.publishedAt), tasks: tasks.map((task) => {
        const own = conditionRows.filter((row) => Number(row.task) === Number(task.position));
        // Versões publicadas antes das condições múltiplas têm só a pergunta única, que vale com resposta sim.
        const conditions: LawExpeditionCondition[] = own.length
          ? own.map((row, index) => templateCondition({ question: Number(row.question), ...(row.option === null ? { answer: row.answer } : { option: Number(row.option) }),
            ...(index > 0 && row.join ? { join: row.join } : {}) } as LawExpeditionConditionInput))
          : task.entry === 'conditional' && task.question !== null ? [{ question: Number(task.question), option: 1 }] : [];
        const stored = { position: Number(task.position), title: task.title, dueInDays: Number(task.dueInDays), ...(task.taskModelId ? { taskModelId: task.taskModelId } : {}) };
        return { ...(Number(version.number) === Number(row.currentVersion) ? withCurrentModel(models, stored) : stored), entry: task.entry,
          ...(task.startsWithPrevious ? { startsWithPrevious: true } : {}),
          ...(task.question !== null ? { question: Number(task.question) } : {}), ...(conditions.length ? { conditions } : {}) };
      }), questions, ...(version.minimumPriority ? { minimumPriority: version.minimumPriority } : {}),
      ...(version.overdueDaysPerLevel ? { overdueDaysPerLevel: Number(version.overdueDaysPerLevel) } : {}) });
    }
    return { id: row.id, name: row.name, status: row.status, ...(row.suggestion ? { suggestion: row.suggestion } : {}), currentVersion: Number(row.currentVersion), versions: resultVersions };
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
        await connection.execute(`DELETE FROM law_act_templates WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND template_id = ?`,
          [session.tenant.organizationId, session.tenant.unitId, spaceId, templateId]);
        for (const table of ['law_expedition_template_question_options', 'law_expedition_template_drafts']) {
          await connection.execute(`DELETE FROM ${table} WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND template_id = ?`,
            [session.tenant.organizationId, session.tenant.unitId, spaceId, templateId]);
        }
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
    const answers = chosenOptions(questions, input.answers);
    const needsAnswers = version.tasks.some((task) => task.entry === 'conditional');
    if (needsAnswers && !input.answers) throw new TypeError('Answer every template question.');
    // The adjusted days belong to this expedition; the template version keeps its own.
    const ofProcess = await this.deadlineRuleOf(session, role, input.processCnj);
    const plan = plannedTasks(resolvedTasks(version.tasks, ofProcess).map((task, index) => ({ ...task, dueInDays: input.dueInDays?.[index] ?? task.dueInDays })), answers, included)
      .map((task) => ({ ...task, allocation: input.allocationModes?.[task.position - 1] ?? undefined }));
    // Só o primeiro passo nasce agora; os outros são liberados quando o anterior termina.
    const planned = plan.filter((task) => task.step === plan[0]!.step).map((task) => ({ ...task, index: task.position - 1 }));
    // The days count from the creation of the expedition, in calendar days.
    const created = new Date();
    const tasks = planned.map((task) => ({
      title: task.title, assigneeSubject: input.assigneeSubjects?.[task.index] ?? undefined,
      allocation: task.allocation,
      dueAt: new Date(created.getTime() + task.dueInDays * DAY_MS).toISOString(),
    }));
    // Cada tarefa leva do seu modelo de tarefa o piso de prioridade, a pontuação, as regras de alocação e a contagem do prazo.
    const models = await new TaskModelService(this.pool).list(session, spaceId);
    const modelTerms = planned.map((task) => termsOf(modelOfTemplateTask(models, task), input.priority, created, task.dueInDays, ofProcess, version));
    return this.create(session, role, spaceId, {
      processCnj: input.processCnj, origin: input.origin,
      priority: version.minimumPriority ? effectivePriority(input.priority, version.minimumPriority) : input.priority,
      // A determinação deixou de ser digitada: sem texto, o modelo de expedição dá o nome.
      determinationTitle: input.determinationTitle ?? template.name, tasks,
    }, { templateId: template.id, version: version.number, tasks: planned, plan, answers }, input.document, modelTerms, true, input.originMovement);
  }

  async createStandaloneTask(session: LawSession, role: LawRole, spaceId: string, input: LawStandaloneTaskRegistration): Promise<{
    id: string; expeditionId: null; processId: string; title: string; stage: string; assigneeSubject: string | null;
    dueAt: string; taskPoints: number;
  }> {
    // O modelo de tarefa dá a pontuação, o piso de prioridade, a regra de alocação e o prazo máximo; quem cria não os ajusta.
    let terms: ModelTaskTerms | undefined;
    let maximumDays = 0;
    let deadlineRule: DeadlineRule = DEFAULT_DEADLINE_RULE;
    let modelName = '';
    if (input.taskModelId) {
      const model = (await new TaskModelService(this.pool).list(session, spaceId)).find((candidate) => candidate.id === input.taskModelId && candidate.status === 'active');
      const current = model?.versions.find((candidate) => candidate.number === model.currentVersion);
      if (!model || !current) throw new TypeError('Unknown task model.');
      maximumDays = current.maximumDays;
      const ofProcess = await this.deadlineRuleOf(session, role, input.processCnj);
      deadlineRule = concreteRule(current.deadlineRule, ofProcess);
      modelName = model.name;
      terms = termsOf(model, 'medium', new Date(), current.maximumDays, ofProcess);
    }
    const requestedDue = standaloneDueAt(terms && input.dueAt === undefined && input.dueInDays === undefined ? { ...input, dueInDays: maximumDays } : input);
    if (terms && requestedDue && requestedDue.getTime() > Date.now() + maximumDays * DAY_MS + 60_000) throw new TypeError('Due date beyond the model maximum.');
    if (!isValidCnjNumber(input.processCnj) || (!terms && (!input.title || input.title.trim() !== input.title)) || !requestedDue) {
      throw new TypeError('Invalid standalone task.');
    }
    // O limite do modelo vale para o prazo pedido; o dia sem expediente só empurra o vencimento para o dia útil seguinte.
    // Prazo em dias (do modelo ou pedido) passa pelo motor de prazos com a regra do modelo (REI-841) e guarda a origem da
    // contagem, para ser recalculado quando a Agenda mudar. Prazo com data marcada só vai ao próximo dia em que o prazo corre.
    const countedDays = input.dueAt === undefined ? (input.dueInDays ?? (terms ? maximumDays : undefined)) : undefined;
    const deadlineStart = new Date();
    const deadlineOrigin = countedDays === undefined ? null : { rule: deadlineRule, startedAt: deadlineStart, days: countedDays, defense: Boolean(terms?.deadline.defense), publicTerm: Boolean(terms?.deadline.publicTerm) };
    const initialStage = input.stage ?? 'pending';
    // Waiting for a signature is reached by asking for it, so that the request exists.
    if (initialStage === LAW_SIGNATURE_STAGE) throw new TypeError('Unknown initial stage.');
    const process = await this.findOrRegisterProcess(session, role, input.processCnj);
    if (!process || !await canReadProcessInScope(this.pool, process, session, role)) throw new ExpeditionProcessNotFoundError();
    const runsInRecess = await processRunsInRecess(this.pool, session.tenant, process.processId);
    const dueAt = deadlineOrigin
      ? await new DeadlineEngine(this.pool).count(session.tenant, deadlineStart,
        termDays(deadlineOrigin.days, doubledBy(deadlineOrigin, await processTermDoubling(this.pool, session.tenant, process.processId))), deadlineOrigin.rule, runsInRecess)
      : await this.businessDue(this.pool, session, requestedDue, runsInRecess);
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
      const { modelSubject: fromModel, free } = input.assigneeSubject || input.allocation ? {} : await this.indicated(connection, session, spaceId, terms, '', process);
      // Alocação automática: regra do modelo; sem regra, a chefia cai na regra da unidade e depois no sorteio, e o servidor fica com a tarefa.
      let automatic: { assigneeSubject?: string; allocation?: 'lottery' } = {};
      // Setor sem ninguém presente, ou quem assina ausente (`free`): a tarefa espera alguém ser indicado, sem cair em quem a criou nem em sorteio.
      if (terms && !free && !input.assigneeSubject && !input.allocation && !fromModel) {
        if (role === 'server') automatic = { assigneeSubject: session.subject };
        else if (!await resolveRuleAssignee(connection, session, spaceId, type.id, process)) automatic = { allocation: 'lottery' };
      }
      const allocation = await this.allocate(connection, session, spaceId, type.id, process, { ...input, ...automatic, ...(fromModel ? { modelSubject: fromModel } : {}), ...(free ? { free } : {}) });
      // Toda tarefa leva o código da unidade no começo do nome (prefixo, data e hora, sequência); com modelo, o nome é o do modelo e não é digitado.
      // Tarefa avulsa sem modelo (caminho só da API) mantém o nome digitado.
      const title = terms ? `${await nextTaskCode(connection, session.tenant.organizationId, session.tenant.unitId)} - ${modelName}` : (input.title ?? '');
      // Tipo que exige responsável não aceita tarefa sem um: a regra e o sorteio precisam ter resolvido alguém. A autoatribuição
      // continua valendo para o tipo task do modelo inicial, que a usa desde a origem (REI-566).
      const selfClaimOfInitialModel = mode === 'self_claim' && type.code === INITIAL_MODEL_TASK_CODE;
      if (type.requiresAssignee && !allocation.subject && !selfClaimOfInitialModel && !free) throw new ExpeditionAssigneeRequiredError();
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
      if (deadlineOrigin) await this.saveDeadline(connection, session, spaceId, id, deadlineOrigin);
      if (terms) await this.track(connection, session, spaceId, id, terms);
      await connection.execute(`INSERT INTO law_work_item_production_values
        (organization_id, unit_id, space_id, work_item_id, task_points, complexity_level)
        VALUES (?, ?, ?, ?, ?, NULL)`, [
        session.tenant.organizationId, session.tenant.unitId, spaceId, id, taskPoints,
      ]);
      await this.audit(connection, session, 'work.task.created_standalone', 'work_item', id,
        { processId: process.processId, expeditionId: null, dueAt: dueAt.toISOString(), initialStage, itemTypeCode: type.code,
          ...(input.dueInDays === undefined ? {} : { dueInDays: input.dueInDays }),
          allowSelfClaimWhenAllocated, taskPoints, ...(terms ? { taskModelId: terms.modelId, taskModelVersion: terms.version } : {}),
          assigneeSubject: allocation.subject, allocationOrigin: allocation.origin, ...(allocation.draw ? { draw: allocation.draw } : {}) });
      await syncSignatureTask(connection, session, spaceId, id);
      await connection.commit();
      return { id, expeditionId: null, processId: process.processId, title, stage: initialStage,
        assigneeSubject: allocation.subject, dueAt: dueAt.toISOString(), taskPoints };
    } catch (error) { await connection.rollback(); throw error; }
    finally { connection.release(); }
  }

  async migrateExpedition(session: LawSession, role: LawRole, spaceId: string, expeditionId: string, templateId: string): Promise<void> {
    const models = await new TaskModelService(this.pool).list(session, spaceId);
    const template = await this.getTemplate(session, spaceId, templateId, models);
    if (!template || template.status !== 'active') throw new ExpeditionTemplateNotFoundError();
    const version = template.versions.find((item) => item.number === template.currentVersion);
    if (!version) throw new ExpeditionTemplateNotFoundError();
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const [roots] = await connection.execute<Array<RowDataPacket & {
        id: string; processId: string; createdAt: Date | string; startedAt: Date | null; sourceTemplateId: string | null; sourceVersion: number | null; terminal: number;
        origin: string; priority: TaskPriority;
      }>>(`SELECT wi.work_item_id AS id, wi.process_id AS processId, wi.created_at AS createdAt, wi.deadline_started_at AS startedAt, wi.origin, wi.priority,
        wi.source_template_id AS sourceTemplateId, wi.source_template_version AS sourceVersion,
        (SELECT state.is_terminal FROM law_workflow_states AS state WHERE state.organization_id = wi.organization_id
          AND state.unit_id = wi.unit_id AND state.space_id = wi.space_id AND state.workflow_id = wi.workflow_id
          AND state.state_id = wi.state_id) AS terminal FROM law_work_items AS wi
        JOIN law_work_item_types AS type ON type.organization_id = wi.organization_id AND type.unit_id = wi.unit_id
          AND type.space_id = wi.space_id AND type.item_type_id = wi.item_type_id AND type.code = 'expedition'
        WHERE wi.organization_id = ? AND wi.unit_id = ? AND wi.space_id = ? AND wi.work_item_id = ? AND wi.process_id IS NOT NULL FOR UPDATE OF wi`,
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
      // A expedição em sequência continua como nasceu: o que ela ainda vai liberar já está no plano dela.
      if ((await readPlan(connection, [session.tenant.organizationId, session.tenant.unitId, spaceId, expeditionId])).length) throw new ExpeditionInvalidStateError();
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
        ORDER BY wi.created_at, wi.work_item_id FOR UPDATE OF wi`,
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
      // Prazo contado pela regra do modelo guarda o início na expedição; dias úteis não voltam a ele por subtração.
      const schedulingBase = root.startedAt ? new Date(root.startedAt) : anchor[0]
        ? new Date(new Date(anchor[0].dueAt).getTime() - Number(anchor[0].dueInDays) * 86_400_000)
        : new Date(root.createdAt);
      const unitDays = await deadlineCalendar(connection, session.tenant, schedulingBase, 2 * Math.max(...version.tasks.map((definition) => definition.dueInDays)));
      const migrationCalendar = await processRunsInRecess(connection, session.tenant, root.processId) ? unitDays.withoutRecess() : unitDays;
      const ofProcess = await processDeadlineRule(connection, session.tenant, root.processId);
      const doubling = await processTermDoubling(connection, session.tenant, root.processId);
      const dueOf = (definition: TemplateTask): Date => countDeadline(migrationCalendar, schedulingBase,
        termDays(definition.dueInDays, doubledBy({ defense: definition.defenseTerm, publicTerm: definition.publicTerm }, doubling)), concreteRule(definition.deadlineRule, ofProcess));
      const termsFor = (definition: TemplateTask) => termsOf(modelOfTemplateTask(models, definition), root.priority, schedulingBase, definition.dueInDays, ofProcess);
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
            new Date(preserved?.dueAt ?? dueOf(definition)));
          continue;
        }
        const dueAt = dueOf(definition);
        const terms = termsFor(definition);
        if (existing) {
          const [current] = await connection.execute<Array<RowDataPacket & { title: string }>>(`SELECT title FROM law_work_items
            WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND work_item_id = ? LIMIT 1`, [session.tenant.organizationId, session.tenant.unitId, spaceId, existing.id]);
          await connection.execute(`UPDATE law_work_items SET title = ?, due_at = ? WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND work_item_id = ?`,
            [withTaskCode(current[0]?.title ?? '', definition.title), dueAt, session.tenant.organizationId, session.tenant.unitId, spaceId, existing.id]);
          await this.saveDeadline(connection, session, spaceId, existing.id, terms?.deadline ?? null);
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
          const allocation: Allocation = await this.allocate(connection, session, spaceId, type.id, migrationProcess, await this.indicated(connection, session, spaceId, terms, root.origin, migrationProcess))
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
          if (terms) {
            await connection.execute(`UPDATE law_work_items SET priority = ? WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND work_item_id = ?`,
              [terms.priority, session.tenant.organizationId, session.tenant.unitId, spaceId, taskId]);
            await this.followModel(connection, session, spaceId, taskId, terms);
          }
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
        AND NOT EXISTS (SELECT 1 FROM law_expedition_plan_tasks AS plan WHERE plan.organization_id = root.organization_id AND plan.unit_id = root.unit_id
          AND plan.space_id = root.space_id AND plan.expedition_id = root.work_item_id)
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
      wi.created_at AS createdAt, wi.source_template_id AS sourceTemplateId, wi.source_template_version AS sourceVersion, p.cnj_digits AS cnjDigits, p.created_by_issuer AS processCreatorIssuer,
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
    if (root.processConfidentialityLevel >= 2) await recordAudit(this.pool, session, { action: 'process.content.accessed', resourceType: 'process', resourceId: root.processId, data: { source: 'expedition.read' } });
    const [documents] = await this.pool.execute<Array<RowDataPacket & { type: string; number: string | null; recipient: string | null;
      fulfillmentSector: string | null; plannedSendDate: string | null }>>(`SELECT document_type AS type, document_number AS number,
      recipient, fulfillment_sector AS fulfillmentSector, DATE_FORMAT(planned_send_date, '%Y-%m-%d') AS plannedSendDate
      FROM law_expedition_documents WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND expedition_id = ? LIMIT 1`,
    [session.tenant.organizationId, session.tenant.unitId, spaceId, expeditionId]);
    const doc = documents[0];
    const issued = await issuedNumbers(this.pool, session, rows.map((row) => ({ spaceId, id: row.id })));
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
        dueAt: asIso(row.dueAt!), document: issued.get(itemKey(spaceId, row.id)) ?? null,
      })),
      originMovement: await readOriginMovement(this.pool, [session.tenant.organizationId, session.tenant.unitId, spaceId, expeditionId]),
      ...await readSequence(this.pool, [session.tenant.organizationId, session.tenant.unitId, spaceId, expeditionId],
        { id: root.sourceTemplateId, version: root.sourceVersion }),
    };
  }

  /** claimsAllowed follows the unit's assignment policy: when changes are frozen, executing assigns nobody. */
  async transitionTask(...input: Parameters<ExpeditionService['transitionOnce']>): Promise<void> {
    return retryingDeadlock(() => this.transitionOnce(...input));
  }

  private async transitionOnce(session: LawSession, role: LawRole, spaceId: string, workItemId: string, targetStageCode: string,
    claimsAllowed = false, numberSectorId?: string, control?: ControlEntryAnswer, review?: ControlReviewAnswer): Promise<void> {
    let released: string | null = null;
    const connection = await this.pool.getConnection();
    try {
      await this.beginOnExpedition(connection, session, spaceId, workItemId);
      const [items] = await connection.execute<Array<RowDataPacket & {
        itemTypeId: string; workflowId: string; currentStageId: string; currentStage: string; parentId: string | null; code: string;
        assigneeSubject: string | null; createdAt: Date;
      }>>(`SELECT wi.item_type_id AS itemTypeId, wi.workflow_id AS workflowId, wi.state_id AS currentStageId,
        s.code AS currentStage, wi.parent_item_id AS parentId, wi.assignee_subject AS assigneeSubject, wi.created_at AS createdAt, t.code FROM law_work_items AS wi
        JOIN law_work_item_types AS t ON t.organization_id = wi.organization_id AND t.unit_id = wi.unit_id AND t.space_id = wi.space_id AND t.item_type_id = wi.item_type_id
        JOIN law_workflow_states AS s ON s.organization_id = wi.organization_id AND s.unit_id = wi.unit_id AND s.space_id = wi.space_id AND s.workflow_id = wi.workflow_id AND s.state_id = wi.state_id
        WHERE wi.organization_id = ? AND wi.unit_id = ? AND wi.space_id = ? AND wi.work_item_id = ? LIMIT 1 FOR UPDATE OF wi`,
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
      const [targets] = await connection.execute<Array<RowDataPacket & { id: string; category: string; terminal: number }>>(`SELECT state_id AS id, category, is_terminal AS terminal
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
      // Só a tarefa marcada "É assinatura" vai para a assinatura, e só quem assina a conclui, pela própria lista.
      const signatureTask = await isSignatureTask(connection, session, spaceId, workItemId);
      if (targetStageCode === LAW_SIGNATURE_STAGE && !signatureTask) throw new ExpeditionInvalidStateError();
      if ((leavingSignature || signatureTask) && target.category === 'completed') throw new SignatureRequiredError();
      if (leavingSignature && signatureTask && item.parentId && !target.terminal
        && await this.returnToPrevious(connection, session, spaceId, item.parentId, { id: workItemId, stateId: item.currentStageId, workflowId: item.workflowId, stage: item.currentStage, terminal: 0, createdAt: item.createdAt } as StagedItemRow, null)) {
        await connection.commit();
        return;
      }
      if (target.category === 'completed') {
        await issueNumber(connection, this.pool, session, role, spaceId, workItemId, numberSectorId);
        await enterControlList(connection, this.pool, session, spaceId, workItemId, processes[0].processId, control);
        const reviewed = await decideControlReview(connection, this.pool, session, role, spaceId, workItemId, review);
        if (review?.decision?.outcome === 'closed') released = reviewed ?? processes[0].processId;
      }
      if (leavingSignature) await withdrawSignature(connection, session, spaceId, workItemId);
      await connection.execute(`UPDATE law_work_items SET state_id = ? WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND work_item_id = ?`,
        [target.id, session.tenant.organizationId, session.tenant.unitId, spaceId, workItemId]);
      await recordStage(connection, session, spaceId, workItemId, item.workflowId, item.currentStageId, target.id);
      if (targetStageCode === LAW_SIGNATURE_STAGE) await syncSignatureTask(connection, session, spaceId, workItemId);
      await this.audit(connection, session, 'work.task.stage_changed', 'work_item', workItemId, {
        fromStage: item.currentStage, toStage: targetStageCode,
      });
      if (claimsAllowed && item.assigneeSubject === null && target.category !== 'open') {
        await claimOnExecution(connection, session, spaceId, workItemId);
      }
      if ((target.category === 'active' || target.category === 'completed') && targetStageCode !== LAW_SIGNATURE_STAGE) await confirmExecutor(connection, session, spaceId, workItemId, item.parentId);

      if (item.parentId) await this.propagateToExpedition(connection, session, spaceId, item.parentId, targetStageCode);
      if (item.parentId && claimsAllowed && target.category === 'completed') await this.assignIdle(connection, session, spaceId, item.parentId, processes[0]);
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally { connection.release(); }
    // Solto pela revisão, o réu deixa de fazer o prazo correr no recesso.
    if (released) await recountProcessDeadlines(this.pool, session.tenant, [released]);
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
    if (processes[0].confidentialityLevel >= 2) await recordAudit(this.pool, session, { action: 'process.content.accessed', resourceType: 'process', resourceId: processes[0].processId, data: { source: 'task.stage_history' } });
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

  /**
   * Abre a transação já com a expedição da tarefa travada. Duas tarefas simultâneas concluídas ao mesmo tempo passam uma de cada vez:
   * a segunda enxerga a primeira concluída, e o passo seguinte é liberado uma vez só.
   */
  private async beginOnExpedition(connection: PoolConnection, session: LawSession, spaceId: string, workItemId: string): Promise<void> {
    const scope = [session.tenant.organizationId, session.tenant.unitId, spaceId];
    const [rows] = await connection.execute<Array<RowDataPacket & { parentId: string | null }>>(`SELECT parent_item_id AS parentId FROM law_work_items
      WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND work_item_id = ? LIMIT 1`, [...scope, workItemId]);
    // Cada leitura vê o que já foi gravado: a distribuição do setor, depois de esperar a vez, conta a tarefa que a anterior acabou de dar.
    await connection.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
    await connection.beginTransaction();
    if (rows[0]?.parentId) await connection.execute(`SELECT 1 FROM law_work_items WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND work_item_id = ? FOR UPDATE`,
      [...scope, rows[0].parentId]);
  }

  /** Terminado o passo atual, cria as tarefas do seguinte, com o prazo contado de agora. Quem chama tem a expedição travada. */
  private async releaseNext(connection: PoolConnection, session: LawSession, spaceId: string, expeditionId: string): Promise<void> {
    const scope: ExpeditionScope = [session.tenant.organizationId, session.tenant.unitId, spaceId, expeditionId];
    const plan = await readPlan(connection, scope);
    const next = plan.find((row) => !row.taskId);
    if (!next) return;
    const [open] = await connection.execute<RowDataPacket[]>(`SELECT 1 FROM law_expedition_plan_tasks AS plan
      JOIN law_work_items AS task ON task.organization_id = plan.organization_id AND task.unit_id = plan.unit_id AND task.space_id = plan.space_id AND task.work_item_id = plan.task_id
      JOIN law_workflow_states AS state ON state.organization_id = task.organization_id AND state.unit_id = task.unit_id AND state.space_id = task.space_id
        AND state.workflow_id = task.workflow_id AND state.state_id = task.state_id AND state.is_terminal = FALSE
      WHERE plan.organization_id = ? AND plan.unit_id = ? AND plan.space_id = ? AND plan.expedition_id = ? AND plan.step < ? LIMIT 1`, [...scope, next.step]);
    if (open.length) return;
    const [roots] = await connection.execute<Array<RowDataPacket & ProcessRow & { origin: string; priority: TaskPriority; templateId: string; version: number;
      typeId: string; parentTypeId: string; workflowId: string; stateId: string; ruleId: string; daysPerLevel: number | null; minimumPriority: TaskPriority | null }>>(`SELECT root.origin, root.priority,
        root.source_template_id AS templateId, root.source_template_version AS version, root.item_type_id AS parentTypeId, child.item_type_id AS typeId, child.workflow_id AS workflowId,
        state.state_id AS stateId, rule.hierarchy_rule_id AS ruleId, version.overdue_days_per_level AS daysPerLevel, version.minimum_priority AS minimumPriority,
        p.process_id AS processId, p.cnj_digits AS cnjDigits, p.confidentiality_level AS confidentialityLevel, p.created_by_issuer AS createdByIssuer, p.created_by_subject AS createdBySubject
      FROM law_work_items AS root
      JOIN law_processes AS p ON p.organization_id = root.organization_id AND p.unit_id = root.unit_id AND p.process_id = root.process_id
      JOIN law_expedition_template_versions AS version ON version.organization_id = root.organization_id AND version.unit_id = root.unit_id AND version.space_id = root.space_id
        AND version.template_id = root.source_template_id AND version.version_number = root.source_template_version
      JOIN law_work_item_types AS child ON child.organization_id = root.organization_id AND child.unit_id = root.unit_id AND child.space_id = root.space_id AND child.code = 'task' AND child.status = 'active'
      JOIN law_workflow_states AS state ON state.organization_id = child.organization_id AND state.unit_id = child.unit_id AND state.space_id = child.space_id
        AND state.workflow_id = child.workflow_id AND state.code = 'pending'
      JOIN law_work_item_hierarchy_rules AS rule ON rule.organization_id = root.organization_id AND rule.unit_id = root.unit_id AND rule.space_id = root.space_id
        AND rule.parent_item_type_id = root.item_type_id AND rule.child_item_type_id = child.item_type_id
      WHERE root.organization_id = ? AND root.unit_id = ? AND root.space_id = ? AND root.work_item_id = ? LIMIT 1`, [...scope]);
    const root = roots[0];
    if (!root) throw new ExpeditionCatalogConflictError('sequence_release');
    const models = await new TaskModelService(this.pool).list(session, spaceId, connection);
    const engine = new DeadlineEngine(connection);
    const ofProcess = await processDeadlineRule(connection, session.tenant, root.processId);
    const runsInRecess = await processRunsInRecess(connection, session.tenant, root.processId);
    const doubling = await processTermDoubling(connection, session.tenant, root.processId);
    const startedAt = new Date();
    for (const row of plan.filter((item) => !item.taskId && item.step === next.step)) {
      // O modelo arquivado depois que a expedição nasceu ainda dá os termos das tarefas que faltam nela.
      const model = modelOfTemplateTask(models, { title: row.title, ...(row.taskModelId ? { taskModelId: row.taskModelId } : {}) }) ?? models.find((candidate) => candidate.id === row.taskModelId);
      const terms = termsOf(model, root.priority, startedAt, row.dueInDays, ofProcess,
        { ...(root.minimumPriority ? { minimumPriority: root.minimumPriority } : {}), ...(root.daysPerLevel ? { overdueDaysPerLevel: root.daysPerLevel } : {}) });
      const dueAt = await engine.count(session.tenant, startedAt, termDays(row.dueInDays, doubledBy(terms?.deadline, doubling)), row.deadlineRule ?? terms?.deadline.rule, runsInRecess);
      // Sem ninguém que possa receber, a tarefa nasce livre: a falta de responsável não impede quem concluiu a anterior.
      const indicated: Allocation = await this.allocate(connection, session, spaceId, root.typeId, root,
        { ...(row.allocation ? { allocation: row.allocation } : await this.indicated(connection, session, spaceId, terms, root.origin, root)), lotteryFallback: true })
        .catch((error: unknown) => {
          if (error instanceof ExpeditionAssigneeNotFoundError) return { subject: null, origin: null } satisfies Allocation;
          throw error;
        });
      const allocation = indicated.subject || terms?.signature ? indicated : await this.firstExecutor(connection, session, scope, root.typeId, root);
      const waits = awaitsConfirmation(allocation) && !await hasExecuted(connection, session, scope, allocation.subject!);
      const id = randomUUID();
      await connection.execute(`INSERT INTO law_work_items
        (organization_id, unit_id, space_id, work_item_id, item_type_id, workflow_id, state_id, parent_item_id, parent_item_type_id,
         hierarchy_rule_id, title, confidentiality_level, assignee_issuer, assignee_subject, assignment_origin, assignment_pending, due_at, priority)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [scope[0], scope[1], scope[2], id, root.typeId, root.workflowId, root.stateId, expeditionId, root.parentTypeId,
        root.ruleId, `${await nextTaskCode(connection, scope[0], scope[1])} - ${row.title}`, root.confidentialityLevel, allocation.subject && session.issuer, allocation.subject,
        allocation.origin, waits, dueAt, terms?.priority ?? root.priority]);
      if (terms) await this.followModel(connection, session, spaceId, id, { ...terms, deadline: { ...terms.deadline, rule: row.deadlineRule ?? terms.deadline.rule } });
      else await this.saveDeadline(connection, session, spaceId, id, { startedAt, days: row.dueInDays, rule: row.deadlineRule ?? DEFAULT_DEADLINE_RULE });
      await connection.execute(`UPDATE law_expedition_plan_tasks SET task_id = ? WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND expedition_id = ? AND position = ?`,
        [id, ...scope, row.position]);
      await this.insertTaskSnapshot(connection, session, spaceId, expeditionId, id, root.templateId, Number(root.version), row.position, row.title, row.dueInDays, dueAt);
      await this.audit(connection, session, 'work.expedition.task_added', 'work_item', expeditionId, { taskId: id, dueAt: dueAt.toISOString(), dueInDays: row.dueInDays,
        assigneeSubject: allocation.subject, origin: allocation.origin, ...(allocation.draw ? { draw: allocation.draw } : {}), source: 'sequence' });
    }
  }

  /** Quem concluiu a primeira tarefa da expedição e ainda pode receber outra; sem ninguém, a tarefa continua livre. */
  private async firstExecutor(connection: PoolConnection, session: LawSession, scope: ExpeditionScope, taskTypeId: string, process: ProcessRow): Promise<Allocation> {
    for (const assigneeSubject of await executors(connection, session, scope)) {
      try {
        return await this.allocate(connection, session, scope[2], taskTypeId, process, { assigneeSubject });
      } catch (error) {
        if (!(error instanceof ExpeditionAssigneeNotFoundError)) throw error;
      }
    }
    return { subject: null, origin: null };
  }

  /** As tarefas que já existiam sem ninguém também vão para quem concluiu a primeira. */
  private async assignIdle(connection: PoolConnection, session: LawSession, spaceId: string, expeditionId: string, process: ProcessRow): Promise<void> {
    const scope: ExpeditionScope = [session.tenant.organizationId, session.tenant.unitId, spaceId, expeditionId];
    const idle = await idleTasks(connection, scope);
    if (!idle.length) return;
    const { subject, origin } = await this.firstExecutor(connection, session, scope, '', process);
    if (!subject) return;
    for (const id of idle) {
      await writeAssignee(connection, session, spaceId, id, subject, origin);
      await this.audit(connection, session, 'work.allocation.manual', 'work_item', id, { spaceId, assigneeSubject: subject, previousSubject: null, trigger: 'first_executor' });
    }
  }

  /** Troca respostas do modelo enquanto a sequência não chegou à primeira tarefa que depende delas. O que ainda não foi liberado é refeito. */
  async changeAnswers(session: LawSession, role: LawRole, spaceId: string, expeditionId: string, changes: readonly { question: number; option: number }[]): Promise<void> {
    await this.correcting(session, role, spaceId, expeditionId, async (connection, item, process) => {
      if (item.code !== 'expedition') throw new ExpeditionItemNotFoundError();
      const scope: ExpeditionScope = [session.tenant.organizationId, session.tenant.unitId, spaceId, expeditionId];
      const plan = await readPlan(connection, scope);
      const [sources] = await connection.execute<Array<RowDataPacket & { templateId: string | null; version: number | null }>>(`SELECT source_template_id AS templateId,
        source_template_version AS version FROM law_work_items WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND work_item_id = ?`, [...scope]);
      const source = sources[0];
      const template = source?.templateId ? await this.getTemplate(session, spaceId, source.templateId, undefined, connection) : null;
      const version = template?.versions.find((candidate) => candidate.number === Number(source!.version));
      if (!plan.length || !version) throw new ExpeditionInvalidStateError();
      const questions = version.questions ?? [];
      const answers = await readAnswers(connection, scope, questions.length);
      const before = [...answers];
      for (const { question, option } of changes) {
        const target = questions[question - 1];
        if (!target || option < 1 || option > target.options.length) throw new TypeError('Unknown answer to a template question.');
        if (answers[question - 1] === option) continue;
        if (lockingStep(version.tasks, question) <= currentStep(plan)) throw new ExpeditionAnswerLockedError();
        answers[question - 1] = option;
      }
      const optional = new Set(version.tasks.filter((task) => task.entry === 'optional').map((task) => task.position));
      const wanted = plannedTasks(resolvedTasks(version.tasks, await processDeadlineRule(connection, session.tenant, process.processId)), answers, new Set(plan.map((row) => row.position).filter((position) => optional.has(position))));
      const keep = new Set(wanted.map((task) => task.position));
      for (const row of plan) {
        if (!row.taskId && !keep.has(row.position)) await connection.execute(`DELETE FROM law_expedition_plan_tasks WHERE organization_id = ? AND unit_id = ? AND space_id = ?
          AND expedition_id = ? AND position = ? AND task_id IS NULL`, [...scope, row.position]);
      }
      const known = new Set(plan.map((row) => row.position));
      await insertPlan(connection, scope, wanted.filter((task) => !known.has(task.position)));
      // Os limites valem para a expedição inteira: o que já foi criado, inclusive à mão, e o que ainda vai ser liberado.
      const [rules] = await connection.execute<Array<RowDataPacket & { id: string }>>(`SELECT rule.hierarchy_rule_id AS id
        FROM law_work_items AS root JOIN law_work_item_hierarchy_rules AS rule ON rule.organization_id = root.organization_id AND rule.unit_id = root.unit_id
          AND rule.space_id = root.space_id AND rule.parent_item_type_id = root.item_type_id
        JOIN law_work_item_types AS child ON child.organization_id = rule.organization_id AND child.unit_id = rule.unit_id AND child.space_id = rule.space_id
          AND child.item_type_id = rule.child_item_type_id AND child.code = 'task'
        WHERE root.organization_id = ? AND root.unit_id = ? AND root.space_id = ? AND root.work_item_id = ? LIMIT 1`, [...scope]);
      if (rules[0]) await this.assertRuleCapacity(connection, session, spaceId, rules[0].id, expeditionId, 0, true);
      await saveAnswers(connection, scope, answers);
      await this.audit(connection, session, 'work.expedition.answers_changed', 'work_item', expeditionId, { changes: answers.flatMap((option, index) => (option === before[index] ? []
        : [{ question: questions[index]!.text, from: before[index] ? questions[index]!.options[before[index]! - 1] : null, to: questions[index]!.options[option! - 1] }])) });
      // A resposta pode trazer uma tarefa cuja vez já chegou: as anteriores terminaram e só uma tarefa avulsa mantinha a expedição aberta.
      await this.releaseNext(connection, session, spaceId, expeditionId);
    });
  }

  /** Regra do processo antes da criação. O que a pessoa não pode ler responde como o que ainda não existe: pela unidade. */
  private async deadlineRuleOf(session: LawSession, role: LawRole, cnj: string): Promise<DeadlineRule> {
    return processDeadlineRule(this.pool, session.tenant, await this.readableProcessId(session, role, cnj));
  }

  private async readableProcessId(session: LawSession, role: LawRole, cnj: string): Promise<string | null> {
    const [rows] = await this.pool.execute<ProcessRow[]>(`SELECT process_id AS processId, cnj_digits AS cnjDigits, confidentiality_level AS confidentialityLevel,
      created_by_issuer AS createdByIssuer, created_by_subject AS createdBySubject FROM law_processes
      WHERE organization_id = ? AND unit_id = ? AND cnj_digits = ? LIMIT 1`, [session.tenant.organizationId, session.tenant.unitId, cnj.replace(/\D/g, '')]);
    const process = rows[0];
    return process && await canReadProcessInScope(this.pool, process, session, role) ? process.processId : null;
  }

  /**
   * Vencimentos de um modelo, se a expedição começasse em `start` e cada tarefa usasse o prazo inteiro, com a regra que contou cada um.
   * Com o número do processo, decidem a competência dele e se o prazo corre no recesso; sem ele, as competências da unidade.
   */
  async forecast(session: LawSession, role: LawRole, start: Date, tasks: readonly { dueInDays: number; deadlineRule?: TaskDeadlineRule; defenseTerm?: boolean; publicTerm?: boolean; startsWithPrevious?: boolean }[],
    cnj?: string): Promise<{ dues: Date[]; rules: DeadlineRule[]; doubled: (LawDoubledTerm | null)[] }> {
    const engine = new DeadlineEngine(this.pool);
    const processId = cnj ? await this.readableProcessId(session, role, cnj) : null;
    const ofProcess = !tasks.some((task) => task.deadlineRule === 'COMPETENCE') ? DEFAULT_DEADLINE_RULE : await processDeadlineRule(this.pool, session.tenant, processId);
    const runsInRecess = await processRunsInRecess(this.pool, session.tenant, processId);
    const doubling = await processTermDoubling(this.pool, session.tenant, tasks.some((task) => task.defenseTerm || task.publicTerm) ? processId : null);
    const doubled = tasks.map((task) => doubledBy({ defense: task.defenseTerm, publicTerm: task.publicTerm }, doubling));
    const rules = tasks.map((task) => concreteRule(task.deadlineRule, ofProcess) ?? DEFAULT_DEADLINE_RULE);
    const dues: Date[] = [];
    let from = start; let latest = start;
    for (const [index, task] of tasks.entries()) {
      if (index > 0 && !task.startsWithPrevious) from = latest;
      const due = await engine.count(session.tenant, from, termDays(task.dueInDays, doubled[index]!), rules[index], runsInRecess);
      dues.push(due);
      if (due > latest) latest = due;
    }
    return { dues, rules, doubled };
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
      WHERE wi.organization_id = ? AND wi.unit_id = ? AND wi.space_id = ? AND wi.work_item_id = ? FOR UPDATE OF wi`,
    [...scope, expeditionId]);
    const root = roots[0];
    if (!root || root.terminal) return;
    await this.releaseNext(connection, session, spaceId, expeditionId);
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
  async completeSignature(session: LawSession, role: LawRole, spaceId: string, signatureId: string, numberSectorId?: string, claimsAllowed = false,
    control?: ControlEntryAnswer): Promise<void> {
    const scope = [session.tenant.organizationId, session.tenant.unitId, spaceId] as const;
    const [requests] = await this.pool.execute<Array<RowDataPacket & { workItemId: string }>>(`SELECT work_item_id AS workItemId
      FROM law_signature_requests WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND signature_id = ?
        AND signer_issuer = ? AND signer_subject = ? LIMIT 1`, [...scope, signatureId, session.issuer, session.subject]);
    const workItemId = requests[0]?.workItemId;
    if (!workItemId) throw new SignatureNotFoundError();
    await this.correcting(session, role, spaceId, workItemId, async (connection, item, process) => {
      // Na tarefa de assinatura, quem assina é o responsável, seja qual for o perfil dele.
      if (!await isSignatureTask(connection, session, spaceId, workItemId)) await assertStillSigner(connection, session);
      // Read again now that the task is locked: it may have been returned meanwhile.
      const [pending] = await connection.execute<Array<RowDataPacket & { systemName: string }>>(`SELECT system_name AS systemName
        FROM law_signature_requests WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND signature_id = ?
          AND status = 'pending' FOR UPDATE`, [...scope, signatureId]);
      if (!pending[0] || item.stage !== LAW_SIGNATURE_STAGE) throw new SignatureClosedError();
      await connection.execute(`UPDATE law_signature_requests SET status = 'signed', closed_by_issuer = ?, closed_by_subject = ?,
        closed_at = CURRENT_TIMESTAMP(3) WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND signature_id = ?`,
      [session.issuer, session.subject, ...scope, signatureId]);
      if (!await this.moveItem(connection, session, spaceId, { ...item, stage: 'signed' }, 'completed')) throw new ExpeditionInvalidStateError();
      await issueNumber(connection, this.pool, session, role, spaceId, item.id, numberSectorId);
      await enterControlList(connection, this.pool, session, spaceId, item.id, process.processId, control);
      await this.audit(connection, session, 'work.signature.completed', 'work_item', item.id,
        { signatureId, systemName: pending[0].systemName });
      await confirmExecutor(connection, session, spaceId, item.id, item.parentId);
      if (item.parentId) await this.propagateToExpedition(connection, session, spaceId, item.parentId, 'completed');
      if (item.parentId && claimsAllowed) await this.assignIdle(connection, session, spaceId, item.parentId, process);
    }).catch((error) => {
      // A finished task has no signature left to give.
      throw error instanceof ExpeditionClosedError ? new SignatureClosedError() : error;
    });
  }

  /** Quem assina devolve: a tarefa de assinatura volta para a anterior da sequência; o pedido comum volta para quem o fez. */
  async returnSignature(session: LawSession, role: LawRole, spaceId: string, signatureId: string, reason: string | undefined): Promise<void> {
    const text = reason?.trim() || null;
    if (text && text.length > 500) throw new TypeError('A return reason is too long.');
    const scope = [session.tenant.organizationId, session.tenant.unitId, spaceId] as const;
    const find = async (db: Pick<Pool, 'execute'> | Pick<PoolConnection, 'execute'>, lock = '') => (await db.execute<Array<RowDataPacket & { workItemId: string; status: string }>>(`SELECT work_item_id AS workItemId, status
      FROM law_signature_requests WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND signature_id = ?
        AND signer_issuer = ? AND signer_subject = ? LIMIT 1${lock}`, [...scope, signatureId, session.issuer, session.subject]))[0][0];
    const request = await find(this.pool);
    if (!request) throw new SignatureNotFoundError();
    await this.correcting(session, role, spaceId, request.workItemId, async (connection, item) => {
      if ((await find(connection, ' FOR UPDATE'))?.status !== 'pending' || item.stage !== LAW_SIGNATURE_STAGE) throw new SignatureClosedError();
      const returned = Boolean(item.parentId) && await isSignatureTask(connection, session, spaceId, item.id)
        && await this.returnToPrevious(connection, session, spaceId, item.parentId!, item, text);
      if (!returned && !await this.moveItem(connection, session, spaceId, item, 'in_progress', text)) throw new ExpeditionInvalidStateError();
    }).catch((error) => { throw error instanceof ExpeditionClosedError ? new SignatureClosedError() : error; });
  }

  /**
   * Devolve a assinatura à tarefa anterior: ela reabre com o prazo contado de agora, com a mesma pessoa e o mesmo número de documento, e a de
   * assinatura é encerrada e volta para o plano, para ser liberada de novo. Falso: não há tarefa anterior na sequência.
   */
  private async returnToPrevious(connection: PoolConnection, session: LawSession, spaceId: string, expeditionId: string, item: StagedItemRow, reason: string | null): Promise<boolean> {
    const scope: ExpeditionScope = [session.tenant.organizationId, session.tenant.unitId, spaceId, expeditionId];
    const plan = await readPlan(connection, scope);
    const row = plan.find((candidate) => candidate.taskId === item.id);
    if (!row) return false;
    // A tarefa anterior é a do passo logo antes, mesmo que outra assinatura do mesmo passo já a tenha reaberto.
    const [earlier] = await connection.execute<Array<RowDataPacket & { id: string; step: number; stateId: string; workflowId: string; active: string; category: string; rule: DeadlineRule | null; days: number; defense: number; publicTerm: number }>>(`SELECT
        wi.work_item_id AS id, plan.step, wi.state_id AS stateId, wi.workflow_id AS workflowId, active.state_id AS active, state.category, COALESCE(wi.deadline_rule, plan.deadline_rule) AS rule, COALESCE(wi.deadline_days, plan.due_in_days) AS days, wi.deadline_defense AS defense, wi.deadline_public AS publicTerm
      FROM law_expedition_plan_tasks AS plan
      JOIN law_work_items AS wi ON wi.organization_id = plan.organization_id AND wi.unit_id = plan.unit_id AND wi.space_id = plan.space_id AND wi.work_item_id = plan.task_id
      JOIN law_workflow_states AS state ON state.organization_id = wi.organization_id AND state.unit_id = wi.unit_id AND state.space_id = wi.space_id
        AND state.workflow_id = wi.workflow_id AND state.state_id = wi.state_id AND state.category <> 'cancelled'
      JOIN law_workflow_states AS active ON active.organization_id = wi.organization_id AND active.unit_id = wi.unit_id AND active.space_id = wi.space_id
        AND active.workflow_id = wi.workflow_id AND active.code = 'in_progress'
      WHERE plan.organization_id = ? AND plan.unit_id = ? AND plan.space_id = ? AND plan.expedition_id = ? AND plan.step < ? ORDER BY plan.step DESC, plan.position FOR UPDATE OF wi`, [...scope, row.step]);
    if (!earlier.length) return false;
    const previous = earlier.filter((task) => Number(task.step) === Number(earlier[0]!.step) && task.category === 'completed');
    if (!await this.moveItem(connection, session, spaceId, item, 'cancelled', reason ?? 'Devolvida para a tarefa anterior')) throw new ExpeditionInvalidStateError();
    await connection.execute(`UPDATE law_expedition_plan_tasks SET task_id = NULL WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND expedition_id = ? AND position = ?`, [...scope, row.position]);
    const now = new Date();
    const [owner] = await connection.execute<Array<RowDataPacket & { processId: string | null }>>('SELECT process_id AS processId FROM law_work_items WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND work_item_id = ?', [...scope]);
    const runsInRecess = await processRunsInRecess(connection, session.tenant, owner[0]?.processId ?? null);
    const doubling = await processTermDoubling(connection, session.tenant, owner[0]?.processId ?? null);
    for (const task of previous) {
      await connection.execute(`UPDATE law_work_items SET state_id = ? WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND work_item_id = ?`, [task.active, scope[0], scope[1], scope[2], task.id]);
      await recordStage(connection, session, spaceId, task.id, task.workflowId, task.stateId, task.active, reason ?? 'Devolvida pela assinatura');
      // Prazo trocado à mão perde a origem da contagem: vale o que o plano da expedição guardou.
      const deadline = { rule: task.rule ?? DEFAULT_DEADLINE_RULE, startedAt: now, days: Number(task.days), defense: Boolean(Number(task.defense)), publicTerm: Boolean(Number(task.publicTerm)) };
      const dueAt = await new DeadlineEngine(connection).count(session.tenant, now, termDays(deadline.days, doubledBy(deadline, doubling)), deadline.rule, runsInRecess);
      await connection.execute(`UPDATE law_work_items SET due_at = ? WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND work_item_id = ?`, [dueAt, scope[0], scope[1], scope[2], task.id]);
      await this.saveDeadline(connection, session, spaceId, task.id, deadline);
      await syncSignatureTask(connection, session, spaceId, task.id);
    }
    await this.audit(connection, session, 'work.signature.returned', 'work_item', item.id, { expeditionId, reopenedTaskIds: previous.map((task) => task.id), reason });
    return true;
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
      await cancelNumbers(connection, session, spaceId, item.id);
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
    await this.correcting(session, role, spaceId, workItemId, async (connection, item) => {
      if (!isTaskKindCode(item.code)) throw new ExpeditionItemNotFoundError();
      const dueAt = requestedDue && await this.businessDue(connection, session, requestedDue, await processRunsInRecess(connection, session.tenant, item.processId));
      const changes: Record<string, { from: string | null; to: string }> = {};
      if (input.title !== undefined && input.title !== item.title) changes.title = { from: item.title, to: input.title };
      if (dueAt && dueAt.getTime() !== item.dueAt?.getTime()) changes.dueAt = { from: item.dueAt?.toISOString() ?? null, to: dueAt.toISOString() };
      if (!Object.keys(changes).length) return;
      await connection.execute(`UPDATE law_work_items SET title = ?, due_at = ?
        WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND work_item_id = ?`,
      [input.title ?? item.title, dueAt ?? item.dueAt, session.tenant.organizationId, session.tenant.unitId, spaceId, item.id]);
      // Prazo marcado à mão deixa de ser contagem (REI-841): a mudança da Agenda não o recalcula mais.
      if (changes.dueAt) await connection.execute(`UPDATE law_work_items SET deadline_rule = NULL, deadline_started_at = NULL, deadline_days = NULL
        WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND work_item_id = ?`, [session.tenant.organizationId, session.tenant.unitId, spaceId, item.id]);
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
      const unlinked = changes.origin ? await dropOriginMovement(connection, [...scope, item.id]) : null;
      await this.audit(connection, session, 'work.expedition.updated', 'work_item', item.id, { changes, ...(unlinked ? { movementUnlinked: unlinked } : {}) });
    });
  }

  /** Confere se acrescentar filhos a um item respeita o máximo editável da regra de hierarquia (REI-541).
   * A assinatura devolvida não ocupa outro lugar: conta só a vaga dela no plano. */
  private async assertRuleCapacity(connection: PoolConnection, session: LawSession, spaceId: string, ruleId: string,
    parentId: string, adding: number, floor = false): Promise<void> {
    const [rows] = await connection.execute<Array<RowDataPacket & { minChildren: number; maxChildren: number | null; existing: number; planned: number }>>(`SELECT rule.max_children AS maxChildren, rule.min_children AS minChildren,
      (SELECT COUNT(*) FROM law_expedition_plan_tasks AS plan WHERE plan.organization_id = rule.organization_id AND plan.unit_id = rule.unit_id
        AND plan.space_id = rule.space_id AND plan.expedition_id = ? AND plan.task_id IS NULL) AS planned,
      (SELECT COUNT(*) FROM law_work_items AS child WHERE child.organization_id = rule.organization_id
        AND child.unit_id = rule.unit_id AND child.space_id = rule.space_id AND child.parent_item_id = ?
        AND child.hierarchy_rule_id = rule.hierarchy_rule_id
        AND NOT EXISTS (SELECT 1 FROM law_expedition_task_snapshots AS origin JOIN law_expedition_plan_tasks AS slot ON slot.organization_id = origin.organization_id AND slot.unit_id = origin.unit_id
          AND slot.space_id = origin.space_id AND slot.expedition_id = origin.expedition_id AND slot.position = origin.template_position AND NOT slot.task_id <=> origin.task_id
          WHERE origin.organization_id = child.organization_id AND origin.unit_id = child.unit_id AND origin.space_id = child.space_id AND origin.task_id = child.work_item_id)) AS existing
      FROM law_work_item_hierarchy_rules AS rule
      WHERE rule.organization_id = ? AND rule.unit_id = ? AND rule.space_id = ? AND rule.hierarchy_rule_id = ? LIMIT 1`,
    [parentId, parentId, session.tenant.organizationId, session.tenant.unitId, spaceId, ruleId]);
    const row = rows[0];
    if (!row) throw new ExpeditionCatalogConflictError();
    const total = Number(row.existing) + Number(row.planned) + adding;
    if ((floor && total < Number(row.minChildren)) || (row.maxChildren !== null && total > Number(row.maxChildren))) throw new ExpeditionRuleLimitError();
  }

  /** Inclui uma tarefa em expedição aberta. Ela sempre vem de um modelo de tarefa, que dá nome, prazo, pontos e responsável. */
  async addTask(session: LawSession, role: LawRole, spaceId: string, expeditionId: string,
    input: LawExpeditionTaskAddition): Promise<{ id: string }> {
    const id = randomUUID();
    const model = (await new TaskModelService(this.pool).list(session, spaceId)).find((candidate) => candidate.id === input.taskModelId && candidate.status === 'active');
    const current = model?.versions.find((version) => version.number === model.currentVersion);
    if (!model || !current) throw new TypeError('Unknown task model.');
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
      const startedAt = new Date();
      // A prioridade mínima e a subida por atraso são da expedição, como nas tarefas que nascem com ela.
      const [settings] = await connection.execute<Array<RowDataPacket & { minimumPriority: TaskPriority | null; daysPerLevel: number | null }>>(`SELECT version.minimum_priority AS minimumPriority,
          version.overdue_days_per_level AS daysPerLevel FROM law_work_items AS root
        JOIN law_expedition_template_versions AS version ON version.organization_id = root.organization_id AND version.unit_id = root.unit_id AND version.space_id = root.space_id
          AND version.template_id = root.source_template_id AND version.version_number = root.source_template_version
        WHERE root.organization_id = ? AND root.unit_id = ? AND root.space_id = ? AND root.work_item_id = ? LIMIT 1`, [...scope, item.id]);
      const terms = termsOf(model, item.priority, startedAt, current.maximumDays, await processDeadlineRule(connection, session.tenant, process.processId), { ...(settings[0]?.minimumPriority ? { minimumPriority: settings[0].minimumPriority } : {}),
        ...(settings[0]?.daysPerLevel ? { overdueDaysPerLevel: Number(settings[0].daysPerLevel) } : {}) })!;
      const dueAt = await new DeadlineEngine(connection).count(session.tenant, startedAt,
        termDays(terms.deadline.days, doubledBy(terms.deadline, await processTermDoubling(connection, session.tenant, process.processId))), terms.deadline.rule,
        await processRunsInRecess(connection, session.tenant, process.processId));
      const indicated: Allocation = await this.allocate(connection, session, spaceId, type.typeId, process,
        { ...input, ...(input.assigneeSubject || input.allocation ? {} : await this.indicated(connection, session, spaceId, terms, item.origin, process)) });
      // Quem inclui a tarefa e pede "Livre para assumir" decide isso agora; sem escolha, ela segue com quem concluiu a primeira.
      const expedition: ExpeditionScope = [...scope, item.id];
      const allocation = indicated.subject || input.allocation || terms.signature ? indicated : await this.firstExecutor(connection, session, expedition, type.typeId, process);
      const waits = awaitsConfirmation(allocation) && !await hasExecuted(connection, session, expedition, allocation.subject!);
      await connection.execute(`INSERT INTO law_work_items
        (organization_id, unit_id, space_id, work_item_id, item_type_id, workflow_id, state_id, parent_item_id, parent_item_type_id,
         hierarchy_rule_id, title, confidentiality_level, assignee_issuer, assignee_subject, assignment_origin, assignment_pending, due_at, priority)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [
        ...scope, id, type.typeId, type.workflowId, type.stateId, item.id, type.parentTypeId, type.ruleId,
        `${await nextTaskCode(connection, session.tenant.organizationId, session.tenant.unitId)} - ${model.name}`,
        process.confidentialityLevel, allocation.subject && session.issuer, allocation.subject, allocation.origin,
        waits, dueAt, terms.priority,
      ]);
      await this.followModel(connection, session, spaceId, id, terms);
      await this.audit(connection, session, 'work.expedition.task_added', 'work_item', item.id, {
        taskId: id, dueAt: dueAt.toISOString(), dueInDays: terms.deadline.days, assigneeSubject: allocation.subject, taskModelId: model.id,
        origin: allocation.origin, ...(allocation.draw ? { draw: allocation.draw } : {}),
      });
    });
    return { id };
  }

  /** Locks a task or an expedition the profile may read, refusing what is already finished. */
  private async correcting(...input: Parameters<ExpeditionService['correctOnce']>): Promise<void> {
    return retryingDeadlock(() => this.correctOnce(...input));
  }

  private async correctOnce(session: LawSession, role: LawRole, spaceId: string, workItemId: string,
    change: (connection: PoolConnection, item: CorrectableRow, process: ProcessRow) => Promise<void>): Promise<void> {
    const connection = await this.pool.getConnection();
    try {
      await this.beginOnExpedition(connection, session, spaceId, workItemId);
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
        WHERE wi.organization_id = ? AND wi.unit_id = ? AND wi.space_id = ? AND wi.work_item_id = ? FOR UPDATE OF wi`,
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
      ORDER BY wi.created_at, wi.work_item_id FOR UPDATE OF wi`,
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
    await recordStage(connection, session, spaceId, item.id, item.workflowId, item.stateId, target.id, reason);
    return true;
  }

  private async audit(connection: PoolConnection, session: LawSession, action: string, resourceType: string, resourceId: string, eventData: Record<string, unknown>): Promise<void> {
    await recordAudit(connection, session, { action: action, resourceType: resourceType, resourceId: resourceId, data: eventData });
  }

  private validateTemplateInput(input: LawExpeditionTemplateRegistration): void {
    validateExpeditionTemplateInput(input);
  }

  private async requireActiveSpace(connection: PoolConnection, session: LawSession, spaceId: string): Promise<void> {
    const [spaces] = await connection.execute<WorkspaceRow[]>(`SELECT status FROM law_work_spaces
      WHERE organization_id = ? AND unit_id = ? AND space_id = ? LIMIT 1 FOR UPDATE`,
    [session.tenant.organizationId, session.tenant.unitId, spaceId]);
    if (spaces[0]?.status !== 'active') throw new ExpeditionWorkspaceNotFoundError();
  }

  private async insertTemplateVersion(connection: PoolConnection, session: LawSession, spaceId: string, templateId: string,
    version: number, tasks: readonly TemplateTask[], questions: readonly LawTemplateQuestionInput[] = [], priority: LawExpeditionTemplatePriority = {}): Promise<void> {
    await connection.execute(`INSERT INTO law_expedition_template_versions
      (organization_id, unit_id, space_id, template_id, version_number, created_by_issuer, created_by_subject, minimum_priority, overdue_days_per_level)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, [session.tenant.organizationId, session.tenant.unitId, spaceId,
      templateId, version, session.issuer, session.subject, priority.minimumPriority ?? null, priority.overdueDaysPerLevel ?? null]);
    for (const modelId of new Set(tasks.flatMap((task) => task.taskModelId ?? []))) {
      const [found] = await connection.execute<RowDataPacket[]>(`SELECT 1 FROM law_task_models WHERE organization_id = ? AND unit_id = ? AND space_id = ?
        AND model_id = ? AND status = 'active' LIMIT 1`, [session.tenant.organizationId, session.tenant.unitId, spaceId, modelId]);
      if (!found.length) throw new TypeError('A template task follows an active task model.');
    }
    for (const [index, task] of tasks.entries()) {
      await connection.execute(`INSERT INTO law_expedition_template_version_tasks
        (organization_id, unit_id, space_id, template_id, version_number, position, title, due_in_days, entry_mode, question_position, task_model_id, starts_with_previous)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [session.tenant.organizationId, session.tenant.unitId, spaceId,
        templateId, version, index + 1, task.title, task.dueInDays, task.entry ?? 'always',
        (task.entry ?? 'always') === 'conditional' ? conditionsOf(task)[0]?.question ?? null : null, task.taskModelId ?? null, index > 0 && Boolean(task.startsWithPrevious)]);
      if ((task.entry ?? 'always') === 'conditional') {
        for (const [position, condition] of conditionsOf(task).entries()) {
          await connection.execute(`INSERT INTO law_expedition_template_task_conditions
            (organization_id, unit_id, space_id, template_id, version_number, task_position, position, question_position, expected_answer, expected_option, join_with)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [session.tenant.organizationId, session.tenant.unitId, spaceId, templateId, version,
            index + 1, position + 1, condition.question, condition.option === 1 ? 'yes' : 'no', condition.option, position === 0 ? null : condition.join ?? 'and']);
        }
      }
    }
    for (const [index, { text, options }] of questions.map(templateQuestion).entries()) {
      await connection.execute(`INSERT INTO law_expedition_template_version_questions
        (organization_id, unit_id, space_id, template_id, version_number, position, question_text) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [session.tenant.organizationId, session.tenant.unitId, spaceId, templateId, version, index + 1, text]);
      for (const [position, label] of options.entries()) {
        await connection.execute(`INSERT INTO law_expedition_template_question_options
          (organization_id, unit_id, space_id, template_id, version_number, question_position, position, label) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [session.tenant.organizationId, session.tenant.unitId, spaceId, templateId, version, index + 1, position + 1, label]);
      }
    }
  }

  /** Publicado o modelo, o rascunho de onde ele saiu não tem mais o que guardar. */
  private async closeDraft(connection: PoolConnection, session: LawSession, spaceId: string, draftId: string | undefined): Promise<void> {
    if (draftId) await connection.execute('DELETE FROM law_expedition_template_drafts WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND draft_id = ?',
      [session.tenant.organizationId, session.tenant.unitId, spaceId, draftId]);
  }

  /** Liga a tarefa ao modelo que a originou: versão, prioridade de origem e etapa. */
  private async track(connection: PoolConnection, session: LawSession, spaceId: string, taskId: string, terms: ModelTaskTerms): Promise<void> {
    await connection.execute(`INSERT INTO law_task_model_tracking
      (organization_id, unit_id, space_id, task_id, model_id, model_version_number, base_priority, days_per_level, stage_position)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, [session.tenant.organizationId, session.tenant.unitId, spaceId, taskId, terms.modelId,
      terms.version, terms.priority, terms.daysPerLevel, terms.hasStages ? 1 : null]);
  }

  /** Tarefa de expedição nascida de um modelo: pontos, ligação com o modelo e origem do prazo, para ser recontado quando a Agenda mudar. */
  private async followModel(connection: PoolConnection, session: LawSession, spaceId: string, taskId: string, terms: ModelTaskTerms): Promise<void> {
    const scope = [session.tenant.organizationId, session.tenant.unitId, spaceId];
    await connection.execute(`INSERT INTO law_work_item_production_values
      (organization_id, unit_id, space_id, work_item_id, task_points, complexity_level) VALUES (?, ?, ?, ?, ?, NULL)`, [...scope, taskId, terms.points]);
    await this.track(connection, session, spaceId, taskId, terms);
    await this.saveDeadline(connection, session, spaceId, taskId, terms.deadline);
    await syncSignatureTask(connection, session, spaceId, taskId);
  }

  /** Quem o setor indica. Sem ninguém presente que possa abrir o processo, a tarefa espera alguém ser indicado. */
  private async fromSector(connection: PoolConnection, session: LawSession, spaceId: string, sectorId: string, process: ProcessRow): Promise<{ modelSubject?: string; free?: true }> {
    const subject = await sectorAssignee(connection, session, spaceId, sectorId, process);
    return subject ? { modelSubject: subject } : { free: true };
  }

  /** Quem o modelo de tarefa aponta. `free`: o setor não tem ninguém presente, ou quem assina não pode agora, e a tarefa espera alguém ser indicado. */
  private async indicated(connection: PoolConnection, session: LawSession, spaceId: string, terms: ModelTaskTerms | undefined, actClass: string,
    process: ProcessRow): Promise<{ modelSubject?: string; free?: true }> {
    if (!terms) return {};
    const subject = terms.sectorId ? await sectorAssignee(connection, session, spaceId, terms.sectorId, process)
      : terms.rules.length ? await resolveModelAssignee(connection, session, spaceId, terms.rules, { priority: terms.priority, actClass }, process) : undefined;
    if (subject) return { modelSubject: subject };
    return terms.sectorId || terms.signature ? { free: true } : {};
  }

  private async saveDeadline(connection: PoolConnection, session: LawSession, spaceId: string, taskId: string, deadline: ModelTaskTerms['deadline'] | null): Promise<void> {
    await connection.execute(`UPDATE law_work_items SET deadline_rule = ?, deadline_started_at = ?, deadline_days = ?, deadline_defense = ?, deadline_public = ?
      WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND work_item_id = ?`,
    [deadline?.rule ?? null, deadline?.startedAt ?? null, deadline?.days ?? null, deadline?.defense ?? false, deadline?.publicTerm ?? false, session.tenant.organizationId, session.tenant.unitId, spaceId, taskId]);
  }

  /**
   * A named person is a manual allocation. Without one, the task is indicated by the type's rule
   * (the default) or by lottery, both waiting for the lead's confirmation, or is left unheld for
   * whoever executes it.
   */
  private async allocate(connection: PoolConnection, session: LawSession, spaceId: string, taskTypeId: string,
    process: ProcessRow, request: { assigneeSubject?: string; modelSubject?: string; allocation?: LawAllocationCreationMode; lotteryFallback?: boolean; free?: true }): Promise<Allocation> {
    const { organizationId, unitId } = session.tenant;
    if (request.assigneeSubject && request.allocation) throw new TypeError('A named assignee takes no allocation mode.');
    const mode = request.allocation ?? 'rule';
    if (!request.assigneeSubject && (mode === 'self_claim' || request.free)) return { subject: null, origin: null };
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

