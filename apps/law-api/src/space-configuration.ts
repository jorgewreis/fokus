import { randomUUID } from 'node:crypto';
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { LawSession } from '@fokus/auth';
import { fieldConditionFieldIds, type LawFieldCondition, type LawFieldMoment } from '@fokus/contracts';
import { hasLawPermission } from './authorization.js';
import {
  requireCode, requireFieldCondition, requireFieldMoment, requireFieldOptions, requireFieldType, requireName, requireStageCategory, requireTransitionTable, requireUniqueIds,
  SpaceConfigurationInvalidError, type ConfigurableFieldType, type ConfigurableStageCategory, type FieldOptionInput,
} from './space-configuration-rules.js';

/**
 * Configuração de espaços (REI-516): etapas, tipos de item e campos personalizados.
 * Cada alteração cria uma nova versão da configuração do espaço, registrada na mesma transação
 * e na auditoria. Itens existentes mantêm workflow, etapa e tipo de origem: só etapas novas e
 * tipos novos valem para itens criados depois.
 */
export class SpaceConfigurationNotFoundError extends Error {}
export class SpaceConfigurationConflictError extends Error {
  constructor(readonly code: string) { super(code); }
}
export { SpaceConfigurationInvalidError };

type Queryable = Pool | PoolConnection;

/** mysql2 devolve colunas JSON já decodificadas; texto só aparece em drivers ou bancos sem tipo JSON. */
const parseJson = <T,>(value: unknown): T => (typeof value === 'string' ? JSON.parse(value) : value) as T;

interface StageRow extends RowDataPacket { id: string; workflowId: string; code: string; name: string; category: string; position: number; terminal: number; itemCount: number }
interface TransitionRow extends RowDataPacket { code: string; fromStageId: string; toStageId: string; name: string }
interface TypeRow extends RowDataPacket { id: string; code: string; name: string; workflowId: string; requiresAssignee: number; requiresDueDate: number; status: string; itemCount: number }
interface FieldRow extends RowDataPacket { id: string; code: string; name: string; fieldType: ConfigurableFieldType; isRequired: number; status: string; definitionJson: unknown }
interface VersionRow extends RowDataPacket { number: number; action: string; resourceType: string; resourceId: string; summary: unknown; actorSubject: string; createdAt: Date }

export interface SpaceConfiguration {
  version: number;
  workflows: Array<{
    id: string; code: string; name: string;
    stages: Array<{ id: string; code: string; name: string; category: string; position: number; terminal: boolean; itemCount: number }>;
    transitions: Array<{ code: string; fromStageId: string; toStageId: string; name: string }>;
  }>;
  itemTypes: Array<{ id: string; code: string; name: string; workflowId: string; requiresAssignee: boolean; requiresDueDate: boolean; status: string; itemCount: number }>;
  customFields: Array<{ id: string; code: string; name: string; fieldType: string; isRequired: boolean; moment: LawFieldMoment; visibleWhen: LawFieldCondition | null; status: string; options: FieldOptionInput[]; itemTypeIds: string[] }>;
  versions: Array<{ number: number; action: string; resourceType: string; resourceId: string; summary: Record<string, unknown>; actorSubject: string; createdAt: string }>;
}

/** Códigos do modelo inicial de tarefas, exigidos pela criação de expedições e tarefas. */
const PRESET_TYPE_CODES = ['task', 'expedition', 'determination'];

export class SpaceConfigurationService {
  constructor(private readonly pool: Pool) {}

