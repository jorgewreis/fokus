import { randomUUID } from 'node:crypto';
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { LawSession } from '@fokus/auth';
import { hasLawPermission } from './authorization.js';

/** Regra de hierarquia: quais tipos de item podem conter quais, e quantos (REI-541). */
export interface LawHierarchyRule {
  id: string;
  parentTypeCode: string;
  parentTypeName: string;
  childTypeCode: string;
  childTypeName: string;
  relationshipCode: string;
  minChildren: number;
  maxChildren: number | null;
}

export interface LawHierarchyRuleChange {
  minChildren?: number;
  maxChildren?: number | null;
}

export class HierarchyRuleNotFoundError extends Error {}
export class HierarchyRuleInvalidError extends Error {}
export class HierarchyRuleBreaksItemsError extends Error {}

type RuleRow = RowDataPacket & {
  id: string; parentTypeCode: string; parentTypeName: string; childTypeCode: string; childTypeName: string;
  relationshipCode: string; minChildren: number; maxChildren: number | null; parentTypeId: string; childTypeId: string;
};

/**
 * Lê e altera as regras de hierarquia de um espaço. Só a quantidade mínima e máxima de filhos pode mudar:
 * a estrutura (quem contém quem) vem do modelo de tarefas e não é editada por esta tela.
 * Uma mudança é recusada se algum item existente ficaria fora dos novos limites.
 */
export class HierarchyRuleService {
  constructor(private readonly pool: Pool) {}

  async list(session: LawSession, spaceId: string): Promise<LawHierarchyRule[]> {
    const rows = await this.rules(this.pool, session, spaceId);
    return rows.map(toPublic);
  }

