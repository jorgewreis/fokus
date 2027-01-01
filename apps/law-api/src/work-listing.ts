import { publicDefenderSql, publicTermSql } from './unit-calendar.js';
import { pendingControlReviews } from './control-reviews.js';
import { pendingControlLists } from './control-entries.js';
import { expeditionDocuments, issuedNumbers, itemKey, pendingNumbers } from './document-numbers.js';
import { expeditionSteps, stepKey } from './expedition-executor.js';
import { signatureTaskIds } from './signature-tasks.js';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import type { FastifyInstance } from 'fastify';
import {
  LAW_SIGNATURE_STAGE,
  defaultLawTaskListPreferences,
  isLawTaskListPreferences,
  lawExpeditionListQuerySchema,
  LAW_TASK_LIST_DEFAULT_PAGE_SIZE,
  defaultLawCentralLayout,
  isLawCentralLayout,
  lawCentralLayoutSchema,
  defaultLawHomeLayout,
  isLawHomeLayout,
  upgradeLawHomeLayout,
  lawHomeLayoutSchema,
  lawHomeUnitDefaultSchema,
  isLawHomeUnitDefault,
  type LawHomeCardId,
  type LawHomeSettings,
  type LawHomeUnitDefault,
  lawTaskListPreferencesSchema,
  lawTaskListQuerySchema,
  type ExpeditionPriority,
  type LawExpeditionList,
  type LawExpeditionListQuery,
  type LawLegalPriorityCode,
  type LawTaskDocument,
  type LawTaskDueStatus,
  type LawTaskList,
  type LawCentralLayout,
  type LawHomeLayout,
  type LawTaskListPreferences,
  type LawTaskListQuery,
  type LawUnitMember,
  type LawWorkSpaceSummary,
  type WorkItemConfidentialityLevel,
  type WorkflowStageCategory,
  type LawDoubledTerm,
} from '@fokus/contracts';
import type { LawSession } from '@fokus/auth';
import { recordConfidentialAccess } from './access-audit.js';
import { hasLawPermission, processVisibilitySql, type AuthorizationSnapshot, type LawPermission, type LawRole } from './authorization.js';
import { registerDomainErrors, type DomainErrorMapping } from './http-errors.js';
import { lawContext } from './permission-gate.js';
import { explainRanking, OrderingWeightsService, orderingSql, type RankingColumns } from './ordering.js';
import { openTaskDemand } from './allocation-rules.js';
import { formatCnjNumber } from './processes.js';
import { shortTaskCodePattern } from './task-code.js';
import { readSpaceScope, spaceScopeSql, type SpaceScope } from './space-scope.js';
import {
  civilDaysBetween, DEFAULT_UNIT_TIME_ZONE, namedZonedDayBounds, unitTimeZones, zonedDay, zonedDayBounds, type UnitTimeZoneSource,
} from './unit-time-zone.js';

const TASK_VIEW = 'tasks';
const CENTRAL_VIEW = 'central';
const HOME_VIEW = 'home';
const THEME_VIEW = 'theme';
const THEME_CHOICES = ['system', 'light', 'dark'] as const;
export type ThemeChoice = typeof THEME_CHOICES[number];
type AssignmentCandidatePurpose = 'manual' | 'creation_rule';
export type AssignmentCandidate = { subject: string; displayName: string | null; role: LawRole; openTasks: number };

export class ListingWorkspaceNotFoundError extends Error {}
export class InvalidViewPreferencesError extends Error {}
/** O usuário tentou tirar do Painel geral um cartão que a chefia travou. */
export class LockedCardRemovedError extends Error {}

/** Erros das listagens e preferências de visão traduzidos pelo handler central (http-errors.ts). */
export const workListingErrors: readonly DomainErrorMapping[] = [
  [ListingWorkspaceNotFoundError, 404, 'workspace_not_found'],
  [InvalidViewPreferencesError, 422, 'invalid_view_preferences'],
  [LockedCardRemovedError, 422, 'locked_card_removed'],
];

/** Rotas abertas a qualquer uma de várias permissões: o gate só exige o perfil e a escolha fica aqui. */
export const hasAnyLawPermission = (authorization: AuthorizationSnapshot, permissions: readonly LawPermission[]): boolean =>
  permissions.some((permission) => hasLawPermission(authorization, permission));

/**
 * UTC instants that delimit the current calendar day in the unit's time zone (REI-830: the zone comes from the unit;
 * without one, the default unit zone). The end is the start of the next day, so a daylight-saving day has 23 or 25 hours.
 */
export function localDayBounds(now: Date, zone: string = DEFAULT_UNIT_TIME_ZONE): { start: Date; end: Date } {
  const { start, end } = zonedDayBounds(now, zone);
  return { start, end };
}

/** Calendar days in the unit's zone from today to the due date, and what that means for an open or closed task. */
export function describeDue(dueAt: Date | null, closed: boolean, now: Date, zone: string = DEFAULT_UNIT_TIME_ZONE): { dueStatus: LawTaskDueStatus; daysUntilDue: number | null } {
  if (!dueAt) return { dueStatus: closed ? 'closed' : 'upcoming', daysUntilDue: null };
  const daysUntilDue = civilDaysBetween(zonedDay(now, zone), zonedDay(dueAt, zone));
  if (closed) return { dueStatus: 'closed', daysUntilDue };
  return { dueStatus: daysUntilDue < 0 ? 'overdue' : daysUntilDue === 0 ? 'today' : 'upcoming', daysUntilDue };
}

/** UTC instants that delimit a calendar day (YYYY-MM-DD) of the unit's time zone. */
export function namedDayBounds(day: string, zone: string = DEFAULT_UNIT_TIME_ZONE): { start: Date; end: Date } {
  return namedZonedDayBounds(day, zone);
}

export const progressOf = (completed: number, countable: number): number =>
  countable > 0 ? Math.round((completed / countable) * 100) : 0;

const likePattern = (value: string): string => `%${value.replace(/[\\%_]/g, '\\$&')}%`;