  async read(session: LawSession, spaceId: string): Promise<SpaceConfiguration> {
    const { organizationId, unitId } = session.tenant;
    const [spaces] = await this.pool.execute<RowDataPacket[]>(`SELECT configuration_version AS version, status
      FROM law_work_spaces WHERE organization_id = ? AND unit_id = ? AND space_id = ? LIMIT 1`, [organizationId, unitId, spaceId]);
    if (!spaces[0] || spaces[0].status !== 'active') throw new SpaceConfigurationNotFoundError();

    const [workflows] = await this.pool.execute<RowDataPacket[]>(`SELECT workflow_id AS id, code, name FROM law_workflows
      WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND status = 'active' ORDER BY code`, [organizationId, unitId, spaceId]);
    const [stages] = await this.pool.execute<StageRow[]>(`SELECT s.state_id AS id, s.workflow_id AS workflowId, s.code, s.name,
      s.category, s.position, s.is_terminal AS terminal,
      (SELECT COUNT(*) FROM law_work_items AS wi WHERE wi.organization_id = s.organization_id AND wi.unit_id = s.unit_id
        AND wi.space_id = s.space_id AND wi.state_id = s.state_id) AS itemCount
      FROM law_workflow_states AS s WHERE s.organization_id = ? AND s.unit_id = ? AND s.space_id = ? ORDER BY s.workflow_id, s.position`,
    [organizationId, unitId, spaceId]);
    const [transitions] = await this.pool.execute<TransitionRow[]>(`SELECT workflow_id AS workflowId, code, from_state_id AS fromStageId,
      to_state_id AS toStageId, name FROM law_workflow_transitions WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND valid_to IS NULL`,
    [organizationId, unitId, spaceId]);
    const [types] = await this.pool.execute<TypeRow[]>(`SELECT t.item_type_id AS id, t.code, t.name, t.workflow_id AS workflowId,
      t.requires_assignee AS requiresAssignee, t.requires_due_date AS requiresDueDate, t.status,
      (SELECT COUNT(*) FROM law_work_items AS wi WHERE wi.organization_id = t.organization_id AND wi.unit_id = t.unit_id
        AND wi.space_id = t.space_id AND wi.item_type_id = t.item_type_id) AS itemCount
      FROM law_work_item_types AS t WHERE t.organization_id = ? AND t.unit_id = ? AND t.space_id = ? ORDER BY t.code`,
    [organizationId, unitId, spaceId]);
    const [fields] = await this.pool.execute<FieldRow[]>(`SELECT field_id AS id, code, name, field_type AS fieldType,
      is_required AS isRequired, status, definition_json AS definitionJson
      FROM law_custom_field_definitions WHERE organization_id = ? AND unit_id = ? AND space_id = ? ORDER BY code`,
    [organizationId, unitId, spaceId]);
    const [links] = await this.pool.execute<RowDataPacket[]>(`SELECT field_id AS fieldId, item_type_id AS itemTypeId
      FROM law_custom_field_item_types WHERE organization_id = ? AND unit_id = ? AND space_id = ?`, [organizationId, unitId, spaceId]);
    const [versions] = await this.pool.execute<VersionRow[]>(`SELECT version_number AS number, action_code AS action,
      resource_type AS resourceType, resource_id AS resourceId, summary_json AS summary, actor_subject AS actorSubject, created_at AS createdAt
      FROM law_space_configuration_versions WHERE organization_id = ? AND unit_id = ? AND space_id = ?
      ORDER BY version_number DESC LIMIT 20`, [organizationId, unitId, spaceId]);

    return {
      version: Number(spaces[0].version),
      workflows: workflows.map((workflow) => ({
        id: workflow.id, code: workflow.code, name: workflow.name,
        stages: stages.filter((stage) => stage.workflowId === workflow.id).map((stage) => ({
          id: stage.id, code: stage.code, name: stage.name, category: stage.category, position: Number(stage.position),
          terminal: Boolean(stage.terminal), itemCount: Number(stage.itemCount),
        })),
        transitions: transitions.filter((transition) => transition.workflowId === workflow.id).map((transition) => ({
          code: transition.code, fromStageId: transition.fromStageId, toStageId: transition.toStageId, name: transition.name,
        })),
      })),
      itemTypes: types.map((type) => ({
        id: type.id, code: type.code, name: type.name, workflowId: type.workflowId, requiresAssignee: Boolean(type.requiresAssignee),
        requiresDueDate: Boolean(type.requiresDueDate), status: type.status, itemCount: Number(type.itemCount),
      })),
      customFields: fields.map((field) => ({
        id: field.id, code: field.code, name: field.name, fieldType: field.fieldType, isRequired: Boolean(field.isRequired),
        status: field.status,
        moment: parseJson<{ moment?: LawFieldMoment }>(field.definitionJson).moment ?? 'create',
        visibleWhen: parseJson<{ visibleWhen?: LawFieldCondition | null }>(field.definitionJson).visibleWhen ?? null,
        options: parseJson<{ options?: FieldOptionInput[] }>(field.definitionJson).options ?? [],
        itemTypeIds: links.filter((link) => link.fieldId === field.id).map((link) => String(link.itemTypeId)),
      })),
      versions: versions.map((version) => ({
        number: Number(version.number), action: version.action, resourceType: version.resourceType, resourceId: version.resourceId,
        summary: parseJson<Record<string, unknown>>(version.summary), actorSubject: version.actorSubject,
        createdAt: version.createdAt.toISOString(),
      })),
    };
  }