  async update(session: LawSession, spaceId: string, ruleId: string, change: LawHierarchyRuleChange): Promise<void> {
    const { minChildren, maxChildren } = change;
    if (minChildren === undefined && maxChildren === undefined) throw new HierarchyRuleInvalidError('Nothing to change.');
    if (minChildren !== undefined && (!Number.isInteger(minChildren) || minChildren < 0 || minChildren > 999)) {
      throw new HierarchyRuleInvalidError('Minimum children must be an integer from 0 to 999.');
    }
    if (maxChildren !== undefined && maxChildren !== null && (!Number.isInteger(maxChildren) || maxChildren < 1 || maxChildren > 999)) {
      throw new HierarchyRuleInvalidError('Maximum children must be an integer from 1 to 999, or empty for no limit.');
    }
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const [found] = await connection.execute<RuleRow[]>(`SELECT rule.hierarchy_rule_id AS id, rule.min_children AS minChildren,
        rule.max_children AS maxChildren, rule.parent_item_type_id AS parentTypeId, rule.child_item_type_id AS childTypeId,
        rule.relationship_code AS relationshipCode, parent.code AS parentTypeCode, parent.name AS parentTypeName,
        child.code AS childTypeCode, child.name AS childTypeName
        FROM law_work_item_hierarchy_rules AS rule
        JOIN law_work_item_types AS parent ON parent.organization_id = rule.organization_id AND parent.unit_id = rule.unit_id
          AND parent.space_id = rule.space_id AND parent.item_type_id = rule.parent_item_type_id
        JOIN law_work_item_types AS child ON child.organization_id = rule.organization_id AND child.unit_id = rule.unit_id
          AND child.space_id = rule.space_id AND child.item_type_id = rule.child_item_type_id
        WHERE rule.organization_id = ? AND rule.unit_id = ? AND rule.space_id = ? AND rule.hierarchy_rule_id = ? FOR UPDATE`,
      [session.tenant.organizationId, session.tenant.unitId, spaceId, ruleId]);
      const current = found[0];
      if (!current) throw new HierarchyRuleNotFoundError();
      const next = {
        minChildren: minChildren ?? current.minChildren,
        maxChildren: maxChildren === undefined ? current.maxChildren : maxChildren,
      };
      if (next.maxChildren !== null && next.minChildren > next.maxChildren) {
        throw new HierarchyRuleInvalidError('The minimum cannot be larger than the maximum.');
      }
      // Só um aperto dos limites pode deixar itens existentes fora da regra.
      const tightens = next.minChildren > current.minChildren
        || (next.maxChildren !== null && (current.maxChildren === null || next.maxChildren < current.maxChildren));
      if (tightens) await this.assertExistingItemsFit(connection, session, spaceId, current, next);
      await connection.execute(`UPDATE law_work_item_hierarchy_rules SET min_children = ?, max_children = ?
        WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND hierarchy_rule_id = ?`,
      [next.minChildren, next.maxChildren, session.tenant.organizationId, session.tenant.unitId, spaceId, ruleId]);
      await connection.execute(`INSERT INTO law_audit_events
        (event_id, organization_id, unit_id, actor_issuer, actor_subject, action_code, resource_type, resource_id, event_data)
        VALUES (?, ?, ?, ?, ?, 'work.hierarchy_rule.updated', 'hierarchy_rule', ?, ?)`,
      [randomUUID(), session.tenant.organizationId, session.tenant.unitId, session.issuer, session.subject, ruleId,
        JSON.stringify({ from: { minChildren: current.minChildren, maxChildren: current.maxChildren }, to: next })]);
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  private async rules(db: Pool | PoolConnection, session: LawSession, spaceId: string): Promise<RuleRow[]> {
    const [rows] = await db.execute<RuleRow[]>(`SELECT rule.hierarchy_rule_id AS id, parent.code AS parentTypeCode,
      parent.name AS parentTypeName, child.code AS childTypeCode, child.name AS childTypeName,
      rule.relationship_code AS relationshipCode, rule.min_children AS minChildren, rule.max_children AS maxChildren,
      rule.parent_item_type_id AS parentTypeId, rule.child_item_type_id AS childTypeId
      FROM law_work_item_hierarchy_rules AS rule
      JOIN law_work_item_types AS parent ON parent.organization_id = rule.organization_id AND parent.unit_id = rule.unit_id
        AND parent.space_id = rule.space_id AND parent.item_type_id = rule.parent_item_type_id
      JOIN law_work_item_types AS child ON child.organization_id = rule.organization_id AND child.unit_id = rule.unit_id
        AND child.space_id = rule.space_id AND child.item_type_id = rule.child_item_type_id
      WHERE rule.organization_id = ? AND rule.unit_id = ? AND rule.space_id = ?
      ORDER BY parent.code, child.code`,
    [session.tenant.organizationId, session.tenant.unitId, spaceId]);
    return rows;
  }

  /** Cada item pai existente do tipo pai tem de caber nos novos limites. */
  private async assertExistingItemsFit(connection: PoolConnection, session: LawSession, spaceId: string,
    rule: RuleRow, next: { minChildren: number; maxChildren: number | null }): Promise<void> {
    const [counts] = await connection.execute<Array<RowDataPacket & { count: number }>>(`SELECT COUNT(*) AS count
      FROM law_work_items AS parent
      LEFT JOIN law_work_items AS child ON child.organization_id = parent.organization_id AND child.unit_id = parent.unit_id
        AND child.space_id = parent.space_id AND child.parent_item_id = parent.work_item_id
        AND child.hierarchy_rule_id = ?
      WHERE parent.organization_id = ? AND parent.unit_id = ? AND parent.space_id = ? AND parent.item_type_id = ?
      GROUP BY parent.work_item_id
      HAVING COUNT(child.work_item_id) < ? OR (? IS NOT NULL AND COUNT(child.work_item_id) > ?)
      LIMIT 1`,
    [rule.id, session.tenant.organizationId, session.tenant.unitId, spaceId, rule.parentTypeId,
      next.minChildren, next.maxChildren, next.maxChildren]);
    if (counts.length) throw new HierarchyRuleBreaksItemsError();
  }
}

const toPublic = (row: RuleRow): LawHierarchyRule => ({
  id: row.id,
  parentTypeCode: row.parentTypeCode,
  parentTypeName: row.parentTypeName,
  childTypeCode: row.childTypeCode,
  childTypeName: row.childTypeName,
  relationshipCode: row.relationshipCode,
  minChildren: Number(row.minChildren),
  maxChildren: row.maxChildren === null ? null : Number(row.maxChildren),
});

const workspaceParams = {
  type: 'object', additionalProperties: false, required: ['spaceId'],
  properties: { spaceId: { type: 'string', minLength: 1, maxLength: 64 } },
} as const;

export function registerHierarchyRuleRoutes(app: FastifyInstance, pool: Pool): void {
  const service = new HierarchyRuleService(pool);

  app.get<{ Params: { spaceId: string } }>('/workspaces/:spaceId/hierarchy-rules', {
    schema: { params: workspaceParams },
  }, async (request, reply) => {
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    const authorization = await app.authorizationService.resolve(session);
    reply.header('Cache-Control', 'no-store');
    if (!authorization || !hasLawPermission(authorization, 'work.read')) return reply.code(403).send({ error: 'permission_denied' });
    return service.list(session, request.params.spaceId);
  });

  app.patch<{ Params: { spaceId: string; ruleId: string }; Body: LawHierarchyRuleChange }>('/workspaces/:spaceId/hierarchy-rules/:ruleId', {
    schema: {
      params: { type: 'object', additionalProperties: false, required: ['spaceId', 'ruleId'], properties: {
        spaceId: { type: 'string', minLength: 1, maxLength: 64 }, ruleId: { type: 'string', minLength: 1, maxLength: 64 },
      } },
      body: { type: 'object', additionalProperties: false, minProperties: 1, properties: {
        minChildren: { type: 'integer' },
        maxChildren: { anyOf: [{ type: 'integer' }, { type: 'null' }] },
      } },
    },
  }, async (request, reply) => {
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    const authorization = await app.authorizationService.resolve(session);
    reply.header('Cache-Control', 'no-store');
    if (!authorization || !hasLawPermission(authorization, 'work.catalog.manage')) return reply.code(403).send({ error: 'permission_denied' });
    try {
      await service.update(session, request.params.spaceId, request.params.ruleId, request.body);
      return reply.code(204).send();
    } catch (error) {
      if (error instanceof HierarchyRuleNotFoundError) return reply.code(404).send({ error: 'hierarchy_rule_not_found' });
      if (error instanceof HierarchyRuleInvalidError) return reply.code(422).send({ error: 'invalid_hierarchy_rule' });
      if (error instanceof HierarchyRuleBreaksItemsError) return reply.code(409).send({ error: 'hierarchy_rule_breaks_existing_items' });
      throw error;
    }
  });
}
