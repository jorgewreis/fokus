import { acceptsEntries } from './control-entries.js';
import { absentSubjectsOn, unitToday } from './unit-calendar.js';
import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { LawSession } from '@fokus/auth';
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { canReadProcessInScope, type LawRole, type ProcessAccess } from './authorization.js';
import { openTaskDemand } from './allocation-rules.js';
import { registerDomainErrors, type DomainErrorMapping } from './http-errors.js';
import { lawContext } from './permission-gate.js';
import { effectiveTransitions, stageFlowProblem, STAGE_NATURES, type StageFlowInput, type StageNature } from './task-stage-flow.js';
import { recordAudit } from './audit-log.js';
import { LAW_TASK_DEADLINE_RULES } from '@fokus/contracts';
import { DEFAULT_DEADLINE_RULE, isTaskDeadlineRule, type TaskDeadlineRule } from './deadline-engine.js';

/**
 * Modelo de tarefa (REI-662). Pontuação, prioridade mínima, prazo máximo e regras de alocação pertencem ao modelo e
 * nunca são alterados na criação da expedição. Cada publicação cria uma versão imutável: tarefas novas usam a vigente
 * e as já abertas continuam com a versão com que nasceram.
 */
export const TASK_PRIORITIES = ['low', 'medium', 'high', 'urgent', 'critical'] as const;
export type TaskPriority = typeof TASK_PRIORITIES[number];

export interface TaskModelRuleConditions {
  /** Classes de ato (ex.: Mandado de citação) para as quais a regra vale. Vazio vale para todas. */
  actClasses?: readonly string[];
  priorities?: readonly TaskPriority[];
  /** A regra só serve quando o candidato tem no máximo esta quantidade de tarefas abertas. */
  maxOpenTasks?: number;
}

export interface TaskModelRuleInput {
  criterion: 'user' | 'role' | 'least_loaded';
  assigneeSubject?: string;
  role?: 'lead' | 'server';
  conditions?: TaskModelRuleConditions;
}

export type TaskModelStageNotify = 'assignee' | 'lead' | 'both' | 'nobody';
export const STAGE_NOTIFY: readonly TaskModelStageNotify[] = ['assignee', 'lead', 'both', 'nobody'];

/** Etapa do fluxo do modelo. Concluída (final) e Cancelada (sempre disponível) não entram na lista. */
export interface TaskModelStageInput extends StageFlowInput {
  name: string;
  maximumDays: number;
  notify: TaskModelStageNotify;
}

export interface TaskModelInput {
  name: string;
  points: number;
  minimumPriority: TaskPriority;
  maximumDays: number;
  /** Como o prazo máximo é contado (REI-841): dias corridos (CPP_798, padrão), úteis (CPC_219) ou conforme a competência do processo. */
  deadlineRule?: TaskDeadlineRule;
  /** Prazo da defesa: conta em dobro no processo com Defensor público. */
  defenseTerm?: boolean;
  /** Prazo do ente público ou do Ministério Público: conta em dobro nas competências que seguem o CPC. */
  publicTerm?: boolean;
  /** Dias de atraso para a prioridade subir um nível. Padrão 5. */
  overdueDaysPerLevel?: number;
  /** Tipo de documento que a tarefa numera ao ser concluída. */
  numberTypeId?: string | null;
  /** Setor que recebe a tarefa. Com ele, não há regras de alocação. */
  sectorId?: string | null;
  /** A tarefa é a assinatura: quem assina é o responsável. */
  isSignature?: boolean;
  /** Lista de controle que recebe as pessoas indicadas ao concluir a tarefa. */
  controlListId?: string | null;
  /** Avaliadas em ordem: a primeira cuja condição servir define o único responsável. */
  rules: readonly TaskModelRuleInput[];
  /** Ordenadas: a tarefa nasce na primeira. Vazia mantém o fluxo padrão. */
  stages?: readonly TaskModelStageInput[];
}

export interface TaskModelVersion {
  number: number;
  publishedAt: string;
  points: number;
  minimumPriority: TaskPriority;
  maximumDays: number;
  deadlineRule: TaskDeadlineRule;
  defenseTerm: boolean;
  publicTerm: boolean;
  overdueDaysPerLevel: number;
  numberTypeId: string | null;
  sectorId: string | null;
  isSignature: boolean;
  controlListId: string | null;
  rules: readonly (TaskModelRuleInput & { position: number })[];
  stages: readonly (TaskModelStageInput & { position: number; nature: StageNature; transitions: readonly number[] })[];
}

