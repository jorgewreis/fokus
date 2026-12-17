import type { Pool, PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import type { LawSession } from '@fokus/auth';
import { openTaskDemand } from './allocation-rules.js';
import { recordAudit } from './audit-log.js';
import {
  drawByProduction,
  type ProductionAllocationCandidate,
  type ProductionAllocationDraw,
} from './production-allocation.js';
import { ProductionPolicyService, type ProductionPolicyValues } from './production-policy.js';
import { absentSubjectsOn, unitToday } from './unit-calendar.js';

export class ProductionDistributionInactiveError extends Error {}
export class ProductionDistributionConflictError extends Error {}

export type ProductionDistributionPerson = Readonly<{
  subject: string;
  displayName: string | null;
  enabled: boolean;
  absent: boolean;
  productionUnits: number;
  pendingTasks: number;
  elapsedSinceLastDraw: number | null;
}>;

export type ProductionDistributionStatus = Readonly<{
  active: boolean;
  policyVersionId: string | null;
  countingStartsAt: string | null;
  pendingLimit: number | null;
  people: readonly ProductionDistributionPerson[];
}>;

export type ProductionDistributionPreview = Readonly<{
  suggestedSubject: string | null;
  draw: Omit<ProductionAllocationDraw, 'subject'> & { subject: string | null };
  people: readonly ProductionDistributionPerson[];
}>;

type ActivePolicy = ProductionPolicyValues & { id: string; countingStartsAt: Date };

/**
 * Prévia operacional da distribuição por produção (REI-854 / fase 2 do rollout):
 * lê política ativa, elegíveis, produção desde a implantação, pendências e afastamentos;
 * sorteia com `drawByProduction` e audita sem gravar responsável na tarefa.
 */
export class ProductionDistributionService {
  private readonly policies: ProductionPolicyService;

  constructor(private readonly pool: Pool, policies: ProductionPolicyService) {
    this.policies = policies;
  }

  async status(session: LawSession): Promise<ProductionDistributionStatus> {
    return this.policies.runAuthorized(session, async (connection, scope) => {
      const active = await this.readActive(connection, scope);
      const people = await this.loadPeople(connection, session, scope, active);
      return {
        active: Boolean(active),
        policyVersionId: active?.id ?? null,
        countingStartsAt: active?.countingStartsAt.toISOString() ?? null,
        pendingLimit: active?.pendingLimit ?? null,
        people,
      };
    });
  }

  /**
   * Marca quem participa da distribuição. Quem não está na lista fica desabilitado.
   * Só servidores ativos da unidade entram; afastados podem ficar habilitados, mas a prévia os exclui.
   */
  async setEligibility(session: LawSession, subjects: readonly string[]): Promise<ProductionDistributionStatus> {
    const unique = [...new Set(subjects.map((subject) => subject.trim()).filter(Boolean))];
    return this.policies.runAuthorized(session, async (connection, scope) => {
      const [organizationId, unitId, issuer] = scope;
      const [members] = await connection.execute<Array<RowDataPacket & { subject: string }>>(`SELECT r.subject
        FROM law_user_unit_roles AS r
        JOIN law_user_unit_assignments AS a ON a.issuer = r.issuer AND a.subject = r.subject
          AND a.organization_id = r.organization_id AND a.unit_id = r.unit_id AND a.status = 'active'
        WHERE r.organization_id = ? AND r.unit_id = ? AND r.issuer = ? AND r.status = 'active'
          AND EXISTS (SELECT 1 FROM law_user_unit_role_profiles AS p WHERE p.issuer = r.issuer AND p.subject = r.subject
            AND p.organization_id = r.organization_id AND p.unit_id = r.unit_id AND p.role_code = 'server')`,
      [organizationId, unitId, issuer]);
      const allowed = new Set(members.map((row) => row.subject));
      if (unique.some((subject) => !allowed.has(subject))) throw new ProductionDistributionConflictError();
      for (const member of members) {
        const enabled = unique.includes(member.subject);
        await connection.execute(`INSERT INTO law_production_eligibility
          (organization_id, unit_id, issuer, subject, enabled, last_lottery_assignment_at)
          VALUES (?, ?, ?, ?, ?, NULL)
          ON DUPLICATE KEY UPDATE enabled = VALUES(enabled)`,
        [organizationId, unitId, issuer, member.subject, enabled]);
      }
      const audit = await recordAudit(connection, { organizationId, unitId, issuer, subject: scope[3] }, {
        action: 'work.production_policy.eligibility_changed', resourceType: 'production_policy', resourceId: unitId,
        data: { enabledSubjects: unique },
      });
      if (audit.affectedRows !== 1) throw new Error('Production eligibility audit was not recorded.');
      const active = await this.readActive(connection, scope);
      return {
        active: Boolean(active),
        policyVersionId: active?.id ?? null,
        countingStartsAt: active?.countingStartsAt.toISOString() ?? null,
        pendingLimit: active?.pendingLimit ?? null,
        people: await this.loadPeople(connection, session, scope, active),
      };
    });
  }

  /** Simula a próxima distribuição: audita o sorteio e não grava assignee (fase 2). */
  async preview(session: LawSession, subjects?: readonly string[]): Promise<ProductionDistributionPreview> {
    return this.policies.runAuthorized(session, async (connection, scope) => {
      const active = await this.readActive(connection, scope);
      if (!active) throw new ProductionDistributionInactiveError();
      const people = await this.loadPeople(connection, session, scope, active);
      const wanted = subjects && subjects.length > 0
        ? new Set(subjects.map((subject) => subject.trim()).filter(Boolean))
        : null;
      const pool: ProductionAllocationCandidate[] = [];
      for (const person of people) {
        if (!person.enabled || person.absent) continue;
        if (wanted && !wanted.has(person.subject)) continue;
        pool.push({
          subject: person.subject,
          productionUnits: person.productionUnits,
          pendingTasks: person.pendingTasks,
          elapsedSinceLastDraw: person.elapsedSinceLastDraw,
        });
      }
      if (wanted) {
        for (const subject of wanted) {
          const person = people.find((row) => row.subject === subject);
          if (!person || !person.enabled || person.absent) throw new ProductionDistributionConflictError();
        }
      }
      const draw = drawByProduction(pool, active.pendingLimit);
      const audit = await recordAudit(connection, { organizationId: scope[0], unitId: scope[1], issuer: scope[2], subject: scope[3] }, {
        action: 'work.production_policy.previewed', resourceType: 'production_policy', resourceId: active.id,
        data: {
          suggestedSubject: draw.subject ?? null,
          seed: draw.seed,
          pendingLimit: draw.pendingLimit,
          candidates: draw.tied.map((candidate) => ({
            subject: candidate.subject,
            productionUnits: candidate.productionUnits,
            pendingTasks: candidate.pendingTasks,
            elapsedSinceLastDraw: candidate.elapsedSinceLastDraw,
          })),
          considered: draw.considered.length,
        },
      });
      if (audit.affectedRows !== 1) throw new Error('Production preview audit was not recorded.');
      return {
        suggestedSubject: draw.subject ?? null,
        draw: { ...draw, subject: draw.subject ?? null },
        people,
      };
    });
  }

  private async readActive(connection: PoolConnection, scope: [string, string, string, string]): Promise<ActivePolicy | null> {
    const [organizationId, unitId] = scope;
    const [rows] = await connection.execute<Array<RowDataPacket & {
      id: string; pendingLimit: number; complexityWeightsTenths: unknown; taskPriorityWeightsTenths: unknown;
      defaultComplexityLevel: number; countingStartsAt: Date;
    }>>(`SELECT a.policy_version_id AS id, v.pending_limit AS pendingLimit,
        v.complexity_weights_tenths AS complexityWeightsTenths,
        v.task_priority_weights_tenths AS taskPriorityWeightsTenths,
        v.default_complexity_level AS defaultComplexityLevel,
        a.counting_starts_at AS countingStartsAt
      FROM law_production_policy_activation AS a
      JOIN law_production_policy_versions AS v ON v.organization_id = a.organization_id AND v.unit_id = a.unit_id
        AND v.policy_version_id = a.policy_version_id
      WHERE a.organization_id = ? AND a.unit_id = ? LIMIT 1 FOR UPDATE`, [organizationId, unitId]);
    const row = rows[0];
    if (!row) return null;
    const json = (value: unknown): unknown => (typeof value === 'string' ? JSON.parse(value) as unknown : value);
    return {
      id: row.id,
      pendingLimit: Number(row.pendingLimit),
      complexityWeightsTenths: json(row.complexityWeightsTenths) as ActivePolicy['complexityWeightsTenths'],
      taskPriorityWeightsTenths: json(row.taskPriorityWeightsTenths) as ActivePolicy['taskPriorityWeightsTenths'],
      defaultComplexityLevel: Number(row.defaultComplexityLevel),
      countingStartsAt: row.countingStartsAt instanceof Date ? row.countingStartsAt : new Date(row.countingStartsAt),
    };
  }

  private async loadPeople(
    connection: PoolConnection,
    session: LawSession,
    scope: [string, string, string, string],
    active: ActivePolicy | null,
  ): Promise<ProductionDistributionPerson[]> {
    const [organizationId, unitId, issuer] = scope;
    const demand = openTaskDemand(session);
    const today = await unitToday(connection, session.tenant);
    const absent = await absentSubjectsOn(connection, session.tenant, today);
    const [members] = await connection.execute<Array<RowDataPacket & {
      subject: string; displayName: string | null; enabled: number | null; lastDraw: Date | null;
    }>>(`SELECT r.subject, a.display_name AS displayName, e.enabled, e.last_lottery_assignment_at AS lastDraw
      FROM law_user_unit_roles AS r
      JOIN law_user_unit_assignments AS a ON a.issuer = r.issuer AND a.subject = r.subject
        AND a.organization_id = r.organization_id AND a.unit_id = r.unit_id AND a.status = 'active'
      LEFT JOIN law_production_eligibility AS e ON e.organization_id = r.organization_id AND e.unit_id = r.unit_id
        AND e.issuer = r.issuer AND e.subject = r.subject
      WHERE r.organization_id = ? AND r.unit_id = ? AND r.issuer = ? AND r.status = 'active'
        AND EXISTS (SELECT 1 FROM law_user_unit_role_profiles AS rp WHERE rp.issuer = r.issuer AND rp.subject = r.subject
          AND rp.organization_id = r.organization_id AND rp.unit_id = r.unit_id AND rp.role_code = 'server')
      ORDER BY a.display_name IS NULL, a.display_name, r.subject`, [organizationId, unitId, issuer]);

    const pendingBySubject = new Map<string, number>();
    const [pendingRows] = await connection.execute<Array<RowDataPacket & { subject: string; openTasks: number | string }>>(
      `SELECT demand.subject, demand.open_tasks AS openTasks FROM (${demand.sql}) AS demand`,
      demand.values,
    );
    for (const row of pendingRows) pendingBySubject.set(row.subject, Number(row.openTasks));

    const productionBySubject = new Map<string, number>();
    if (active) {
      const [productionRows] = await connection.execute<Array<RowDataPacket & { subject: string; units: number | string }>>(`
        SELECT c.credited_subject AS subject,
          SUM(
            c.task_points * 10
            + CAST(JSON_UNQUOTE(JSON_EXTRACT(c.complexity_weights_tenths, CONCAT('$.', c.complexity_level))) AS UNSIGNED)
            + c.priority_weight_tenths
            + c.legal_priority_count * 10
          ) AS units
        FROM law_production_completions AS c
        LEFT JOIN law_production_reversals AS r ON r.organization_id = c.organization_id AND r.unit_id = c.unit_id
          AND r.space_id = c.space_id AND r.completion_event_id = c.completion_event_id
        WHERE c.organization_id = ? AND c.unit_id = ? AND c.credited_issuer = ?
          AND c.reversed_at IS NULL AND r.completion_event_id IS NULL
          AND c.completed_at >= ?
        GROUP BY c.credited_subject`,
      [organizationId, unitId, issuer, active.countingStartsAt]);
      for (const row of productionRows) productionBySubject.set(row.subject, Number(row.units));
    }

    const now = Date.now();
    return members.map((member) => {
      const last = member.lastDraw instanceof Date ? member.lastDraw
        : member.lastDraw ? new Date(member.lastDraw) : null;
      const elapsed = last && Number.isFinite(last.getTime())
        ? Math.max(0, Math.floor((now - last.getTime()) / 86_400_000))
        : null;
      return {
        subject: member.subject,
        displayName: member.displayName,
        enabled: Boolean(member.enabled),
        absent: absent.has(member.subject),
        productionUnits: productionBySubject.get(member.subject) ?? 0,
        pendingTasks: pendingBySubject.get(member.subject) ?? 0,
        elapsedSinceLastDraw: elapsed,
      };
    });
  }
}

/** Ativa uma versão já criada; countingStartsAt é o instante a partir do qual a produção conta (ISO). */
export async function activateProductionPolicy(
  policies: ProductionPolicyService,
  session: LawSession,
  policyVersionId: string,
  countingStartsAt: string,
): Promise<{ id: string; countingStartsAt: string }> {
  const when = new Date(countingStartsAt);
  if (!Number.isFinite(when.getTime())) throw new ProductionDistributionConflictError();
  return policies.runAuthorized(session, async (connection, scope) => {
    const [organizationId, unitId, issuer, subject] = scope;
    const version = await policies.readInConnection(connection, scope, policyVersionId);
    if (!version) throw new ProductionDistributionConflictError();
    const [result] = await connection.execute<ResultSetHeader>(`INSERT INTO law_production_policy_activation
      (organization_id, unit_id, policy_version_id, counting_starts_at) VALUES (?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE policy_version_id = VALUES(policy_version_id), counting_starts_at = VALUES(counting_starts_at)`,
    [organizationId, unitId, policyVersionId, when]);
    if (result.affectedRows < 1) throw new Error('Production policy was not activated.');
    const audit = await recordAudit(connection, { organizationId, unitId, issuer, subject }, {
      action: 'work.production_policy.activated', resourceType: 'production_policy', resourceId: policyVersionId,
      data: { countingStartsAt: when.toISOString() },
    });
    if (audit.affectedRows !== 1) throw new Error('Production activation audit was not recorded.');
    return { id: policyVersionId, countingStartsAt: when.toISOString() };
  });
}
