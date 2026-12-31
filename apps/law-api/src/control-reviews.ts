import type { LawSession } from '@fokus/auth';
import { LAW_CUSTODY_END_REASON_LABELS, LAW_CUSTODY_END_REASONS, lawControlReviewPreviewSchema, type LawControlReviewDecision, type LawControlReviewPreview, type LawCustodyEndReason } from '@fokus/contracts';
import type { FastifyInstance } from 'fastify';
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { hasLawPermission, processVisibilitySql, type AuthorizationSnapshot, type LawRole } from './authorization.js';
import { ControlListService, ControlRecordInvalidError } from './control-lists.js';
import { CustodyService } from './custodies.js';
import { registerDomainErrors, type DomainErrorMapping } from './http-errors.js';
import { lawContext } from './permission-gate.js';
import { formatCnjNumber } from './processes.js';
import { calendarDayOf, unitToday } from './unit-calendar.js';
import { addCivilDays, unitTimeZones } from './unit-time-zone.js';

/**
 * Decisão da revisão periódica (Jorge, 27/12/2026). A tarefa de revisão, aberta pelo sistema, só é concluída com a decisão: prorrogar conta
 * o prazo de novo a partir dela, encerrar tira da lista. O sistema registra; quem decide é a magistrada.
 *
 * Nada é perguntado quando a decisão já foi registrada por outro caminho (a lista ou a ficha do processo): a data-base avançou, ou o
 * registro ou a prisão terminou.
 */
type Database = Pick<Pool, 'execute'> | Pick<PoolConnection, 'execute'>;
export class ControlReviewRequiredError extends Error {}
export class ControlReviewForbiddenError extends Error {}

/** O que quem conclui respondeu, e se o perfil pode decidir sobre registros e sobre prisões. */
export type ControlReviewAnswer = { decision?: LawControlReviewDecision; allowed: { record: boolean; custody: boolean } };
export const mayDecideReview = (authorization: AuthorizationSnapshot): ControlReviewAnswer['allowed'] => {
  const reads = hasLawPermission(authorization, 'process.read') && hasLawPermission(authorization, 'person.read');
  // A prisão se altera com a mesma permissão da ficha do processo.
  return { record: reads, custody: reads && hasLawPermission(authorization, 'process.create') };
};

const awaiting = `law_control_list_reviews AS rv
  JOIN law_control_lists AS l ON l.organization_id = rv.organization_id AND l.unit_id = rv.unit_id AND l.list_id = rv.list_id AND l.archived_at IS NULL
  LEFT JOIN law_control_list_records AS r ON r.organization_id = rv.organization_id AND r.unit_id = rv.unit_id AND r.record_id = rv.record_id AND r.closed_on IS NULL AND r.base_on <= rv.base_on
  LEFT JOIN law_person_custodies AS c ON c.organization_id = rv.organization_id AND c.unit_id = rv.unit_id AND c.custody_id = rv.custody_id AND c.ended_on IS NULL AND c.custody_type = 'preventive' AND c.review_base_on <= rv.base_on`;
const undecided = '(r.record_id IS NOT NULL OR c.custody_id IS NOT NULL)';
type ReviewRow = RowDataPacket & { listId: string; listName: string; reviewDays: number | null; closeReasons: unknown; recordId: string | null; custodyId: string | null; processId: string; personId: string; baseOn: string; nextReviewOn: string | null };

async function reviewOf(db: Database, session: LawSession, spaceId: string, taskId: string): Promise<ReviewRow | null> {
  const [rows] = await db.execute<ReviewRow[]>(`SELECT l.list_id AS listId, l.name AS listName, l.review_days AS reviewDays, l.close_reasons AS closeReasons, r.record_id AS recordId, c.custody_id AS custodyId,
      COALESCE(r.process_id, c.process_id) AS processId, COALESCE(r.person_id, c.person_id) AS personId, DATE_FORMAT(COALESCE(r.base_on, c.review_base_on), '%Y-%m-%d') AS baseOn,
      DATE_FORMAT(r.next_review_on, '%Y-%m-%d') AS nextReviewOn
    FROM ${awaiting} WHERE rv.organization_id = ? AND rv.unit_id = ? AND rv.space_id = ? AND rv.task_id = ? AND ${undecided} LIMIT 1`,
  [session.tenant.organizationId, session.tenant.unitId, spaceId, taskId]);
  return rows[0] ?? null;
}