type SqlValue = string | number | Date;
type TaskRow = RowDataPacket & RankingColumns & {
  id: string; expeditionId: string | null; cnjDigits: string; title: string; typeCode: string; typeName: string;
  workflowId: string; stageId: string; stageCode: string; stageName: string; stageCategory: WorkflowStageCategory;
  assigneeSubject: string | null; assigneeName: string | null; dueAt: Date | null; priority: ExpeditionPriority;
  processId: string; confidentialityLevel: number; updatedAt: Date; spaceId: string; assignmentPending: number;
  allowSelfClaimWhenAllocated: number; createdAt: Date; doubled: LawDoubledTerm | null;
  groupTotal: number | string; groupOverdue: number | string; groupDueToday: number | string;
};
/** Grupo da página: no escopo agregado, a mesma expedição só se repete dentro do próprio espaço. */
const groupOf = (spaceId: string, expeditionId: string | null): string => `${spaceId}\u0000${expeditionId ?? ''}`;
// Uma saída da tabela de transições e o intervalo em que vale (REI-662: tabela versionada).
type TransitionVersion = { code: string; name: string; category: string; validFrom: Date; validTo: Date | null };
type ExpeditionRow = RowDataPacket & {
  id: string; processId: string; cnjDigits: string; title: string | null; origin: string; priority: ExpeditionPriority;
  stageCode: string; stageName: string; stageCategory: WorkflowStageCategory; confidentialityLevel: number; createdAt: Date;
  tasks: number | string; completed: number | string; overdue: number | string; dueToday: number | string;
  pendingConfirmation: number | string; nextDueAt: Date | null;
  documentType: string | null; documentNumber: string | null; recipient: string | null;
  fulfillmentSector: string | null; plannedSendDate: string | null;
};
const expeditionOrder = {
  attention: 'overdue DESC, pendingConfirmation DESC, nextDueAt IS NULL, nextDueAt, createdAt, id',
  due: 'nextDueAt IS NULL, nextDueAt, createdAt, id',
  created: 'createdAt DESC, id',
} as const;
type GroupRow = RowDataPacket & {
  spaceId: string; expeditionId: string | null; title: string | null; createdAt: Date | null; origin: string | null;
  completed: number | string; countable: number | string;
};
type CountRow = RowDataPacket & {
  total: number | string; mine: number | string; overdue: number | string; dueToday: number | string;
  pendingConfirmation: number | string;
};

/** Devolve ao fim da disposição os cartões travados que ela não tem mais, na posição que o padrão da unidade lhes dá. */
export function withLockedCards(layout: LawHomeLayout, unitDefault: LawHomeUnitDefault | null): LawHomeLayout {
  const missing = (unitDefault?.locked ?? []).filter((id: LawHomeCardId) => !layout.cards.some((card) => card.id === id));
  if (missing.length === 0) return layout;
  let bottom = layout.cards.reduce((max, card) => Math.max(max, card.y + card.h), 0);
  const restored = missing.map((id: LawHomeCardId) => {
    const place = unitDefault!.cards.find((card) => card.id === id)!;
    const card = { ...place, x: 0, y: bottom };
    bottom += place.h;
    return card;
  });
  return { ...layout, cards: [...layout.cards, ...restored] };
}

/** O número que a tarefa gerou ou, sem um próprio, o da expedição dela. */
const documentOf = (own: Omit<LawTaskDocument, 'own'> | undefined, ofExpedition: Omit<LawTaskDocument, 'own'> | undefined): LawTaskDocument | null =>
  (own ? { ...own, own: true } : ofExpedition ? { ...ofExpedition, own: false } : null);

export class WorkListingService {
  constructor(
    private readonly pool: Pool,
    private readonly now: () => Date = () => new Date(),
    private readonly weights = new OrderingWeightsService(pool),
    private readonly zones: UnitTimeZoneSource = unitTimeZones(pool),
  ) {}

  async listWorkspaces(session: LawSession): Promise<LawWorkSpaceSummary[]> {
    const [rows] = await this.pool.execute<Array<RowDataPacket & LawWorkSpaceSummary>>(`SELECT space_id AS id, code, name
      FROM law_work_spaces WHERE organization_id = ? AND unit_id = ? AND status = 'active' ORDER BY name, space_id`,
    [session.tenant.organizationId, session.tenant.unitId]);
    return rows.map(({ id, code, name }) => ({ id, code, name }));
  }

  async listMembers(session: LawSession, spaceId: string): Promise<LawUnitMember[]> {
    await this.requireWorkspace(session, spaceId);
    const [rows] = await this.pool.execute<Array<RowDataPacket & LawUnitMember>>(`SELECT a.subject,
      a.display_name AS displayName, r.role_code AS role
      FROM law_user_unit_assignments AS a
      JOIN law_user_unit_roles AS r ON r.issuer = a.issuer AND r.subject = a.subject
        AND r.organization_id = a.organization_id AND r.unit_id = a.unit_id AND r.status = 'active'
      WHERE a.organization_id = ? AND a.unit_id = ? AND a.status = 'active'
      ORDER BY a.display_name IS NULL, a.display_name, a.subject`,
    [session.tenant.organizationId, session.tenant.unitId]);
    return rows.map(({ subject, displayName, role }) => ({ subject, displayName, role }));
  }

  /** Advisory selector data only; writes must independently authorize and revalidate the chosen person. */
  async listAssignmentCandidates(session: LawSession, spaceId: string, purpose: AssignmentCandidatePurpose): Promise<AssignmentCandidate[]> {
    if (purpose !== 'manual' && purpose !== 'creation_rule') throw new TypeError('Invalid assignment candidate purpose.');
    await this.requireWorkspace(session, spaceId);
    const demand = openTaskDemand(session);
    const [rows] = await this.pool.execute<Array<RowDataPacket & Omit<AssignmentCandidate, 'openTasks'> & { issuer: string; openTasks: number | string }>>(`SELECT a.subject, a.issuer,
      a.display_name AS displayName, r.role_code AS role, COALESCE(demand.open_tasks, 0) AS openTasks
      FROM law_user_unit_assignments AS a
      JOIN law_user_unit_roles AS r ON r.issuer = a.issuer AND r.subject = a.subject
        AND r.organization_id = a.organization_id AND r.unit_id = a.unit_id AND r.status = 'active'
      LEFT JOIN (${demand.sql}) AS demand ON demand.subject = a.subject
      WHERE a.organization_id = ? AND a.unit_id = ? AND a.status = 'active'
        AND (? = 'manual' OR a.issuer = ?)
        AND NOT EXISTS (
          SELECT 1 FROM law_user_unit_roles AS other_role
          JOIN law_user_unit_assignments AS other_assignment ON other_assignment.issuer = other_role.issuer AND other_assignment.subject = other_role.subject
            AND other_assignment.organization_id = other_role.organization_id AND other_assignment.unit_id = other_role.unit_id
          WHERE other_role.organization_id = a.organization_id AND other_role.unit_id = a.unit_id AND other_role.subject = a.subject
            AND other_role.issuer <> a.issuer AND other_role.status = 'active' AND (? = 'manual' OR other_assignment.status = 'active')
        )
      ORDER BY a.display_name IS NULL, a.display_name, a.subject`,
    [...demand.values, session.tenant.organizationId, session.tenant.unitId, purpose, session.issuer, purpose]);
    // Open tasks are counted for the issuer of the session only; a person from another issuer shows none.
    return rows.map(({ subject, issuer, displayName, role, openTasks }) => ({
      subject, displayName, role, openTasks: issuer === session.issuer ? Number(openTasks) : 0,
    }));
  }