  /** Acrescenta uma etapa antes das etapas terminais; as transições são refeitas em torno dela. */
  async addStage(session: LawSession, spaceId: string, workflowId: string, input: { code: unknown; name: unknown; category: unknown }): Promise<void> {
    const code = requireCode(input.code, 'Stage code');
    const name = requireName(input.name, 'Stage name', 120);
    const category: ConfigurableStageCategory = requireStageCategory(input.category);
    await this.change(session, spaceId, 'work.configuration.stage_added', 'work_stage', async (connection, change) => {
      const [workflow] = await connection.execute<RowDataPacket[]>(`SELECT workflow_id FROM law_workflows
        WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND workflow_id = ? AND status = 'active' LIMIT 1 FOR UPDATE`,
      [session.tenant.organizationId, session.tenant.unitId, spaceId, workflowId]);
      if (!workflow[0]) throw new SpaceConfigurationNotFoundError();
      const [dup] = await connection.execute<RowDataPacket[]>(`SELECT 1 FROM law_workflow_states WHERE organization_id = ? AND unit_id = ?
        AND space_id = ? AND workflow_id = ? AND code = ? LIMIT 1`, [session.tenant.organizationId, session.tenant.unitId, spaceId, workflowId, code]);
      if (dup.length) throw new SpaceConfigurationConflictError('stage_code_taken');

      const [terminal] = await connection.execute<Array<RowDataPacket & { firstTerminal: number | null; maxPosition: number | null }>>(
        `SELECT MIN(CASE WHEN is_terminal THEN position END) AS firstTerminal, MAX(position) AS maxPosition
         FROM law_workflow_states WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND workflow_id = ?`,
        [session.tenant.organizationId, session.tenant.unitId, spaceId, workflowId]);
      const position = Number(terminal[0]?.firstTerminal ?? (Number(terminal[0]?.maxPosition ?? 0) + 1));
      const [before] = await connection.execute<Array<RowDataPacket & { stateId: string; code: string }>>(
        `SELECT state_id AS stateId, code FROM law_workflow_states WHERE organization_id = ? AND unit_id = ? AND space_id = ?
          AND workflow_id = ? AND position = ? - 1 LIMIT 1`, [session.tenant.organizationId, session.tenant.unitId, spaceId, workflowId, position]);
      const [after] = await connection.execute<Array<RowDataPacket & { stateId: string; code: string; name: string }>>(
        `SELECT state_id AS stateId, code, name FROM law_workflow_states WHERE organization_id = ? AND unit_id = ? AND space_id = ?
          AND workflow_id = ? AND position = ? LIMIT 1`, [session.tenant.organizationId, session.tenant.unitId, spaceId, workflowId, position]);

      // Abre a posição livre sem violar a chave única: primeiro desloca, depois assenta.
      await connection.execute(`UPDATE law_workflow_states SET position = position + 1000
        WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND workflow_id = ? AND position >= ?`,
      [session.tenant.organizationId, session.tenant.unitId, spaceId, workflowId, position]);
      await connection.execute(`UPDATE law_workflow_states SET position = position - 999
        WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND workflow_id = ? AND position >= ?`,
      [session.tenant.organizationId, session.tenant.unitId, spaceId, workflowId, position + 1000]);

      const stateId = randomUUID();
      await connection.execute(`INSERT INTO law_workflow_states
        (organization_id, unit_id, space_id, workflow_id, state_id, code, name, category, position, is_terminal)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, FALSE)`,
      [session.tenant.organizationId, session.tenant.unitId, spaceId, workflowId, stateId, code, name, category, position]);

      // A transição direta entre as etapas vizinhas não é removida: fluxos como a assinatura
      // concluem o item por ela. A nova etapa soma caminhos e não substitui os existentes.
      if (before[0]) await this.addTransition(connection, session, spaceId, workflowId, before[0].stateId, stateId, code);
      if (after[0]) await this.addTransition(connection, session, spaceId, workflowId, stateId, after[0].stateId, after[0].code);
      // A etapa nova também precisa chegar às demais terminais (cancelamento, por exemplo),
      // para que as ações existentes de cancelar e concluir a expedição continuem disponíveis.
      const [terminals] = await connection.execute<Array<RowDataPacket & { stateId: string; code: string }>>(
        `SELECT state_id AS stateId, code FROM law_workflow_states WHERE organization_id = ? AND unit_id = ? AND space_id = ?
          AND workflow_id = ? AND is_terminal = TRUE AND state_id <> ?`,
        [session.tenant.organizationId, session.tenant.unitId, spaceId, workflowId, after[0]?.stateId ?? '']);
      for (const terminal of terminals) await this.addTransition(connection, session, spaceId, workflowId, stateId, terminal.stateId, terminal.code);
      change.resourceId = stateId;
      change.summary = { workflowId, code, name, category, position };
    });
  }