export interface TaskModel {
  id: string;
  name: string;
  status: 'active' | 'archived' | 'pending_review';
  currentVersion: number;
  versions: readonly TaskModelVersion[];
}

export class TaskModelNotFoundError extends Error {}
export class TaskModelInvalidError extends Error {}
export class TaskModelAssigneeNotFoundError extends Error {}
export class TaskModelNameTakenError extends Error {}
/** Modelo de tarefa que um modelo de expedição ativo ainda usa: arquivá-lo deixaria a expedição criar tarefa sem regra. */
export class TaskModelInUseError extends Error {}

const text = (value: unknown, limit: number): value is string =>
  typeof value === 'string' && value.length >= 1 && value.length <= limit && value.trim() === value;

/** Valida o modelo antes de gravar qualquer coisa. Lança TaskModelInvalidError. */
export function validateTaskModel(input: TaskModelInput): void {
  const bad = (reason: string): never => { throw new TaskModelInvalidError(reason); };
  if (!text(input.name, 160)) bad('name');
  if (!Number.isInteger(input.points) || input.points < 1 || input.points > 5) bad('points');
  if (!TASK_PRIORITIES.includes(input.minimumPriority)) bad('minimumPriority');
  if (!Number.isInteger(input.maximumDays) || input.maximumDays < 1 || input.maximumDays > 3650) bad('maximumDays');
  if (input.deadlineRule !== undefined && !isTaskDeadlineRule(input.deadlineRule)) bad('deadlineRule');
  // O prazo é de um só: marcado como dos dois, a tela não saberia dizer por que dobrou.
  if (input.defenseTerm && input.publicTerm) bad('termOwner');
  const escalation = input.overdueDaysPerLevel ?? 5;
  if (!Number.isInteger(escalation) || escalation < 1 || escalation > 90) bad('overdueDaysPerLevel');
  if (input.rules.length > 20 || (input.sectorId && input.rules.length)) bad('rules');
  const stages = input.stages ?? [];
  if (stages.length > 20) bad('stages');
  for (const stage of stages) {
    if (!text(stage.name, 80)) bad('stage.name');
    if (!Number.isInteger(stage.maximumDays) || stage.maximumDays < 1 || stage.maximumDays > 90) bad('stage.maximumDays');
    if (!STAGE_NOTIFY.includes(stage.notify)) bad('stage.notify');
  }
  if (new Set(stages.map((stage) => stage.name.toLowerCase())).size !== stages.length) bad('stage.name');
  const flowProblem = stageFlowProblem(stages);
  if (flowProblem) bad(flowProblem);
  // O prazo máximo de execução da tarefa cobre o tempo de todas as etapas somadas.
  if (stages.reduce((total, stage) => total + stage.maximumDays, 0) > input.maximumDays) bad('stages.total');
  for (const rule of input.rules) {
    if (rule.criterion === 'user') {
      if (!text(rule.assigneeSubject, 255) || rule.role !== undefined) bad('rule.user');
    } else if (rule.criterion === 'role') {
      if (rule.assigneeSubject !== undefined || (rule.role !== 'lead' && rule.role !== 'server')) bad('rule.role');
    } else if (rule.criterion === 'least_loaded') {
      if (rule.assigneeSubject !== undefined || (rule.role !== undefined && rule.role !== 'lead' && rule.role !== 'server')) bad('rule.least_loaded');
    } else bad('rule.criterion');
    const conditions = rule.conditions ?? {};
    if (conditions.actClasses?.some((entry) => !text(entry, 120)) || (conditions.actClasses?.length ?? 0) > 30) bad('conditions.actClasses');
    if (conditions.priorities?.some((entry) => !TASK_PRIORITIES.includes(entry))) bad('conditions.priorities');
    if (conditions.maxOpenTasks !== undefined && (!Number.isInteger(conditions.maxOpenTasks) || conditions.maxOpenTasks < 0 || conditions.maxOpenTasks > 999)) {
      bad('conditions.maxOpenTasks');
    }
  }
}

/** Prioridade efetiva ao criar: a maior entre a da expedição e o piso do modelo. */
export function effectivePriority(expedition: TaskPriority, floor: TaskPriority): TaskPriority {
  return TASK_PRIORITIES[Math.max(TASK_PRIORITIES.indexOf(expedition), TASK_PRIORITIES.indexOf(floor))]!;
}