  /**
   * Lists the tasks of a workspace. Secrecy is applied inside every query, so hidden tasks never reach
   * rows, search, totals, counters, progress or pagination. The number of queries does not grow with rows.
   */
  async listTasks(session: LawSession, role: LawRole, spaceId: string, query: LawTaskListQuery): Promise<LawTaskList> {
    // `all` (REI-830) soma os espaços ativos da unidade; o sigilo e a unidade da sessão seguem em toda consulta.
    const scope = await readSpaceScope(this.pool, session, spaceId);
    if (!scope) throw new ListingWorkspaceNotFoundError();
    const now = this.now();
    const zone = await this.zones.zoneOf(session.tenant);
    const day = localDayBounds(now, zone);
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? LAW_TASK_LIST_DEFAULT_PAGE_SIZE;
    if (!Number.isInteger(page) || page < 1 || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) {
      throw new TypeError('Invalid pagination.');
    }
    const visible = this.visibleTasks(session, role, scope);
    const filter = this.filters(session, query, day, zone);
    const where = `${visible.where}${filter.sql}`;
    const values = [...visible.values, ...filter.values];

    const [counts] = await this.pool.execute<CountRow[]>(`SELECT COUNT(*) AS total,
        COALESCE(SUM(s.is_terminal = FALSE AND wi.assignee_issuer = ? AND wi.assignee_subject = ?), 0) AS mine,
        COALESCE(SUM(s.is_terminal = FALSE AND wi.due_at < ?), 0) AS overdue,
        COALESCE(SUM(s.is_terminal = FALSE AND wi.due_at >= ? AND wi.due_at < ?), 0) AS dueToday,
        COALESCE(SUM(s.is_terminal = FALSE AND wi.assignment_pending), 0) AS pendingConfirmation
      ${visible.from} WHERE ${visible.where}`,
    [session.issuer, session.subject, day.start, day.start, day.end, ...visible.values]);
    const [filtered] = await this.pool.execute<Array<RowDataPacket & { total: number | string }>>(
      `SELECT COUNT(*) AS total ${visible.from} WHERE ${where}`, values);

    const ranking = orderingSql(await this.weights.read(session), session, day);
    // Weights, LIMIT and OFFSET are validated integers; MySQL rejects the last two as prepared parameters.
    // Groups follow their highest score, and equal scores fall back to the oldest creation first.
    // Grupos por espaço e expedição: o identificador da expedição só é único dentro do espaço.
    const [rows] = await this.pool.execute<TaskRow[]>(`SELECT ranked.*,
        COUNT(*) OVER (PARTITION BY ranked.spaceId, ranked.expeditionId) AS groupTotal,
        SUM(ranked.isOverdue) OVER (PARTITION BY ranked.spaceId, ranked.expeditionId) AS groupOverdue,
        SUM(ranked.isDueToday) OVER (PARTITION BY ranked.spaceId, ranked.expeditionId) AS groupDueToday,
        MAX(ranked.score) OVER (PARTITION BY ranked.spaceId, ranked.expeditionId) AS groupScore,
        MIN(ranked.groupBase) OVER (PARTITION BY ranked.spaceId, ranked.expeditionId) AS groupCreatedAt,
        MIN(ranked.openDueAt) OVER (PARTITION BY ranked.spaceId, ranked.expeditionId) AS groupDueAt
      FROM (SELECT scored.*, ${ranking.score} AS score FROM (SELECT wi.work_item_id AS id, wi.space_id AS spaceId, parent.work_item_id AS expeditionId,
        p.cnj_digits AS cnjDigits, wi.title, t.code AS typeCode, t.name AS typeName, wi.workflow_id AS workflowId,
        s.state_id AS stageId, s.code AS stageCode, s.name AS stageName, s.category AS stageCategory,
        wi.assignee_subject AS assigneeSubject, a.display_name AS assigneeName, wi.due_at AS dueAt,
        CASE WHEN wi.deadline_rule IS NULL THEN NULL WHEN wi.deadline_defense AND ${publicDefenderSql('p')} THEN 'public_defender'
          WHEN wi.deadline_public AND ${publicTermSql('p')} THEN 'public_entity' END AS doubled,
        s.is_terminal = FALSE AND wi.assignment_pending AS assignmentPending,
        wi.allow_self_claim_when_allocated AS allowSelfClaimWhenAllocated,
        COALESCE(parent.priority, wi.priority) AS priority, p.process_id AS processId,
        p.confidentiality_level AS confidentialityLevel, wi.updated_at AS updatedAt,
        wi.created_at AS createdAt, COALESCE(parent.created_at, wi.created_at) AS groupBase,
        IF(s.is_terminal, NULL, wi.due_at) AS openDueAt,
        COALESCE(s.is_terminal = FALSE AND wi.due_at < ?, FALSE) AS isOverdue,
        COALESCE(s.is_terminal = FALSE AND wi.due_at >= ? AND wi.due_at < ?, FALSE) AS isDueToday,
        ${ranking.columns}
      ${visible.from}
        ${ranking.legalJoin}
      WHERE ${where}) AS scored) AS ranked
      ORDER BY ${query.sort === 'nearest' ? 'ranked.openDueAt IS NULL, ranked.openDueAt, ranked.createdAt, ranked.spaceId, ranked.id' : query.sort === 'due'
        ? 'groupDueAt IS NULL, groupDueAt, groupCreatedAt, ranked.spaceId, ranked.expeditionId, ranked.openDueAt IS NULL, ranked.openDueAt, ranked.createdAt, ranked.id'
        : 'groupScore DESC, groupCreatedAt, ranked.spaceId, ranked.expeditionId, ranked.score DESC, ranked.createdAt, ranked.id'}
      LIMIT ${Number(pageSize)} OFFSET ${(page - 1) * pageSize}`,
    [day.start, day.start, day.end, ...ranking.columnValues, ...ranking.legalJoinValues, ...values]);

    const numbering = await pendingNumbers(this.pool, session, rows.map((row) => row.id));
    const controlListOf = await pendingControlLists(this.pool, session, rows);
    const controlReviewOf = await pendingControlReviews(this.pool, session, rows);
    const pageSpaces = [...new Set(rows.map((row) => row.spaceId))];
    const groupRows = new Map<string, TaskRow>();
    for (const row of rows) if (!groupRows.has(groupOf(row.spaceId, row.expeditionId))) groupRows.set(groupOf(row.spaceId, row.expeditionId), row);
    const expeditions = [...groupRows.values()].flatMap((row) => (row.expeditionId ? [{ spaceId: row.spaceId, id: row.expeditionId }] : []));
    const [issued, documents, steps, signing, groups, priorities, transitions] = await Promise.all([
      issuedNumbers(this.pool, session, rows),
      expeditionDocuments(this.pool, session, expeditions),
      expeditionSteps(this.pool, session, expeditions),
      signatureTaskIds(this.pool, session, rows.map((row) => row.id)),
      this.groupSummaries(session, role, scope, rows),
      this.legalPriorities(session, [...new Set(rows.map((row) => row.processId))]),
      // Cada espaço tem o próprio fluxo: as transições são lidas por espaço da página.
      Promise.all(pageSpaces.map(async (id) => [id, await this.transitions(session, id,
        [...new Set(rows.filter((row) => row.spaceId === id).map((row) => row.workflowId))])] as const)).then((found) => new Map(found)),
    ]);

    await recordConfidentialAccess(this.pool, session, rows, 'task.list');


    return {
      items: rows.map((row) => {
        const due = describeDue(row.dueAt, row.stageCategory === 'completed' || row.stageCategory === 'cancelled', now, zone);
        return {
          id: row.id,
          spaceId: row.spaceId,
          expeditionId: row.expeditionId,
          cnj: formatCnjNumber(row.cnjDigits),
          title: row.title,
          type: { code: row.typeCode, name: row.typeName },
          stage: { code: row.stageCode, name: row.stageName, category: row.stageCategory },
          nextStages: (transitions.get(row.spaceId)?.get(`${row.workflowId}/${row.stageId}`) ?? [])
            .filter((route) => route.validFrom <= row.createdAt && (!route.validTo || route.validTo > row.createdAt))
            // Só a tarefa marcada "É assinatura" vai para a assinatura; ela, por sua vez, só é concluída por quem assina.
            .filter((route) => (signing.has(row.id) ? route.category !== 'completed' : route.code !== LAW_SIGNATURE_STAGE))
            .map(({ code, name }) => ({ code, name })),
          assignmentPending: Boolean(row.assignmentPending),
          allowSelfClaimWhenAllocated: Boolean(row.allowSelfClaimWhenAllocated),
          assignee: row.assigneeSubject ? { subject: row.assigneeSubject, displayName: row.assigneeName } : null,
          dueAt: row.dueAt ? row.dueAt.toISOString() : null,
          ...due,
          ...(row.doubled ? { doubledTerm: row.doubled } : {}),
          priority: row.priority,
          legalPriorities: priorities.get(row.processId) ?? [],
          confidentialityLevel: row.confidentialityLevel as WorkItemConfidentialityLevel,
          updatedAt: row.updatedAt.toISOString(),
          ranking: explainRanking(row, due.dueStatus, ranking.weights.legalPriorityCap),
          ...(numbering.has(row.id) ? { numbers: numbering.get(row.id)! } : {}),
          ...(controlListOf(row) ? { controlList: controlListOf(row)! } : {}),
          ...(controlReviewOf(row) ? { controlReview: controlReviewOf(row)! } : {}),
          document: documentOf(issued.get(itemKey(row.spaceId, row.id)), row.expeditionId ? documents.get(itemKey(row.spaceId, row.expeditionId)) : undefined),
        };
      }),
      groups: [...groupRows].map(([key, row]) => {
        const summary = groups.get(key);
        const step = row.expeditionId ? steps.get(stepKey(row.spaceId, row.expeditionId)) ?? null : null;
        return {
          spaceId: row.spaceId,
          expeditionId: row.expeditionId,
          title: summary?.title ?? null,
          createdAt: summary?.createdAt ? summary.createdAt.toISOString() : null,
          origin: summary?.origin || null,
          total: Number(row.groupTotal),
          overdue: Number(row.groupOverdue ?? 0),
          dueToday: Number(row.groupDueToday ?? 0),
          // As etapas que ainda não foram liberadas também contam: na 2 de 4, uma está feita.
          progress: step ? progressOf(step.position - 1, step.total) : progressOf(Number(summary?.completed ?? 0), Number(summary?.countable ?? 0)),
          document: (row.expeditionId && documents.get(itemKey(row.spaceId, row.expeditionId))) || null,
          step,
        };
      }),
      total: Number(filtered[0]?.total ?? 0),
      visibleTotal: Number(counts[0]?.total ?? 0),
      page,
      pageSize,
      quickCounts: {
        mine: Number(counts[0]?.mine ?? 0),
        overdue: Number(counts[0]?.overdue ?? 0),
        dueToday: Number(counts[0]?.dueToday ?? 0),
        pendingConfirmation: Number(counts[0]?.pendingConfirmation ?? 0),
      },
    };
  }