  async renameStage(session: LawSession, spaceId: string, stageId: string, name: unknown): Promise<void> {
    const next = requireName(name, 'Stage name', 120);
    await this.change(session, spaceId, 'work.configuration.stage_renamed', 'work_stage', async (connection, change) => {
      const [rows] = await connection.execute<RowDataPacket[]>(`SELECT name FROM law_workflow_states
        WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND state_id = ? LIMIT 1 FOR UPDATE`,
      [session.tenant.organizationId, session.tenant.unitId, spaceId, stageId]);
      if (!rows[0]) throw new SpaceConfigurationNotFoundError();
      await connection.execute(`UPDATE law_workflow_states SET name = ? WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND state_id = ?`,
        [next, session.tenant.organizationId, session.tenant.unitId, spaceId, stageId]);
      change.resourceId = stageId;
      change.summary = { from: rows[0].name, to: next };
    });
  }

  async createItemType(session: LawSession, spaceId: string, input: { code: unknown; name: unknown; workflowId: unknown; requiresAssignee: unknown; requiresDueDate: unknown }): Promise<void> {
    const code = requireCode(input.code, 'Item type code');
    const name = requireName(input.name, 'Item type name');
    const workflowId = requireName(input.workflowId, 'Workflow', 64);
    const requiresAssignee = input.requiresAssignee === true;
    const requiresDueDate = input.requiresDueDate === true;
    await this.change(session, spaceId, 'work.configuration.item_type_created', 'work_item_type', async (connection, change) => {
      const [workflow] = await connection.execute<RowDataPacket[]>(`SELECT 1 FROM law_workflows WHERE organization_id = ? AND unit_id = ?
        AND space_id = ? AND workflow_id = ? AND status = 'active' LIMIT 1`, [session.tenant.organizationId, session.tenant.unitId, spaceId, workflowId]);
      if (!workflow[0]) throw new SpaceConfigurationNotFoundError();
      const [dup] = await connection.execute<RowDataPacket[]>(`SELECT 1 FROM law_work_item_types WHERE organization_id = ? AND unit_id = ?
        AND space_id = ? AND code = ? LIMIT 1`, [session.tenant.organizationId, session.tenant.unitId, spaceId, code]);
      if (dup.length) throw new SpaceConfigurationConflictError('item_type_code_taken');
      const itemTypeId = randomUUID();
      await connection.execute(`INSERT INTO law_work_item_types
        (organization_id, unit_id, space_id, item_type_id, workflow_id, code, name, requires_assignee, requires_due_date,
         default_assignment_mode, completion_policy)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'manual', 'manual')`,
      [session.tenant.organizationId, session.tenant.unitId, spaceId, itemTypeId, workflowId, code, name, requiresAssignee, requiresDueDate]);
      change.resourceId = itemTypeId;
      change.summary = { code, name, workflowId, requiresAssignee, requiresDueDate };
    });
  }