/**
 * Prioridade com a subida por atraso: a cada `daysPerLevel` dias corridos vencidos sobe um nível, até o máximo.
 * Nunca fica abaixo do piso do modelo nem da prioridade que a tarefa já tinha.
 */
export function escalatedPriority(base: TaskPriority, overdueDays: number, daysPerLevel: number): TaskPriority {
  if (!Number.isFinite(overdueDays) || overdueDays <= 0) return base;
  const levels = Math.floor(overdueDays / daysPerLevel);
  return TASK_PRIORITIES[Math.min(TASK_PRIORITIES.length - 1, TASK_PRIORITIES.indexOf(base) + levels)]!;
}

/**
 * Quem a regra do modelo indica: as regras são avaliadas em ordem e a primeira cuja condição servir define o único
 * responsável. A classe do ato é comparada com a origem da expedição, sem diferenciar maiúsculas. Quem não é mais
 * membro ativo, ou não pode ler o processo, nunca é indicado. Sem regra que sirva, devolve undefined.
 */
export async function resolveModelAssignee(connection: Pool | PoolConnection, session: LawSession, spaceId: string,
  rules: readonly TaskModelRuleInput[], context: { priority: TaskPriority; actClass: string },
  process: ProcessAccess & { processId: string }): Promise<string | undefined> {
  const { organizationId, unitId } = session.tenant;
  const demand = openTaskDemand(session);
  const [members] = await connection.execute<Array<RowDataPacket & { subject: string; role: LawRole; openTasks: number }>>(
    `SELECT r.subject AS subject, r.role_code AS role, COALESCE(demand.open_tasks, 0) AS openTasks FROM law_user_unit_roles AS r
      JOIN law_user_unit_assignments AS a ON a.issuer = r.issuer AND a.subject = r.subject
        AND a.organization_id = r.organization_id AND a.unit_id = r.unit_id AND a.status = 'active'
      LEFT JOIN (${demand.sql}) AS demand ON demand.subject = r.subject
      WHERE r.organization_id = ? AND r.unit_id = ? AND r.issuer = ? AND r.status = 'active'
      ORDER BY COALESCE(demand.open_tasks, 0), r.subject`, [...demand.values, organizationId, unitId, session.issuer]);
  const profiles = new Map<string, Set<string>>();
  const [profileRows] = await connection.execute<Array<RowDataPacket & { subject: string; role: string }>>(
    `SELECT subject, role_code AS role FROM law_user_unit_role_profiles WHERE organization_id = ? AND unit_id = ? AND issuer = ?`,
    [organizationId, unitId, session.issuer]);
  for (const row of profileRows) profiles.set(row.subject, (profiles.get(row.subject) ?? new Set()).add(row.role));
  const actClass = context.actClass.trim().toLowerCase();
  // Quem está afastado hoje nunca é indicado (REI-718).
  const absent = await absentSubjectsOn(connection, session.tenant, await unitToday(connection, session.tenant));
  for (const rule of rules) {
    const conditions = rule.conditions ?? {};
    if (conditions.actClasses?.length && !conditions.actClasses.some((entry) => entry.trim().toLowerCase() === actClass)) continue;
    if (conditions.priorities?.length && !conditions.priorities.includes(context.priority)) continue;
    const candidates = members.filter((member) => {
      if (absent.has(member.subject)) return false;
      if (rule.criterion === 'user') return member.subject === rule.assigneeSubject;
      if (!rule.role) return true;
      return profiles.get(member.subject)?.has(rule.role) ?? false;
    });
    for (const candidate of candidates) {
      if (conditions.maxOpenTasks !== undefined && Number(candidate.openTasks) > conditions.maxOpenTasks) continue;
      if (await canReadProcessInScope(connection, process, { ...session, subject: candidate.subject }, candidate.role)) return candidate.subject;
    }
  }
  return undefined;
}

type ModelRow = RowDataPacket & { id: string; name: string; status: TaskModel['status']; currentVersion: number };
type VersionRow = RowDataPacket & {
  modelId: string; number: number; publishedAt: Date | string; points: number; minimumPriority: TaskPriority;
  maximumDays: number; overdueDaysPerLevel: number; deadlineRule?: string | null; defenseTerm: number; publicTerm: number; numberTypeId: string | null; sectorId: string | null; isSignature: number; controlListId: string | null;
};
type RuleRow = RowDataPacket & {
  modelId: string; version: number; position: number; criterion: TaskModelRuleInput['criterion'];
  assigneeSubject: string | null; role: 'lead' | 'server' | null; conditions: TaskModelRuleConditions | string;
};