  /**
   * One row per expedition, with what the lead needs to spot delays and indications waiting. Every
   * task of an expedition shares its process, so the secrecy of the process hides the whole row.
   */
  async listExpeditions(session: LawSession, role: LawRole, spaceId: string, query: LawExpeditionListQuery): Promise<LawExpeditionList> {
    await this.requireWorkspace(session, spaceId);
    const day = localDayBounds(this.now(), await this.zones.zoneOf(session.tenant));
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? LAW_TASK_LIST_DEFAULT_PAGE_SIZE;
    if (!Number.isInteger(page) || page < 1 || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) {
      throw new TypeError('Invalid pagination.');
    }
    // O schema da rota já restringe a ordem a um enum; conferir de novo impede que uma chave do protótipo vá ao ORDER BY.
    const sort = query.sort ?? 'attention';
    if (!Object.hasOwn(expeditionOrder, sort)) throw new TypeError('Invalid sort.');
    const scope = [session.tenant.organizationId, session.tenant.unitId, spaceId];
    const visibility = processVisibilitySql('p', session, role);
    const base = `(SELECT wi.work_item_id AS id, p.process_id AS processId, p.cnj_digits AS cnjDigits,
        wi.title AS title,
        wi.origin, wi.priority, s.code AS stageCode, s.name AS stageName, s.category AS stageCategory, s.is_terminal AS closed,
        p.confidentiality_level AS confidentialityLevel, wi.created_at AS createdAt,
        COALESCE(counts.tasks, 0) + IF(s.is_terminal, 0, COALESCE(plan.waiting, 0)) AS tasks, COALESCE(counts.completed, 0) AS completed,
        COALESCE(counts.overdue, 0) AS overdue, COALESCE(counts.dueToday, 0) AS dueToday,
        COALESCE(counts.pendingConfirmation, 0) AS pendingConfirmation, COALESCE(counts.mine, 0) AS mine,
        counts.nextDueAt, doc.document_type AS documentType, doc.document_number AS documentNumber,
        doc.recipient AS recipient, doc.fulfillment_sector AS fulfillmentSector,
        DATE_FORMAT(doc.planned_send_date, '%Y-%m-%d') AS plannedSendDate
      FROM law_work_items AS wi
      JOIN law_work_item_types AS t ON t.organization_id = wi.organization_id AND t.unit_id = wi.unit_id
        AND t.space_id = wi.space_id AND t.item_type_id = wi.item_type_id AND t.code = 'expedition'
      JOIN law_workflow_states AS s ON s.organization_id = wi.organization_id AND s.unit_id = wi.unit_id
        AND s.space_id = wi.space_id AND s.workflow_id = wi.workflow_id AND s.state_id = wi.state_id
      JOIN law_processes AS p ON p.organization_id = wi.organization_id AND p.unit_id = wi.unit_id AND p.process_id = wi.process_id
      LEFT JOIN law_expedition_documents AS doc ON doc.organization_id = wi.organization_id AND doc.unit_id = wi.unit_id
        AND doc.space_id = wi.space_id AND doc.expedition_id = wi.work_item_id
      LEFT JOIN (SELECT c.parent_item_id AS expeditionId,
          SUM(cs.category <> 'cancelled') AS tasks, SUM(cs.category = 'completed') AS completed,
          SUM(cs.is_terminal = FALSE AND c.due_at < ?) AS overdue,
          SUM(cs.is_terminal = FALSE AND c.due_at >= ? AND c.due_at < ?) AS dueToday,
          SUM(cs.is_terminal = FALSE AND c.assignment_pending) AS pendingConfirmation,
          SUM(cs.is_terminal = FALSE AND c.assignee_issuer <=> ? AND c.assignee_subject <=> ?) AS mine,
          MIN(IF(cs.is_terminal, NULL, c.due_at)) AS nextDueAt
        FROM law_work_items AS c
        JOIN law_work_item_types AS ct ON ct.organization_id = c.organization_id AND ct.unit_id = c.unit_id
          AND ct.space_id = c.space_id AND ct.item_type_id = c.item_type_id AND ct.code NOT IN ('expedition', 'determination')
        JOIN law_workflow_states AS cs ON cs.organization_id = c.organization_id AND cs.unit_id = c.unit_id
          AND cs.space_id = c.space_id AND cs.workflow_id = c.workflow_id AND cs.state_id = c.state_id
        WHERE c.organization_id = ? AND c.unit_id = ? AND c.space_id = ? AND c.parent_item_id IS NOT NULL
        GROUP BY c.parent_item_id) AS counts ON counts.expeditionId = wi.work_item_id
      LEFT JOIN (SELECT expedition_id AS expeditionId, COUNT(*) AS waiting FROM law_expedition_plan_tasks
        WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND task_id IS NULL GROUP BY expedition_id) AS plan ON plan.expeditionId = wi.work_item_id
      WHERE wi.organization_id = ? AND wi.unit_id = ? AND wi.space_id = ? AND ${visibility.sql}) AS expedition`;
    const baseValues: SqlValue[] = [day.start, day.start, day.end, session.issuer, session.subject, ...scope, ...scope, ...scope, ...visibility.values];

    const clauses: string[] = [];
    const values: SqlValue[] = [];
    const add = (clause: string, ...clauseValues: SqlValue[]) => { clauses.push(clause); values.push(...clauseValues); };
    const search = query.q?.trim();
    if (search) {
      const digits = /^[\d.\-\s]+$/.test(search) ? search.replace(/\D/g, '') : '';
      const code = shortTaskCodePattern(search);
      if (code) add('(title LIKE ? OR title LIKE ?)', likePattern(search), code);
      else if (digits) add('(title LIKE ? OR cnjDigits LIKE ? OR documentNumber LIKE ?)', likePattern(search), `%${digits}%`, likePattern(search));
      else add('(title LIKE ? OR documentNumber LIKE ? OR recipient LIKE ? OR documentType LIKE ?)',
        likePattern(search), likePattern(search), likePattern(search), likePattern(search));
    }
    if (query.mine) add('mine > 0');
    if (query.due === 'overdue') add('overdue > 0');
    if (query.due === 'today') add('dueToday > 0');
    if (query.pending) add('pendingConfirmation > 0');
    if (query.open) add('closed = FALSE');
    if (query.stage) add('stageCode = ?', query.stage);
    if (query.priority) add('priority = ?', query.priority);
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';

    const [counts] = await this.pool.execute<CountRow[]>(`SELECT COUNT(*) AS total, COALESCE(SUM(mine > 0), 0) AS mine,
        COALESCE(SUM(overdue > 0), 0) AS overdue, COALESCE(SUM(dueToday > 0), 0) AS dueToday,
        COALESCE(SUM(pendingConfirmation > 0), 0) AS pendingConfirmation FROM ${base}`, baseValues);
    const [filtered] = await this.pool.execute<Array<RowDataPacket & { total: number | string }>>(
      `SELECT COUNT(*) AS total FROM ${base} ${where}`, [...baseValues, ...values]);
    // The order comes from a closed list; LIMIT and OFFSET are validated integers.
    const [rows] = await this.pool.execute<ExpeditionRow[]>(`SELECT * FROM ${base} ${where}
      ORDER BY ${expeditionOrder[sort]} LIMIT ${Number(pageSize)} OFFSET ${(page - 1) * pageSize}`,
    [...baseValues, ...values]);
    await recordConfidentialAccess(this.pool, session, rows, 'expedition.list');
    const steps = await expeditionSteps(this.pool, session, rows.filter((row) => !Number(row.closed)).map((row) => ({ spaceId, id: row.id })));

    return {
      items: rows.map((row) => ({
        id: row.id,
        cnj: formatCnjNumber(row.cnjDigits),
        title: row.title ?? 'Sem título',
        origin: row.origin,
        priority: row.priority,
        stage: { code: row.stageCode, name: row.stageName, category: row.stageCategory },
        tasks: Number(row.tasks),
        completed: Number(row.completed),
        overdue: Number(row.overdue),
        dueToday: Number(row.dueToday),
        pendingConfirmation: Number(row.pendingConfirmation),
        progress: progressOf(Number(row.completed), Number(row.tasks)),
        step: steps.get(stepKey(spaceId, row.id)) ?? null,
        nextDueAt: row.nextDueAt ? new Date(row.nextDueAt).toISOString() : null,
        createdAt: row.createdAt.toISOString(),
        confidentialityLevel: row.confidentialityLevel as WorkItemConfidentialityLevel,
        document: row.documentType ? {
          type: row.documentType, number: row.documentNumber, recipient: row.recipient,
          fulfillmentSector: row.fulfillmentSector, plannedSendDate: row.plannedSendDate,
        } : null,
      })),
      total: Number(filtered[0]?.total ?? 0),
      visibleTotal: Number(counts[0]?.total ?? 0),
      page,
      pageSize,
      quickCounts: {
        mine: Number(counts[0]?.mine ?? 0),
        overdue: Number(counts[0]?.overdue ?? 0),
        dueToday: Number(counts[0]?.dueToday ?? 0),
        pendingConfirmation: Number(counts[0]?.pendingConfirmation ?? 0),
      },
    };
  }