  /** Nome e obrigatoriedades mudam; itens existentes já criados não são reabertos nem reclassificados. */
  async updateItemType(session: LawSession, spaceId: string, itemTypeId: string, input: { name?: unknown; requiresAssignee?: unknown; requiresDueDate?: unknown }): Promise<void> {
    const name = input.name === undefined ? undefined : requireName(input.name, 'Item type name');
    if (input.requiresAssignee !== undefined && typeof input.requiresAssignee !== 'boolean') throw new SpaceConfigurationInvalidError('requiresAssignee must be boolean.');
    if (input.requiresDueDate !== undefined && typeof input.requiresDueDate !== 'boolean') throw new SpaceConfigurationInvalidError('requiresDueDate must be boolean.');
    await this.change(session, spaceId, 'work.configuration.item_type_updated', 'work_item_type', async (connection, change) => {
      const [rows] = await connection.execute<RowDataPacket[]>(`SELECT name, requires_assignee AS requiresAssignee, requires_due_date AS requiresDueDate
        FROM law_work_item_types WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND item_type_id = ? AND status = 'active' LIMIT 1 FOR UPDATE`,
      [session.tenant.organizationId, session.tenant.unitId, spaceId, itemTypeId]);
      const current = rows[0];
      if (!current) throw new SpaceConfigurationNotFoundError();
      const next = {
        name: name ?? current.name,
        requiresAssignee: input.requiresAssignee ?? Boolean(current.requiresAssignee),
        requiresDueDate: input.requiresDueDate ?? Boolean(current.requiresDueDate),
      };
      await connection.execute(`UPDATE law_work_item_types SET name = ?, requires_assignee = ?, requires_due_date = ?
        WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND item_type_id = ?`,
      [next.name, next.requiresAssignee, next.requiresDueDate, session.tenant.organizationId, session.tenant.unitId, spaceId, itemTypeId]);
      change.resourceId = itemTypeId;
      change.summary = { from: { name: current.name, requiresAssignee: Boolean(current.requiresAssignee), requiresDueDate: Boolean(current.requiresDueDate) }, to: next };
    });
  }

  /** Arquiva o tipo. Tipo com itens não pode ser arquivado: os itens continuam apontando para ele. */
  async archiveItemType(session: LawSession, spaceId: string, itemTypeId: string): Promise<void> {
    await this.change(session, spaceId, 'work.configuration.item_type_archived', 'work_item_type', async (connection, change) => {
      const [rows] = await connection.execute<RowDataPacket[]>(`SELECT name, code FROM law_work_item_types WHERE organization_id = ? AND unit_id = ?
        AND space_id = ? AND item_type_id = ? AND status = 'active' LIMIT 1 FOR UPDATE`, [session.tenant.organizationId, session.tenant.unitId, spaceId, itemTypeId]);
      if (!rows[0]) throw new SpaceConfigurationNotFoundError();
      // Os tipos do modelo inicial são exigidos pelos fluxos de criação de expedição e tarefa;
      // arquivá-los os desativaria sem caminho de restauração.
      if (PRESET_TYPE_CODES.includes(rows[0].code)) throw new SpaceConfigurationConflictError('preset_item_type_required');
      const [items] = await connection.execute<RowDataPacket[]>(`SELECT 1 FROM law_work_items WHERE organization_id = ? AND unit_id = ?
        AND space_id = ? AND item_type_id = ? LIMIT 1`, [session.tenant.organizationId, session.tenant.unitId, spaceId, itemTypeId]);
      if (items.length) throw new SpaceConfigurationConflictError('item_type_in_use');
      await connection.execute(`UPDATE law_work_item_types SET status = 'archived' WHERE organization_id = ? AND unit_id = ?
        AND space_id = ? AND item_type_id = ?`, [session.tenant.organizationId, session.tenant.unitId, spaceId, itemTypeId]);
      change.resourceId = itemTypeId;
      change.summary = { name: rows[0].name };
    });
  }