type StageRow = RowDataPacket & { modelId: string; version: number; position: number; name: string; maximumDays: number; notify: TaskModelStageNotify;
  nature: StageNature; transitions: number[] | string | null };
const storedTransitions = (value: number[] | string | null): number[] | null => value === null ? null : (typeof value === 'string' ? JSON.parse(value) as number[] : value);

const iso = (value: Date | string): string => value instanceof Date ? value.toISOString() : new Date(value).toISOString();

export class TaskModelService {
  constructor(private readonly pool: Pool) {}

  /** Quem já está em uma transação passa a conexão dela: pedir outra ao pool, com todas em uso, travaria a API. */
  async list(session: LawSession, spaceId: string, db: Pick<Pool, 'execute'> | Pick<PoolConnection, 'execute'> = this.pool): Promise<TaskModel[]> {
    const scope = [session.tenant.organizationId, session.tenant.unitId, spaceId];
    const [models] = await db.execute<ModelRow[]>(`SELECT model_id AS id, name, status, current_version_number AS currentVersion
      FROM law_task_models WHERE organization_id = ? AND unit_id = ? AND space_id = ? ORDER BY name`, scope);
    const [versions] = await db.execute<VersionRow[]>(`SELECT model_id AS modelId, version_number AS number, published_at AS publishedAt,
      points, minimum_priority AS minimumPriority, maximum_days AS maximumDays, overdue_days_per_level AS overdueDaysPerLevel,
      deadline_rule AS deadlineRule, defense_term AS defenseTerm, public_term AS publicTerm, number_type_id AS numberTypeId, performer_sector_id AS sectorId, is_signature AS isSignature, control_list_id AS controlListId
      FROM law_task_model_versions WHERE organization_id = ? AND unit_id = ? AND space_id = ? ORDER BY model_id, version_number`, scope);
    const [rules] = await db.execute<RuleRow[]>(`SELECT model_id AS modelId, version_number AS version, position, criterion,
      assignee_subject AS assigneeSubject, role_code AS role, conditions_json AS conditions
      FROM law_task_model_allocation_rules WHERE organization_id = ? AND unit_id = ? AND space_id = ? ORDER BY model_id, version_number, position`, scope);
    const [stages] = await db.execute<StageRow[]>(`SELECT model_id AS modelId, version_number AS version, position, name,
      maximum_days AS maximumDays, notify, nature, transitions FROM law_task_model_stages
      WHERE organization_id = ? AND unit_id = ? AND space_id = ? ORDER BY model_id, version_number, position`, scope);
    return models.map((model) => ({
      id: model.id, name: model.name, status: model.status, currentVersion: Number(model.currentVersion),
      versions: versions.filter((version) => version.modelId === model.id).map((version) => ({
        number: Number(version.number), publishedAt: iso(version.publishedAt), points: Number(version.points),
        minimumPriority: version.minimumPriority, maximumDays: Number(version.maximumDays),
        deadlineRule: isTaskDeadlineRule(version.deadlineRule) ? version.deadlineRule : DEFAULT_DEADLINE_RULE, defenseTerm: Boolean(Number(version.defenseTerm)), publicTerm: Boolean(Number(version.publicTerm)),
        overdueDaysPerLevel: Number(version.overdueDaysPerLevel), numberTypeId: version.numberTypeId ?? null, sectorId: version.sectorId ?? null, isSignature: Boolean(version.isSignature), controlListId: version.controlListId ?? null,
        stages: (() => {
          const own = stages.filter((stage) => stage.modelId === model.id && Number(stage.version) === Number(version.number));
          return own.map((stage) => ({
            position: Number(stage.position), name: stage.name, maximumDays: Number(stage.maximumDays), notify: stage.notify,
            nature: stage.nature,
            transitions: effectiveTransitions(Number(stage.position), own.length, storedTransitions(stage.transitions)),
          }));
        })(),
        rules: rules.filter((rule) => rule.modelId === model.id && Number(rule.version) === Number(version.number)).map((rule) => ({
          position: Number(rule.position), criterion: rule.criterion,
          ...(rule.assigneeSubject ? { assigneeSubject: rule.assigneeSubject } : {}),
          ...(rule.role ? { role: rule.role } : {}),
          conditions: typeof rule.conditions === 'string' ? JSON.parse(rule.conditions) as TaskModelRuleConditions : rule.conditions,
        })),
      })),
    }));
  }