  async readPreferences(session: LawSession): Promise<LawTaskListPreferences> {
    const stored = await this.readStored(session, TASK_VIEW);
    // A stored shape that no longer matches the available columns falls back to the defaults.
    return isLawTaskListPreferences(stored) ? stored : defaultLawTaskListPreferences();
  }

  async savePreferences(session: LawSession, preferences: LawTaskListPreferences): Promise<void> {
    if (!isLawTaskListPreferences(preferences)) throw new InvalidViewPreferencesError();
    await this.writeStored(session, TASK_VIEW, preferences);
  }

  /** Widgets, positions and visibility of the central page. Only the layout is stored; access is checked by the route. */
  async readCentralLayout(session: LawSession): Promise<LawCentralLayout> {
    const stored = await this.readStored(session, CENTRAL_VIEW);
    return isLawCentralLayout(stored) ? stored : defaultLawCentralLayout();
  }

  async saveCentralLayout(session: LawSession, layout: LawCentralLayout): Promise<void> {
    if (!isLawCentralLayout(layout)) throw new InvalidViewPreferencesError();
    await this.writeStored(session, CENTRAL_VIEW, layout);
  }

  /**
   * Cartões do Painel geral e as suas posições: a disposição do usuário; sem ela, o padrão da unidade; sem ele, o do sistema.
   * Os cartões que a chefia travou voltam sempre. Só a disposição é guardada: cada cartão consulta os próprios dados, com as permissões do usuário.
   */
  async readHomeLayout(session: LawSession): Promise<LawHomeLayout> {
    const stored = await this.readStored(session, HOME_VIEW);
    const unitDefault = await this.readUnitDefault(session);
    const base = isLawHomeLayout(stored) ? upgradeLawHomeLayout(stored)
      : unitDefault ? { version: unitDefault.version, cards: unitDefault.cards } : defaultLawHomeLayout();
    return withLockedCards(base, unitDefault);
  }