/** Das tarefas dadas, as que são revisão ainda sem decisão, com o nome da lista. */
export async function pendingControlReviews(db: Database, session: LawSession, tasks: readonly { spaceId: string; id: string }[]): Promise<(task: { spaceId: string; id: string }) => string | undefined> {
  if (!tasks.length) return () => undefined;
  const [rows] = await db.execute<Array<RowDataPacket & { spaceId: string; taskId: string; name: string }>>(`SELECT rv.space_id AS spaceId, rv.task_id AS taskId, l.name FROM ${awaiting}
    WHERE rv.organization_id = ? AND rv.unit_id = ? AND (rv.space_id, rv.task_id) IN (${tasks.map(() => '(?, ?)').join(', ')}) AND ${undecided}`,
  [session.tenant.organizationId, session.tenant.unitId, ...tasks.flatMap(({ spaceId, id }) => [spaceId, id])]);
  const names = new Map(rows.map((row) => [`${row.spaceId}/${row.taskId}`, row.name]));
  return ({ spaceId, id }) => names.get(`${spaceId}/${id}`);
}

/** O perfil abre o processo em que a prisão ou o registro está agora? Pode não ser o da tarefa: um processo ligado o recebeu. */
async function opens(db: Database, session: LawSession, role: LawRole, processId: string): Promise<boolean> {
  const visibility = processVisibilitySql('p', session, role);
  const [rows] = await db.execute<RowDataPacket[]>(`SELECT 1 FROM law_processes AS p WHERE p.organization_id = ? AND p.unit_id = ? AND p.process_id = ? AND ${visibility.sql} LIMIT 1`,
    [session.tenant.organizationId, session.tenant.unitId, processId, ...visibility.values]);
  return rows.length > 0;
}

/** Registra a decisão na transação da conclusão e devolve o processo decidido. Quem chama tem a tarefa travada e já conferiu o sigilo do processo dela. */
export async function decideControlReview(connection: PoolConnection, pool: Pool, session: LawSession, role: LawRole, spaceId: string, taskId: string, answer: ControlReviewAnswer | undefined): Promise<string | null> {
  const review = await reviewOf(connection, session, spaceId, taskId);
  if (!review) return null;
  if (!answer?.decision) throw new ControlReviewRequiredError();
  if (!answer.allowed[review.custodyId ? 'custody' : 'record'] || !await opens(connection, session, role, review.processId)) throw new ControlReviewForbiddenError();
  const { decision } = answer;
  // O fuso é lido pela conexão da transação: pedir outra ao pool, com todas em uso, travaria a API.
  const today = calendarDayOf(new Date(), await unitTimeZones(pool).zoneOf(session.tenant, connection));
  if (decision.decidedOn > today) throw new ControlRecordInvalidError();
  if (review.recordId) { await new ControlListService(pool).decide(connection, session, role, review.listId, review.recordId, decision, today, review.baseOn); return review.processId; }
  if (decision.outcome === 'closed' && !(LAW_CUSTODY_END_REASONS as readonly string[]).includes(decision.reason)) throw new ControlRecordInvalidError();
  await new CustodyService(pool).decide(connection, session, review.processId, review.personId, review.custodyId!, today, decision.outcome === 'closed'
    ? { endedOn: decision.decidedOn, reason: decision.reason as LawCustodyEndReason } : { reviewBaseOn: decision.decidedOn }, review.baseOn);
  return review.processId;
}

export class ControlReviewService {
  constructor(private readonly pool: Pool) {}