  async create(session: LawSession, spaceId: string, input: TaskModelInput): Promise<TaskModel> {
    validateTaskModel(input);
    const modelId = randomUUID();
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      await this.requireActiveSpace(connection, session, spaceId);
      await this.requireFreeName(connection, session, spaceId, input.name, modelId);
      try {
        await connection.execute(`INSERT INTO law_task_models (organization_id, unit_id, space_id, model_id, name, current_version_number)
          VALUES (?, ?, ?, ?, ?, 1)`, [session.tenant.organizationId, session.tenant.unitId, spaceId, modelId, input.name]);
      } catch (error) {
        if ((error as { code?: string }).code === 'ER_DUP_ENTRY') throw new TaskModelNameTakenError();
        throw error;
      }
      await this.insertVersion(connection, session, spaceId, modelId, 1, input);
      await this.audit(connection, session, 'work.task_model.published', modelId, { version: 1, points: input.points, rules: input.rules.length });
      await connection.commit();
    } catch (error) { await connection.rollback(); throw error; } finally { connection.release(); }
    return this.get(session, spaceId, modelId);
  }

  /** Publica uma nova versão. As tarefas já abertas seguem com a versão com que nasceram. */
  async publishVersion(session: LawSession, spaceId: string, modelId: string, input: TaskModelInput): Promise<TaskModel> {
    validateTaskModel(input);
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      await this.requireActiveSpace(connection, session, spaceId);
      const [rows] = await connection.execute<ModelRow[]>(`SELECT model_id AS id, name, status, current_version_number AS currentVersion
        FROM law_task_models WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND model_id = ? LIMIT 1 FOR UPDATE`,
      [session.tenant.organizationId, session.tenant.unitId, spaceId, modelId]);
      const model = rows[0];
      if (!model || model.status === 'archived') throw new TaskModelNotFoundError();
      if (input.name !== model.name) {
        await this.requireFreeName(connection, session, spaceId, input.name, modelId);
        await this.bindByName(connection, session, spaceId, modelId, model.name);
      }
      const next = Number(model.currentVersion) + 1;
      await this.insertVersion(connection, session, spaceId, modelId, next, input);
      await connection.execute(`UPDATE law_task_models SET name = ?, status = 'active', current_version_number = ?
        WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND model_id = ?`,
      [input.name, next, session.tenant.organizationId, session.tenant.unitId, spaceId, modelId]);
      await this.audit(connection, session, 'work.task_model.published', modelId, { version: next, points: input.points, rules: input.rules.length });
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      if ((error as { code?: string }).code === 'ER_DUP_ENTRY') throw new TaskModelNameTakenError();
      throw error;
    } finally { connection.release(); }
    return this.get(session, spaceId, modelId);
  }

  async archive(session: LawSession, spaceId: string, modelId: string): Promise<void> {
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      await this.requireActiveSpace(connection, session, spaceId);
      const [using] = await connection.execute<RowDataPacket[]>(`SELECT 1 FROM law_expedition_template_version_tasks AS task
        JOIN law_expedition_templates AS template ON template.organization_id = task.organization_id AND template.unit_id = task.unit_id
          AND template.space_id = task.space_id AND template.template_id = task.template_id AND template.current_version_number = task.version_number
        LEFT JOIN law_task_models AS model ON model.organization_id = task.organization_id AND model.unit_id = task.unit_id
          AND model.space_id = task.space_id AND model.model_id = ? AND model.status = 'active'
        WHERE task.organization_id = ? AND task.unit_id = ? AND task.space_id = ? AND template.status = 'active'
          AND (task.task_model_id = ? OR (task.task_model_id IS NULL AND task.title = model.name)) LIMIT 1`,
      [modelId, session.tenant.organizationId, session.tenant.unitId, spaceId, modelId]);
      if (using.length) throw new TaskModelInUseError();
      const [result] = await connection.execute<RowDataPacket[] & { affectedRows: number }>(`UPDATE law_task_models SET status = 'archived'
        WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND model_id = ? AND status <> 'archived'`,
      [session.tenant.organizationId, session.tenant.unitId, spaceId, modelId]);
      if (!(result as unknown as { affectedRows: number }).affectedRows) throw new TaskModelNotFoundError();
      await this.audit(connection, session, 'work.task_model.archived', modelId, {});
      await connection.commit();
    } catch (error) { await connection.rollback(); throw error; } finally { connection.release(); }
  }

  /**
   * Migração dos modelos de expedição atuais: cada título de tarefa distinto vira um modelo de tarefa pendente de revisão,
   * com o prazo atual como prazo máximo, pontuação 1, prioridade mínima Baixa e sem regra de alocação.
   * É idempotente por título: repetir a chamada só cria o que falta.
   */
  async migrateFromExpeditionTemplates(session: LawSession, spaceId: string): Promise<{ created: number; existing: number }> {
    const scope = [session.tenant.organizationId, session.tenant.unitId, spaceId];
    const [tasks] = await this.pool.execute<Array<RowDataPacket & { title: string; days: number }>>(`SELECT task.title, MAX(task.due_in_days) AS days
      FROM law_expedition_template_version_tasks AS task
      JOIN law_expedition_templates AS template ON template.organization_id = task.organization_id AND template.unit_id = task.unit_id
        AND template.space_id = task.space_id AND template.template_id = task.template_id AND template.current_version_number = task.version_number
      WHERE task.organization_id = ? AND task.unit_id = ? AND task.space_id = ? AND template.status = 'active'
      GROUP BY task.title ORDER BY task.title`, scope);
    let created = 0; let existing = 0;
    for (const task of tasks) {
      const connection = await this.pool.getConnection();
      try {
        await connection.beginTransaction();
        await this.requireActiveSpace(connection, session, spaceId);
        const [found] = await connection.execute<RowDataPacket[]>(`SELECT 1 FROM law_task_models
          WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND source_template_title = ? LIMIT 1`, [...scope, task.title]);
        if (found.length) { existing += 1; await connection.rollback(); continue; }
        const modelId = randomUUID();
        await connection.execute(`INSERT INTO law_task_models
          (organization_id, unit_id, space_id, model_id, name, status, current_version_number, source_template_title)
          VALUES (?, ?, ?, ?, ?, 'pending_review', 1, ?)`, [...scope, modelId, task.title.slice(0, 160), task.title]);
        await this.insertVersion(connection, session, spaceId, modelId, 1, {
          name: task.title, points: 1, minimumPriority: 'low', maximumDays: Number(task.days), rules: [],
        });
        await this.audit(connection, session, 'work.task_model.migrated', modelId, { sourceTemplateTitle: task.title });
        await connection.commit();
        created += 1;
      } catch (error) {
        await connection.rollback();
        // Dois modelos de expedição com títulos que só diferem após 160 caracteres colidem pelo nome: segue sem criar.
        if ((error as { code?: string }).code === 'ER_DUP_ENTRY') { existing += 1; continue; }
        throw error;
      } finally { connection.release(); }
    }
    return { created, existing };
  }

  private async get(session: LawSession, spaceId: string, modelId: string): Promise<TaskModel> {
    const model = (await this.list(session, spaceId)).find((item) => item.id === modelId);
    if (!model) throw new TaskModelNotFoundError();
    return model;
  }

  private async insertVersion(connection: PoolConnection, session: LawSession, spaceId: string, modelId: string, version: number, input: TaskModelInput): Promise<void> {
    const scope = [session.tenant.organizationId, session.tenant.unitId, spaceId, modelId, version];
    if (input.numberTypeId) {
      const [types] = await connection.execute<RowDataPacket[]>('SELECT 1 FROM law_document_types WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND type_id = ? LIMIT 1',
        [session.tenant.organizationId, session.tenant.unitId, spaceId, input.numberTypeId]);
      if (!types.length) throw new TaskModelInvalidError('numberTypeId');
    }
    if (input.sectorId) {
      const [sectors] = await connection.execute<RowDataPacket[]>(`SELECT 1 FROM law_sectors WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND sector_id = ? AND status = 'active' LIMIT 1`,
        [session.tenant.organizationId, session.tenant.unitId, spaceId, input.sectorId]);
      if (!sectors.length) throw new TaskModelInvalidError('sectorId');
    }
    if (input.controlListId && !await acceptsEntries(connection, session, input.controlListId)) throw new TaskModelInvalidError('controlListId');
    await connection.execute(`INSERT INTO law_task_model_versions
      (organization_id, unit_id, space_id, model_id, version_number, points, minimum_priority, maximum_days, overdue_days_per_level,
       created_by_issuer, created_by_subject, deadline_rule, number_type_id, performer_sector_id, is_signature, control_list_id, defense_term, public_term) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [...scope, input.points, input.minimumPriority, input.maximumDays, input.overdueDaysPerLevel ?? 5, session.issuer, session.subject,
      input.deadlineRule ?? DEFAULT_DEADLINE_RULE, input.numberTypeId ?? null, input.sectorId ?? null, input.isSignature ?? false, input.controlListId ?? null, input.defenseTerm ?? false, input.publicTerm ?? false]);
    for (const [index, rule] of input.rules.entries()) {
      if (rule.criterion === 'user') {
        const [people] = await connection.execute<RowDataPacket[]>(`SELECT 1 FROM law_user_unit_assignments
          WHERE issuer = ? AND subject = ? AND organization_id = ? AND unit_id = ? LIMIT 1`,
        [session.issuer, rule.assigneeSubject ?? null, session.tenant.organizationId, session.tenant.unitId]);
        if (!people.length) throw new TaskModelAssigneeNotFoundError();
      }
      await connection.execute(`INSERT INTO law_task_model_allocation_rules
        (organization_id, unit_id, space_id, model_id, version_number, position, criterion, assignee_issuer, assignee_subject, role_code, conditions_json)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [...scope, index + 1, rule.criterion,
        rule.criterion === 'user' ? session.issuer : null, rule.criterion === 'user' ? rule.assigneeSubject ?? null : null,
        rule.role ?? null, JSON.stringify(rule.conditions ?? {})]);
    }
    for (const [index, stage] of (input.stages ?? []).entries()) {
      await connection.execute(`INSERT INTO law_task_model_stages
        (organization_id, unit_id, space_id, model_id, version_number, position, name, maximum_days, notify, nature, transitions)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [...scope, index + 1, stage.name, stage.maximumDays, stage.notify,
        stage.nature ?? 'common', stage.transitions ? JSON.stringify(stage.transitions) : null]);
    }
  }

  private async audit(connection: PoolConnection, session: LawSession, action: string, resourceId: string, eventData: Record<string, unknown>): Promise<void> {
    await recordAudit(connection, session, { action: action, resourceType: 'task_model', resourceId: resourceId, data: eventData });
  }

  /** Dois modelos em uso com o mesmo nome não se distinguem em lista nenhuma. */
  private async requireFreeName(connection: PoolConnection, session: LawSession, spaceId: string, name: string, modelId: string): Promise<void> {
    const [taken] = await connection.execute<RowDataPacket[]>(`SELECT 1 FROM law_task_models WHERE organization_id = ? AND unit_id = ? AND space_id = ?
      AND name = ? AND model_id <> ? AND status <> 'archived' LIMIT 1`, [session.tenant.organizationId, session.tenant.unitId, spaceId, name, modelId]);
    if (taken.length) throw new TaskModelNameTakenError();
  }

  /** Antes de trocar o nome, as tarefas de modelo ainda ligadas pelo nome antigo passam a apontar para o identificador (migração 089). */
  private async bindByName(connection: PoolConnection, session: LawSession, spaceId: string, modelId: string, name: string): Promise<void> {
    await connection.execute(`UPDATE law_expedition_template_version_tasks SET task_model_id = ? WHERE organization_id = ? AND unit_id = ?
      AND space_id = ? AND title = ? AND task_model_id IS NULL`, [modelId, session.tenant.organizationId, session.tenant.unitId, spaceId, name]);
  }

  private async requireActiveSpace(connection: PoolConnection, session: LawSession, spaceId: string): Promise<void> {
    const [spaces] = await connection.execute<Array<RowDataPacket & { status: string }>>(`SELECT status FROM law_work_spaces
      WHERE organization_id = ? AND unit_id = ? AND space_id = ? LIMIT 1 FOR UPDATE`,
    [session.tenant.organizationId, session.tenant.unitId, spaceId]);
    if (spaces[0]?.status !== 'active') throw new TaskModelNotFoundError();
  }
}

const spaceParams = {
  type: 'object', additionalProperties: false, required: ['spaceId'],
  properties: { spaceId: { type: 'string', minLength: 1, maxLength: 64 } },
} as const;
const modelParams = {
  type: 'object', additionalProperties: false, required: ['spaceId', 'modelId'],
  properties: { spaceId: { type: 'string', minLength: 1, maxLength: 64 }, modelId: { type: 'string', format: 'uuid' } },
} as const;
const ruleSchema = {
  type: 'object', additionalProperties: false, required: ['criterion'], properties: {
    criterion: { type: 'string', enum: ['user', 'role', 'least_loaded'] },
    assigneeSubject: { type: 'string', minLength: 1, maxLength: 255 },
    role: { type: 'string', enum: ['lead', 'server'] },
    conditions: { type: 'object', additionalProperties: false, properties: {
      actClasses: { type: 'array', maxItems: 30, items: { type: 'string', minLength: 1, maxLength: 120 } },
      priorities: { type: 'array', maxItems: 5, items: { type: 'string', enum: [...TASK_PRIORITIES] } },
      maxOpenTasks: { type: 'integer', minimum: 0, maximum: 999 },
    } },
  },
} as const;
const stageSchema = {
  type: 'object', additionalProperties: false, required: ['name', 'maximumDays', 'notify'], properties: {
    name: { type: 'string', minLength: 1, maxLength: 80 },
    maximumDays: { type: 'integer', minimum: 1, maximum: 90 },
    notify: { type: 'string', enum: [...STAGE_NOTIFY] },
    nature: { type: 'string', enum: [...STAGE_NATURES] },
    transitions: { type: 'array', minItems: 1, maxItems: 21, items: { type: 'integer', minimum: 0, maximum: 20 } },
  },
} as const;
const bodySchema = {
  type: 'object', additionalProperties: false, required: ['name', 'points', 'minimumPriority', 'maximumDays', 'rules'], properties: {
    name: { type: 'string', minLength: 1, maxLength: 160 },
    points: { type: 'integer', minimum: 1, maximum: 5 },
    minimumPriority: { type: 'string', enum: [...TASK_PRIORITIES] },
    maximumDays: { type: 'integer', minimum: 1, maximum: 3650 },
    deadlineRule: { type: 'string', enum: [...LAW_TASK_DEADLINE_RULES] },
    defenseTerm: { type: 'boolean' },
    publicTerm: { type: 'boolean' },
    overdueDaysPerLevel: { type: 'integer', minimum: 1, maximum: 90 },
    numberTypeId: { anyOf: [{ type: 'string', format: 'uuid' }, { type: 'null' }] },
    sectorId: { anyOf: [{ type: 'string', format: 'uuid' }, { type: 'null' }] },
    isSignature: { type: 'boolean' },
    controlListId: { anyOf: [{ type: 'string', format: 'uuid' }, { type: 'null' }] },
    rules: { type: 'array', maxItems: 20, items: ruleSchema },
    stages: { type: 'array', maxItems: 20, items: stageSchema },
  },
} as const;

/** Erros do modelo de tarefa traduzidos pelo handler central (http-errors.ts). */
export const taskModelErrors: readonly DomainErrorMapping[] = [
  [TaskModelNotFoundError, 404, 'task_model_not_found'],
  [TaskModelInvalidError, 422, 'invalid_task_model'],
  [TaskModelAssigneeNotFoundError, 422, 'invalid_assignee'],
  [TaskModelNameTakenError, 409, 'task_model_name_taken'],
  [TaskModelInUseError, 409, 'task_model_in_use'],
];

export function registerTaskModelRoutes(app: FastifyInstance, pool: Pool): void {
  const service = new TaskModelService(pool);
  registerDomainErrors(app, taskModelErrors);

  app.get<{ Params: { spaceId: string } }>('/workspaces/:spaceId/task-models', {
    schema: { params: spaceParams }, config: { permission: 'work.read' },
  }, async (request) => service.list(lawContext(request).session, request.params.spaceId));

  app.post<{ Params: { spaceId: string }; Body: TaskModelInput }>('/workspaces/:spaceId/task-models', {
    schema: { params: spaceParams, body: bodySchema }, config: { permission: 'work.catalog.manage' },
  }, async (request, reply) => reply.code(201).send(await service.create(lawContext(request).session, request.params.spaceId, request.body)));

  app.put<{ Params: { spaceId: string; modelId: string }; Body: TaskModelInput }>('/workspaces/:spaceId/task-models/:modelId', {
    schema: { params: modelParams, body: bodySchema }, config: { permission: 'work.catalog.manage' },
  }, async (request) => service.publishVersion(lawContext(request).session, request.params.spaceId, request.params.modelId, request.body));

  app.delete<{ Params: { spaceId: string; modelId: string } }>('/workspaces/:spaceId/task-models/:modelId', {
    schema: { params: modelParams }, config: { permission: 'work.catalog.manage' },
  }, async (request, reply) => {
    await service.archive(lawContext(request).session, request.params.spaceId, request.params.modelId);
    return reply.code(204).send();
  });

  app.post<{ Params: { spaceId: string } }>('/workspaces/:spaceId/task-models/migrate-from-templates', {
    schema: { params: spaceParams }, config: { permission: 'work.catalog.manage' },
  }, async (request) => service.migrateFromExpeditionTemplates(lawContext(request).session, request.params.spaceId));
}