  async saveHomeLayout(session: LawSession, layout: LawHomeLayout): Promise<void> {
    if (!isLawHomeLayout(layout)) throw new InvalidViewPreferencesError();
    const locked = (await this.readUnitDefault(session))?.locked ?? [];
    const kept = new Set(layout.cards.map((card) => card.id));
    if (locked.some((id) => !kept.has(id))) throw new LockedCardRemovedError();
    await this.writeStored(session, HOME_VIEW, upgradeLawHomeLayout(layout));
  }

  /**
   * Tema escolhido pela pessoa (REI-888): acompanha a pessoa em todas as unidades da organização. A tabela guarda uma
   * linha por lotação; vence a escolha mais recente. `null`: nunca escolheu, e a tela usa o claro.
   */
  async readTheme(session: LawSession): Promise<{ choice: ThemeChoice | null }> {
    const [rows] = await this.pool.execute<Array<RowDataPacket & { choice: unknown }>>(`SELECT preferences->>'$.choice' AS choice
      FROM law_user_view_preferences WHERE issuer = ? AND subject = ? AND organization_id = ? AND view_code = ?
      ORDER BY updated_at DESC LIMIT 1`,
    [session.issuer, session.subject, session.tenant.organizationId, THEME_VIEW]);
    return { choice: THEME_CHOICES.find((item) => item === rows[0]?.choice) ?? null };
  }

  async saveTheme(session: LawSession, choice: ThemeChoice): Promise<void> {
    // A data muda mesmo quando o valor se repete: é ela que diz qual lotação tem a escolha mais recente.
    await this.pool.execute(`INSERT INTO law_user_view_preferences
      (issuer, subject, organization_id, unit_id, view_code, preferences) VALUES (?, ?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE preferences = VALUES(preferences), updated_at = CURRENT_TIMESTAMP(3)`,
    [session.issuer, session.subject, session.tenant.organizationId, session.tenant.unitId, THEME_VIEW, JSON.stringify({ choice })]);
  }

  async readHomeSettings(session: LawSession, canManage: boolean): Promise<LawHomeSettings> {
    return { locked: (await this.readUnitDefault(session))?.locked ?? [], canManage };
  }

  async readUnitDefault(session: LawSession): Promise<LawHomeUnitDefault | null> {
    const [rows] = await this.pool.execute<Array<RowDataPacket & { layout: unknown; locked_cards: unknown }>>(`SELECT layout, locked_cards
      FROM law_home_unit_defaults WHERE organization_id = ? AND unit_id = ?`, [session.tenant.organizationId, session.tenant.unitId]);
    const row = rows[0];
    if (!row) return null;
    const parse = (value: unknown) => (typeof value === 'string' ? JSON.parse(value) : value);
    const layout = parse(row.layout) as { version?: unknown; cards?: unknown };
    const found = { version: layout?.version ?? 1, cards: layout?.cards, locked: parse(row.locked_cards) };
    return isLawHomeUnitDefault(found) ? upgradeLawHomeLayout(found) : null;
  }

  async saveUnitDefault(session: LawSession, value: LawHomeUnitDefault): Promise<void> {
    if (!isLawHomeUnitDefault(value)) throw new InvalidViewPreferencesError();
    await this.pool.execute(`INSERT INTO law_home_unit_defaults (organization_id, unit_id, layout, locked_cards, updated_by)
      VALUES (?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE layout = VALUES(layout), locked_cards = VALUES(locked_cards), updated_by = VALUES(updated_by)`,
    [session.tenant.organizationId, session.tenant.unitId, JSON.stringify(upgradeLawHomeLayout({ version: value.version, cards: value.cards })), JSON.stringify(value.locked), session.subject]);
  }

  async clearUnitDefault(session: LawSession): Promise<void> {
    await this.pool.execute('DELETE FROM law_home_unit_defaults WHERE organization_id = ? AND unit_id = ?', [session.tenant.organizationId, session.tenant.unitId]);
  }

  private async readStored(session: LawSession, view: string): Promise<unknown> {
    const [rows] = await this.pool.execute<Array<RowDataPacket & { preferences: unknown }>>(`SELECT preferences
      FROM law_user_view_preferences
      WHERE issuer = ? AND subject = ? AND organization_id = ? AND unit_id = ? AND view_code = ?`,
    [session.issuer, session.subject, session.tenant.organizationId, session.tenant.unitId, view]);
    return typeof rows[0]?.preferences === 'string' ? JSON.parse(rows[0].preferences) : rows[0]?.preferences;
  }

  private async writeStored(session: LawSession, view: string, value: unknown): Promise<void> {
    await this.pool.execute(`INSERT INTO law_user_view_preferences
      (issuer, subject, organization_id, unit_id, view_code, preferences) VALUES (?, ?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE preferences = VALUES(preferences)`,
    [session.issuer, session.subject, session.tenant.organizationId, session.tenant.unitId, view, JSON.stringify(value)]);
  }

  private async requireWorkspace(session: LawSession, spaceId: string): Promise<void> {
    const [rows] = await this.pool.execute<RowDataPacket[]>(`SELECT space_id FROM law_work_spaces
      WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND status = 'active' LIMIT 1`,
    [session.tenant.organizationId, session.tenant.unitId, spaceId]);
    if (!rows.length) throw new ListingWorkspaceNotFoundError();
  }

