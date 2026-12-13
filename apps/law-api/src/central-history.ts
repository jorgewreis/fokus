import type { Pool, RowDataPacket } from 'mysql2/promise';
import type { FastifyInstance } from 'fastify';
import type { LawCentralHistory, LawCentralHistoryDay } from '@fokus/contracts';
import type { LawSession } from '@fokus/auth';
import { bahiaDay } from './central-snapshots.js';
import { registerDomainErrors, type DomainErrorMapping } from './http-errors.js';
import { lawContext } from './permission-gate.js';

export const CENTRAL_HISTORY_MAX_DAYS = 70;
const DAY_MS = 24 * 60 * 60 * 1000;

export class CentralHistoryWorkspaceNotFoundError extends Error {}
export class InvalidCentralHistoryError extends Error {}

/** Intervalo de dias civis, de `days` dias terminando hoje em Salvador (inclusive). */
export function historyRange(now: Date, days: number): { from: string; to: string; list: string[] } {
  const to = bahiaDay(now);
  const list: string[] = [];
  const end = new Date(`${to}T00:00:00Z`).getTime();
  for (let offset = days - 1; offset >= 0; offset -= 1) {
    list.push(new Date(end - offset * DAY_MS).toISOString().slice(0, 10));
  }
  return { from: list[0], to, list };
}

type UnitRow = RowDataPacket & { day: string; overdue: number; dueToday: number; pendingConfirmation: number };
type PersonRow = RowDataPacket & { day: string; open: number; overdue: number; dueToday: number; pendingConfirmation: number };

/**
 * Histórico da Central: retrato da unidade para quem tem work.read, e retrato próprio ("minhas")
 * para o usuário autenticado. Retratos de outras pessoas nunca são devolvidos.
 * Dias sem gravação aparecem como nulos, para a tela mostrar lacuna em vez de zero.
 */
export class CentralHistoryService {
  constructor(private readonly pool: Pool, private readonly now: () => Date = () => new Date()) {}

  async history(session: LawSession, spaceId: string, days: number): Promise<LawCentralHistory> {
    if (!Number.isInteger(days) || days < 1 || days > CENTRAL_HISTORY_MAX_DAYS) throw new InvalidCentralHistoryError();
    const [space] = await this.pool.execute<RowDataPacket[]>(`SELECT space_id FROM law_work_spaces
      WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND status = 'active' LIMIT 1`,
    [session.tenant.organizationId, session.tenant.unitId, spaceId]);
    if (!space.length) throw new CentralHistoryWorkspaceNotFoundError();

    const { from, to, list } = historyRange(this.now(), days);
    const [unitRows] = await this.pool.execute<UnitRow[]>(`SELECT DATE_FORMAT(snapshot_day, '%Y-%m-%d') AS day,
        overdue, due_today AS dueToday, pending_confirmation AS pendingConfirmation
      FROM law_central_daily_snapshots
      WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND snapshot_day BETWEEN ? AND ?`,
    [session.tenant.organizationId, session.tenant.unitId, spaceId, from, to]);
    const [personRows] = await this.pool.execute<PersonRow[]>(`SELECT DATE_FORMAT(snapshot_day, '%Y-%m-%d') AS day,
        open_tasks AS open, overdue, due_today AS dueToday, pending_confirmation AS pendingConfirmation
      FROM law_central_daily_person_snapshots
      WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND assignee_issuer = ? AND assignee_subject = ?
        AND snapshot_day BETWEEN ? AND ?`,
    [session.tenant.organizationId, session.tenant.unitId, spaceId, session.issuer, session.subject, from, to]);

    const unitByDay = new Map(unitRows.map((row) => [row.day, row]));
    const personByDay = new Map(personRows.map((row) => [row.day, row]));
    const daysOut: LawCentralHistoryDay[] = list.map((day) => {
      const unit = unitByDay.get(day);
      const person = personByDay.get(day);
      return {
        day,
        unit: unit ? { overdue: Number(unit.overdue), dueToday: Number(unit.dueToday), pendingConfirmation: Number(unit.pendingConfirmation) } : null,
        person: person ? {
          open: Number(person.open), overdue: Number(person.overdue),
          dueToday: Number(person.dueToday), pendingConfirmation: Number(person.pendingConfirmation),
        } : null,
      };
    });
    return { spaceId, from, to, days: daysOut };
  }
}

const spaceParams = {
  type: 'object', additionalProperties: false, required: ['spaceId'],
  properties: { spaceId: { type: 'string', minLength: 1, maxLength: 64 } },
} as const;

export const centralHistoryErrors: readonly DomainErrorMapping[] = [
  [InvalidCentralHistoryError, 400, 'invalid_days'],
  [CentralHistoryWorkspaceNotFoundError, 404, 'workspace_not_found'],
];

export function registerCentralHistoryRoutes(app: FastifyInstance, pool: Pool, service = new CentralHistoryService(pool)): void {
  registerDomainErrors(app, centralHistoryErrors);
  app.get<{ Params: { spaceId: string }; Querystring: { days?: string } }>('/workspaces/:spaceId/central/history', {
    schema: { params: spaceParams }, config: { permission: 'work.read' },
  }, async (request) => {
    const { session } = lawContext(request);
    const days = request.query.days === undefined ? CENTRAL_HISTORY_MAX_DAYS : Number(request.query.days);
    return service.history(session, request.params.spaceId, days);
  });
}