  async createCustomField(session: LawSession, spaceId: string, input: {
    code: unknown; name: unknown; fieldType: unknown; isRequired: unknown; options?: unknown; itemTypeIds: unknown;
    moment?: unknown; visibleWhen?: unknown;
  }): Promise<void> {
    const code = requireCode(input.code, 'Field code');
    const name = requireName(input.name, 'Field name');
    const fieldType = requireFieldType(input.fieldType);
    const options = requireFieldOptions(fieldType, input.options);
    const itemTypeIds = requireUniqueIds(input.itemTypeIds);
    const isRequired = input.isRequired === true;
    const moment = requireFieldMoment(input.moment);
    const visibleWhen = requireFieldCondition(input.visibleWhen);
    await this.change(session, spaceId, 'work.configuration.custom_field_created', 'custom_field', async (connection, change) => {
      const [dup] = await connection.execute<RowDataPacket[]>(`SELECT 1 FROM law_custom_field_definitions WHERE organization_id = ? AND unit_id = ?
        AND space_id = ? AND code = ? LIMIT 1`, [session.tenant.organizationId, session.tenant.unitId, spaceId, code]);
      if (dup.length) throw new SpaceConfigurationConflictError('field_code_taken');
      for (const itemTypeId of itemTypeIds) {
        const [type] = await connection.execute<RowDataPacket[]>(`SELECT 1 FROM law_work_item_types WHERE organization_id = ? AND unit_id = ?
          AND space_id = ? AND item_type_id = ? AND status = 'active' LIMIT 1`, [session.tenant.organizationId, session.tenant.unitId, spaceId, itemTypeId]);
        if (!type[0]) throw new SpaceConfigurationNotFoundError();
      }
      for (const citedId of new Set(fieldConditionFieldIds(visibleWhen))) {
        const [cited] = await connection.execute<RowDataPacket[]>(`SELECT 1 FROM law_custom_field_definitions WHERE organization_id = ? AND unit_id = ?
          AND space_id = ? AND field_id = ? AND status = 'active' LIMIT 1`, [session.tenant.organizationId, session.tenant.unitId, spaceId, citedId]);
        if (!cited[0]) throw new SpaceConfigurationInvalidError('The field condition cites an unknown field.');
      }
      const fieldId = randomUUID();
      await connection.execute(`INSERT INTO law_custom_field_definitions
        (organization_id, unit_id, space_id, field_id, code, name, field_type, is_required, definition_json)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [session.tenant.organizationId, session.tenant.unitId, spaceId, fieldId, code, name, fieldType, isRequired, JSON.stringify({ options, moment, visibleWhen })]);
      for (const itemTypeId of itemTypeIds) {
        await connection.execute(`INSERT INTO law_custom_field_item_types (organization_id, unit_id, space_id, field_id, item_type_id)
          VALUES (?, ?, ?, ?, ?)`, [session.tenant.organizationId, session.tenant.unitId, spaceId, fieldId, itemTypeId]);
      }
      change.resourceId = fieldId;
      change.summary = { code, name, fieldType, isRequired, moment, hasCondition: visibleWhen !== null, optionCodes: options.map((option) => option.code), itemTypeIds };
    });
  }

  /** Arquivar campo não apaga os valores já gravados nos itens. */
  async archiveCustomField(session: LawSession, spaceId: string, fieldId: string): Promise<void> {
    await this.change(session, spaceId, 'work.configuration.custom_field_archived', 'custom_field', async (connection, change) => {
      const [rows] = await connection.execute<RowDataPacket[]>(`SELECT name FROM law_custom_field_definitions WHERE organization_id = ? AND unit_id = ?
        AND space_id = ? AND field_id = ? AND status = 'active' LIMIT 1 FOR UPDATE`, [session.tenant.organizationId, session.tenant.unitId, spaceId, fieldId]);
      if (!rows[0]) throw new SpaceConfigurationNotFoundError();
      await connection.execute(`UPDATE law_custom_field_definitions SET status = 'archived' WHERE organization_id = ? AND unit_id = ?
        AND space_id = ? AND field_id = ?`, [session.tenant.organizationId, session.tenant.unitId, spaceId, fieldId]);
      change.resourceId = fieldId;
      change.summary = { name: rows[0].name };
    });
  }

  /**
   * Substitui a tabela de transições de um fluxo (REI-662, pergunta 9): a chefia define quais saídas
   * cada etapa permite, e o sistema bloqueia as demais. A alteração vale para itens criados depois;
   * os itens em andamento seguem a tabela anterior, porque registram o fluxo de origem.
   */
  async replaceTransitions(session: LawSession, spaceId: string, workflowId: string, transitions: unknown): Promise<void> {
    await this.change(session, spaceId, 'work.configuration.transitions_replaced', 'work_workflow', async (connection, change) => {
      const { organizationId, unitId } = session.tenant;
      const [workflow] = await connection.execute<RowDataPacket[]>(`SELECT workflow_id FROM law_workflows
        WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND workflow_id = ? AND status = 'active' LIMIT 1 FOR UPDATE`,
      [organizationId, unitId, spaceId, workflowId]);
      if (!workflow[0]) throw new SpaceConfigurationNotFoundError();
      const [stageRows] = await connection.execute<Array<RowDataPacket & { id: string; code: string; terminal: number }>>(
        `SELECT state_id AS id, code, is_terminal AS terminal FROM law_workflow_states
         WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND workflow_id = ?`,
        [organizationId, unitId, spaceId, workflowId]);
      const pairs = requireTransitionTable(transitions, stageRows.map((stage) => ({ id: stage.id, terminal: Boolean(stage.terminal) })));
      const codes = new Map(stageRows.map((stage) => [stage.id, stage.code]));
      // Nova versão: as linhas vigentes são encerradas (não apagadas) e a tabela nova vale daqui em diante.
      const [clock] = await connection.execute<Array<RowDataPacket & { now: Date }>>('SELECT CURRENT_TIMESTAMP(3) AS now');
      const now = clock[0]!.now;
      await connection.execute(`UPDATE law_workflow_transitions SET valid_to = ?
        WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND workflow_id = ? AND valid_to IS NULL`,
      [now, organizationId, unitId, spaceId, workflowId]);
      for (const pair of pairs) {
        await this.addTransition(connection, session, spaceId, workflowId, pair.fromStageId, pair.toStageId, codes.get(pair.toStageId) ?? 'stage', now);
      }
      change.resourceId = workflowId;
      change.summary = { workflowId, transitions: pairs.length };
    });
  }

  private async addTransition(connection: Queryable, session: LawSession, spaceId: string, workflowId: string,
    fromStageId: string, toStageId: string, toCode: string, validFrom: Date | string = '1970-01-02 00:00:00.000'): Promise<void> {
    await connection.execute(`INSERT INTO law_workflow_transitions
      (organization_id, unit_id, space_id, workflow_id, transition_id, from_state_id, to_state_id, code, name, valid_from, changed_by_subject)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [session.tenant.organizationId, session.tenant.unitId, spaceId, workflowId, randomUUID(), fromStageId, toStageId,
      `to_${toCode}`.slice(0, 80), `Avançar para ${toCode}`.slice(0, 120), validFrom, session.subject]);
  }

  /**
   * Executa uma alteração numa transação: trava o espaço, grava a nova versão, a auditoria e
   * incrementa configuration_version. Qualquer falha desfaz tudo.
   */
  private async change(session: LawSession, spaceId: string, action: string, resourceType: string,
    apply: (connection: PoolConnection, change: { resourceId: string; summary: Record<string, unknown> }) => Promise<void>): Promise<void> {
    const { organizationId, unitId } = session.tenant;
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const [spaces] = await connection.execute<RowDataPacket[]>(`SELECT configuration_version AS version, status FROM law_work_spaces
        WHERE organization_id = ? AND unit_id = ? AND space_id = ? LIMIT 1 FOR UPDATE`, [organizationId, unitId, spaceId]);
      if (!spaces[0] || spaces[0].status !== 'active') throw new SpaceConfigurationNotFoundError();
      const change = { resourceId: '', summary: {} as Record<string, unknown> };
      await apply(connection, change);
      const next = Number(spaces[0].version) + 1;
      await connection.execute(`UPDATE law_work_spaces SET configuration_version = ? WHERE organization_id = ? AND unit_id = ? AND space_id = ?`,
        [next, organizationId, unitId, spaceId]);
      await connection.execute(`INSERT INTO law_space_configuration_versions
        (organization_id, unit_id, space_id, version_number, action_code, resource_type, resource_id, summary_json, actor_issuer, actor_subject)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [organizationId, unitId, spaceId, next, action, resourceType, change.resourceId, JSON.stringify(change.summary),
        session.issuer, session.subject]);
      await connection.execute(`INSERT INTO law_audit_events
        (event_id, organization_id, unit_id, actor_issuer, actor_subject, action_code, resource_type, resource_id, event_data)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [randomUUID(), organizationId, unitId, session.issuer, session.subject, action, resourceType, change.resourceId,
        JSON.stringify({ spaceId, version: next, ...change.summary, ...(session.support ? { supportSession: true, supportReason: session.support.reason, ...(session.support.ticket ? { supportTicket: session.support.ticket } : {}) } : {}) })]);
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }
}

const idParams = (names: string[]) => ({
  type: 'object', additionalProperties: false, required: names,
  properties: Object.fromEntries(names.map((name) => [name, { type: 'string', minLength: 1, maxLength: 64 }])),
}) as const;

export function registerSpaceConfigurationRoutes(app: FastifyInstance, pool: Pool): void {
  const service = new SpaceConfigurationService(pool);

  const guard = async (request: FastifyRequest, permission: 'work.read' | 'work.catalog.manage') => {
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    const authorization = await app.authorizationService.resolve(session);
    return authorization && hasLawPermission(authorization, permission) ? session : null;
  };

  const failures = (error: unknown, reply: FastifyReply) => {
    if (error instanceof SpaceConfigurationNotFoundError) return reply.code(404).send({ error: 'not_found' });
    if (error instanceof SpaceConfigurationInvalidError) return reply.code(422).send({ error: 'invalid_configuration', message: (error as Error).message });
    if (error instanceof SpaceConfigurationConflictError) return reply.code(409).send({ error: error.code });
    throw error;
  };

  app.get<{ Params: { spaceId: string } }>('/workspaces/:spaceId/configuration', {
    schema: { params: idParams(['spaceId']) },
  }, async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    const session = await guard(request, 'work.read');
    if (!session) return reply.code(403).send({ error: 'permission_denied' });
    try {
      return await service.read(session, request.params.spaceId);
    } catch (error) {
      return failures(error, reply);
    }
  });

  const write = (path: string, method: 'post' | 'patch' | 'put', params: string[], run: (session: LawSession, request: FastifyRequest) => Promise<void>, status: number) => {
    const handler = async (request: FastifyRequest, reply: FastifyReply) => {
      reply.header('Cache-Control', 'no-store');
      const session = await guard(request, 'work.catalog.manage');
      if (!session) return reply.code(403).send({ error: 'permission_denied' });
      try {
        await run(session, request);
        return reply.code(status).send();
      } catch (error) {
        return failures(error, reply);
      }
    };
    if (method === 'post') app.post(path, { schema: { params: idParams(params) } }, handler as never);
    else if (method === 'put') app.put(path, { schema: { params: idParams(params) } }, handler as never);
    else app.patch(path, { schema: { params: idParams(params) } }, handler as never);
  };

  const params = (request: FastifyRequest) => request.params as Record<string, string>;
  const body = (request: FastifyRequest) => (request.body ?? {}) as Record<string, unknown>;

  write('/workspaces/:spaceId/workflows/:workflowId/transitions', 'put', ['spaceId', 'workflowId'], async (session, request) => {
    await service.replaceTransitions(session, params(request).spaceId, params(request).workflowId, body(request).transitions);
  }, 204);
  write('/workspaces/:spaceId/workflows/:workflowId/stages', 'post', ['spaceId', 'workflowId'], async (session, request) => {
    await service.addStage(session, params(request).spaceId, params(request).workflowId, body(request) as never);
  }, 201);
  write('/workspaces/:spaceId/stages/:stageId', 'patch', ['spaceId', 'stageId'], async (session, request) => {
    await service.renameStage(session, params(request).spaceId, params(request).stageId, body(request).name);
  }, 204);
  write('/workspaces/:spaceId/item-types', 'post', ['spaceId'], async (session, request) => {
    await service.createItemType(session, params(request).spaceId, body(request) as never);
  }, 201);
  write('/workspaces/:spaceId/item-types/:itemTypeId', 'patch', ['spaceId', 'itemTypeId'], async (session, request) => {
    await service.updateItemType(session, params(request).spaceId, params(request).itemTypeId, body(request) as never);
  }, 204);
  write('/workspaces/:spaceId/item-types/:itemTypeId/archive', 'post', ['spaceId', 'itemTypeId'], async (session, request) => {
    await service.archiveItemType(session, params(request).spaceId, params(request).itemTypeId);
  }, 204);
  write('/workspaces/:spaceId/custom-fields', 'post', ['spaceId'], async (session, request) => {
    await service.createCustomField(session, params(request).spaceId, body(request) as never);
  }, 201);
  write('/workspaces/:spaceId/custom-fields/:fieldId/archive', 'post', ['spaceId', 'fieldId'], async (session, request) => {
    await service.archiveCustomField(session, params(request).spaceId, params(request).fieldId);
  }, 204);
}