  /**
   * Tasks of the scope the user may see: one workspace, or every active workspace of the unit (REI-830). The effective
   * process is the expedition's, or the task's own, and its secrecy applies in both scopes.
   */
  private visibleTasks(session: LawSession, role: LawRole, scope: SpaceScope): { from: string; where: string; values: SqlValue[] } {
    const visibility = processVisibilitySql('p', session, role);
    const spaces = spaceScopeSql('wi', scope);
    return {
      from: `FROM law_work_items AS wi
        JOIN law_work_item_types AS t ON t.organization_id = wi.organization_id AND t.unit_id = wi.unit_id
          AND t.space_id = wi.space_id AND t.item_type_id = wi.item_type_id
        JOIN law_workflow_states AS s ON s.organization_id = wi.organization_id AND s.unit_id = wi.unit_id
          AND s.space_id = wi.space_id AND s.workflow_id = wi.workflow_id AND s.state_id = wi.state_id
        LEFT JOIN law_work_items AS parent ON parent.organization_id = wi.organization_id AND parent.unit_id = wi.unit_id
          AND parent.space_id = wi.space_id AND parent.work_item_id = wi.parent_item_id
        JOIN law_processes AS p ON p.organization_id = wi.organization_id AND p.unit_id = wi.unit_id
          AND p.process_id = COALESCE(parent.process_id, wi.process_id)
        LEFT JOIN law_user_unit_assignments AS a ON a.issuer = wi.assignee_issuer AND a.subject = wi.assignee_subject
          AND a.organization_id = wi.organization_id AND a.unit_id = wi.unit_id`,
      where: `wi.organization_id = ? AND wi.unit_id = ? AND ${spaces.sql} AND t.code NOT IN ('expedition', 'determination') AND ${visibility.sql}`,
      values: [session.tenant.organizationId, session.tenant.unitId, ...spaces.values, ...visibility.values],
    };
  }

  private filters(session: LawSession, query: LawTaskListQuery, day: { start: Date; end: Date }, zone: string): { sql: string; values: SqlValue[] } {
    const clauses: string[] = [];
    const values: SqlValue[] = [];
    const add = (clause: string, ...clauseValues: SqlValue[]) => { clauses.push(clause); values.push(...clauseValues); };
    const search = query.q?.trim();
    if (search) {
      const pattern = likePattern(search);
      const digits = /^[\d.\-\s]+$/.test(search) ? search.replace(/\D/g, '') : '';
      const code = shortTaskCodePattern(search);
      if (code) add('(wi.title LIKE ? OR a.display_name LIKE ? OR wi.title LIKE ?)', pattern, pattern, code);
      else if (digits) add('(wi.title LIKE ? OR a.display_name LIKE ? OR p.cnj_digits LIKE ?)', pattern, pattern, `%${digits}%`);
      else add('(wi.title LIKE ? OR a.display_name LIKE ?)', pattern, pattern);
    }
    if (query.mine) add('wi.assignee_issuer = ? AND wi.assignee_subject = ?', session.issuer, session.subject);
    if (query.due === 'overdue') add('s.is_terminal = FALSE AND wi.due_at < ?', day.start);
    if (query.due === 'today') add('s.is_terminal = FALSE AND wi.due_at >= ? AND wi.due_at < ?', day.start, day.end);
    if (query.dueFrom) add('wi.due_at >= ?', namedDayBounds(query.dueFrom, zone).start);
    if (query.dueTo) add('wi.due_at < ?', namedDayBounds(query.dueTo, zone).end);
    if (query.open) add('s.is_terminal = FALSE');
    if (query.pending) add('s.is_terminal = FALSE AND wi.assignment_pending = TRUE');
    if (query.type) add('t.code = ?', query.type);
    if (query.stage) add('s.code = ?', query.stage);
    if (query.assignee) add('wi.assignee_subject = ?', query.assignee);
    if (query.priority) add('COALESCE(parent.priority, wi.priority) = ?', query.priority);
    return { sql: clauses.map((clause) => ` AND ${clause}`).join(''), values };
  }

  private async groupSummaries(session: LawSession, role: LawRole, scope: SpaceScope, rows: readonly TaskRow[]): Promise<Map<string, GroupRow>> {
    if (!rows.length) return new Map();
    const ids = [...new Set(rows.flatMap((row) => row.expeditionId ? [row.expeditionId] : []))];
    const standalone = rows.some((row) => !row.expeditionId);
    const scopes = [
      ...(standalone ? ['parent.work_item_id IS NULL'] : []),
      ...(ids.length ? [`parent.work_item_id IN (${ids.map(() => '?').join(', ')})`] : []),
    ];
    const visible = this.visibleTasks(session, role, scope);
    const [summaries] = await this.pool.execute<GroupRow[]>(`SELECT wi.space_id AS spaceId, parent.work_item_id AS expeditionId,
        MAX(parent.title) AS title,
        MAX(parent.created_at) AS createdAt,
        MAX(parent.origin) AS origin,
        SUM(s.category = 'completed') AS completed,
        SUM(s.category <> 'cancelled') AS countable
      ${visible.from} WHERE ${visible.where} AND (${scopes.join(' OR ')})
      GROUP BY wi.space_id, parent.work_item_id`, [...visible.values, ...ids]);
    return new Map(summaries.map((summary) => [groupOf(summary.spaceId, summary.expeditionId), summary]));
  }

  private async legalPriorities(session: LawSession, processIds: readonly string[]): Promise<Map<string, LawLegalPriorityCode[]>> {
    const result = new Map<string, LawLegalPriorityCode[]>();
    if (!processIds.length) return result;
    const [rows] = await this.pool.execute<Array<RowDataPacket & { processId: string; code: LawLegalPriorityCode }>>(`SELECT
      process_id AS processId, priority_code AS code FROM law_process_legal_priorities
      WHERE organization_id = ? AND unit_id = ? AND process_id IN (${processIds.map(() => '?').join(', ')})
      ORDER BY priority_code`, [session.tenant.organizationId, session.tenant.unitId, ...processIds]);
    for (const row of rows) result.set(row.processId, [...(result.get(row.processId) ?? []), row.code]);
    return result;
  }