  /** O que a tela de concluir pergunta. Nulo: não é revisão, já foi decidida ou o perfil não abre a tarefa. */
  async preview(session: LawSession, role: LawRole, spaceId: string, taskId: string, allowed: ControlReviewAnswer['allowed']): Promise<LawControlReviewPreview | null> {
    const review = await reviewOf(this.pool, session, spaceId, taskId);
    if (!review) return null;
    const scope = [session.tenant.organizationId, session.tenant.unitId];
    const visibility = processVisibilitySql('p', session, role);
    const [found] = await this.pool.execute<Array<RowDataPacket & { cnj: string; fullName: string }>>(`SELECT p.cnj_digits AS cnj, pe.full_name AS fullName FROM law_processes AS p
      JOIN law_people AS pe ON pe.organization_id = p.organization_id AND pe.unit_id = p.unit_id AND pe.person_id = ?
      WHERE p.organization_id = ? AND p.unit_id = ? AND p.process_id = ? AND ${visibility.sql} LIMIT 1`, [review.personId, ...scope, review.processId, ...visibility.values]);
    const custody = Boolean(review.custodyId);
    if (!found[0]) {
      const [task] = await this.pool.execute<Array<RowDataPacket & { processId: string | null }>>(`SELECT COALESCE(parent.process_id, wi.process_id) AS processId FROM law_work_items AS wi
        LEFT JOIN law_work_items AS parent ON parent.organization_id = wi.organization_id AND parent.unit_id = wi.unit_id AND parent.space_id = wi.space_id AND parent.work_item_id = wi.parent_item_id
        WHERE wi.organization_id = ? AND wi.unit_id = ? AND wi.space_id = ? AND wi.work_item_id = ?`, [...scope, spaceId, taskId]);
      if (!task[0]?.processId || !await opens(this.pool, session, role, task[0].processId)) return null;
      // A tarefa é visível, mas o que ela revisa passou para um processo que o perfil não abre: diz só isso.
      return { list: { name: review.listName, reviewDays: null }, kind: custody ? 'custody' : 'record', cnj: '', personName: null, baseOn: review.baseOn, today: await unitToday(this.pool, session.tenant), nextReviewOn: null, reasons: [], allowed: false, restricted: true };
    }
    const reasons = (typeof review.closeReasons === 'string' ? JSON.parse(review.closeReasons) : review.closeReasons) as string[];
    return {
      list: { name: review.listName, reviewDays: review.reviewDays === null ? null : Number(review.reviewDays) }, kind: custody ? 'custody' : 'record', cnj: formatCnjNumber(found[0].cnj),
      personName: allowed.record ? found[0].fullName : null, baseOn: review.baseOn, today: await unitToday(this.pool, session.tenant),
      nextReviewOn: custody ? (review.reviewDays === null ? null : addCivilDays(review.baseOn, Number(review.reviewDays))) : review.nextReviewOn,
      reasons: custody ? LAW_CUSTODY_END_REASONS.map((code) => ({ code, label: LAW_CUSTODY_END_REASON_LABELS[code] })) : reasons.map((label) => ({ code: label, label })),
      allowed: allowed[custody ? 'custody' : 'record'],
    };
  }
}

export const controlReviewErrors: readonly DomainErrorMapping[] = [
  [ControlReviewRequiredError, 409, 'control_review_required'],
  [ControlReviewForbiddenError, 403, 'control_review_forbidden'],
];

const text = { type: 'string', minLength: 1, maxLength: 64 } as const;
export function registerControlReviewRoutes(app: FastifyInstance, pool: Pool, service = new ControlReviewService(pool)): void {
  registerDomainErrors(app, controlReviewErrors);
  app.get<{ Params: { spaceId: string; workItemId: string } }>('/workspaces/:spaceId/work-items/:workItemId/control-review', {
    schema: { params: { type: 'object', additionalProperties: false, required: ['spaceId', 'workItemId'], properties: { spaceId: text, workItemId: text } }, response: { 200: lawControlReviewPreviewSchema } },
    config: { permission: 'work.update' },
  }, async (request) => {
    const { session, authorization } = lawContext(request);
    return { review: await service.preview(session, authorization.role, request.params.spaceId, request.params.workItemId, mayDecideReview(authorization)) };
  });
}