  private async transitions(session: LawSession, spaceId: string, workflowIds: readonly string[]): Promise<Map<string, TransitionVersion[]>> {
    const result = new Map<string, TransitionVersion[]>();
    if (!workflowIds.length) return result;
    const [rows] = await this.pool.execute<Array<RowDataPacket & { workflowId: string; fromId: string; code: string; name: string; category: string; validFrom: Date; validTo: Date | null }>>(`SELECT
      tr.workflow_id AS workflowId, tr.from_state_id AS fromId, target.code, target.name, target.category,
      tr.valid_from AS validFrom, tr.valid_to AS validTo
      FROM law_workflow_transitions AS tr
      JOIN law_workflow_states AS target ON target.organization_id = tr.organization_id AND target.unit_id = tr.unit_id
        AND target.space_id = tr.space_id AND target.workflow_id = tr.workflow_id AND target.state_id = tr.to_state_id
      JOIN law_workflow_states AS source ON source.organization_id = tr.organization_id AND source.unit_id = tr.unit_id
        AND source.space_id = tr.space_id AND source.workflow_id = tr.workflow_id AND source.state_id = tr.from_state_id
      WHERE tr.organization_id = ? AND tr.unit_id = ? AND tr.space_id = ? AND target.category <> 'cancelled'
        AND NOT (source.code = 'awaiting_signature' AND target.category = 'completed')
        AND tr.workflow_id IN (${workflowIds.map(() => '?').join(', ')})
      ORDER BY target.position`, [session.tenant.organizationId, session.tenant.unitId, spaceId, ...workflowIds]);
    for (const row of rows) {
      const key = `${row.workflowId}/${row.fromId}`;
      result.set(key, [...(result.get(key) ?? []), { code: row.code, name: row.name, category: row.category, validFrom: row.validFrom, validTo: row.validTo }]);
    }
    return result;
  }
}

const spaceParams = {
  type: 'object', additionalProperties: false, required: ['spaceId'],
  properties: { spaceId: { type: 'string', minLength: 1, maxLength: 64 } },
} as const;

export function registerWorkListingRoutes(app: FastifyInstance, pool: Pool, service = new WorkListingService(pool)): void {
  registerDomainErrors(app, workListingErrors);

  // Auditors need to choose a workspace even without access to the task list.
  app.get('/workspaces', { config: { permission: 'authorized' } }, async (request, reply) => {
    const { session, authorization } = lawContext(request);
    if (!hasAnyLawPermission(authorization, ['work.read', 'audit.read'])) return reply.code(403).send({ error: 'permission_denied' });
    return service.listWorkspaces(session);
  });

  app.get<{ Params: { spaceId: string }; Querystring: LawTaskListQuery }>('/workspaces/:spaceId/tasks', {
    schema: { params: spaceParams, querystring: lawTaskListQuerySchema }, config: { permission: 'work.read' },
  }, async (request) => {
    const { session, authorization } = lawContext(request);
    return service.listTasks(session, authorization.role, request.params.spaceId, request.query);
  });

  app.get<{ Params: { spaceId: string }; Querystring: LawExpeditionListQuery }>('/workspaces/:spaceId/expedition-list', {
    schema: { params: spaceParams, querystring: lawExpeditionListQuerySchema }, config: { permission: 'work.read' },
  }, async (request) => {
    const { session, authorization } = lawContext(request);
    return service.listExpeditions(session, authorization.role, request.params.spaceId, request.query);
  });

  app.get<{ Params: { spaceId: string } }>('/workspaces/:spaceId/members', { schema: { params: spaceParams }, config: { permission: 'work.assign' } },
    async (request) => service.listMembers(lawContext(request).session, request.params.spaceId));

  app.get<{ Params: { spaceId: string }; Querystring: { purpose: AssignmentCandidatePurpose } }>(
    '/workspaces/:spaceId/assignment-candidates', {
      schema: { params: spaceParams, querystring: { type: 'object', additionalProperties: false, required: ['purpose'],
        properties: { purpose: { type: 'string', enum: ['manual', 'creation_rule'] } } } },
      config: { permission: 'work.assign' },
    }, async (request) => service.listAssignmentCandidates(lawContext(request).session, request.params.spaceId, request.query.purpose));

  app.get('/me/view-preferences/tasks', { config: { permission: 'work.read' } }, async (request) => service.readPreferences(lawContext(request).session));

  app.put<{ Body: LawTaskListPreferences }>('/me/view-preferences/tasks', {
    schema: { body: lawTaskListPreferencesSchema }, config: { permission: 'work.read' },
  }, async (request, reply) => {
    await service.savePreferences(lawContext(request).session, request.body);
    return reply.code(204).send();
  });
  app.get('/me/view-preferences/central', { config: { permission: 'work.read' } }, async (request) => service.readCentralLayout(lawContext(request).session));

  app.put<{ Body: LawCentralLayout }>('/me/view-preferences/central', {
    schema: { body: lawCentralLayoutSchema }, config: { permission: 'work.read' },
  }, async (request, reply) => {
    await service.saveCentralLayout(lawContext(request).session, request.body);
    return reply.code(204).send();
  });

  // O tema vale em qualquer tela: basta ter perfil na unidade.
  app.get('/me/view-preferences/theme', { config: { permission: 'authorized' } }, async (request) => service.readTheme(lawContext(request).session));

  app.put<{ Body: { choice: ThemeChoice } }>('/me/view-preferences/theme', {
    schema: { body: { type: 'object', additionalProperties: false, required: ['choice'], properties: { choice: { type: 'string', enum: [...THEME_CHOICES] } } } },
    config: { permission: 'authorized' },
  }, async (request, reply) => {
    await service.saveTheme(lawContext(request).session, request.body.choice);
    return reply.code(204).send();
  });

  // O Painel geral reúne cartões de vários módulos; basta uma permissão de leitura de qualquer um deles para abri-lo.
  const HOME_READ: LawPermission[] = ['work.read', 'process.read', 'person.read', 'profiles.read', 'audit.read'];
  app.get('/me/view-preferences/home', { config: { permission: 'authorized' } }, async (request, reply) => {
    const { session, authorization } = lawContext(request);
    if (!hasAnyLawPermission(authorization, HOME_READ)) return reply.code(403).send({ error: 'permission_denied' });
    return service.readHomeLayout(session);
  });

  app.put<{ Body: LawHomeLayout }>('/me/view-preferences/home', {
    schema: { body: lawHomeLayoutSchema }, config: { permission: 'authorized' },
  }, async (request, reply) => {
    const { session, authorization } = lawContext(request);
    if (!hasAnyLawPermission(authorization, HOME_READ)) return reply.code(403).send({ error: 'permission_denied' });
    await service.saveHomeLayout(session, request.body);
    return reply.code(204).send();
  });

  // Cartões travados e se quem pergunta pode gerir o padrão da unidade (a mesma permissão do catálogo de expedições).
  app.get('/home/settings', { config: { permission: 'authorized' } }, async (request, reply) => {
    const { session, authorization } = lawContext(request);
    if (!hasAnyLawPermission(authorization, HOME_READ)) return reply.code(403).send({ error: 'permission_denied' });
    return service.readHomeSettings(session, hasLawPermission(authorization, 'work.catalog.manage'));
  });

  app.put<{ Body: LawHomeUnitDefault }>('/home/unit-default', {
    schema: { body: lawHomeUnitDefaultSchema }, config: { permission: 'work.catalog.manage' },
  }, async (request, reply) => {
    await service.saveUnitDefault(lawContext(request).session, request.body);
    return reply.code(204).send();
  });

  app.delete('/home/unit-default', { config: { permission: 'work.catalog.manage' } }, async (request, reply) => {
    await service.clearUnitDefault(lawContext(request).session);
    return reply.code(204).send();
  });
}
