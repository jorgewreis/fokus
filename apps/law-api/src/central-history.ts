import type { Pool, RowDataPacket } from 'mysql2/promise';
import type { FastifyInstance } from 'fastify';
import type { LawCentralHistory, LawCentralHistoryDay } from '@fokus/contracts';
import type { LawSession } from '@fokus/auth';
import { lawSpaceScopeParamsSchema } from '@fokus/contracts';
import { registerDomainErrors, type DomainErrorMapping } from './http-errors.js';
import { lawContext } from './permission-gate.js';
import { readSpaceScope, spaceScopeSql } from './space-scope.js';
import { addCivilDays, DEFAULT_UNIT_TIME_ZONE, unitTimeZones, zonedDay, type UnitTimeZoneSource } from './unit-time-zone.js';

export const CENTRAL_HISTORY_MAX_DAYS = 70;

export class CentralHistoryWorkspaceNotFoundError extends Error {}
export class InvalidCentralHistoryError extends Error {}

/** Intervalo de dias civis, de `days` dias terminando hoje no fuso da unidade (inclusive). */
export function historyRange(now: Date, days: number, zone: string = DEFAULT_UNIT_TIME_ZONE): { from: string; to: string; list: string[] } {
  const to = zonedDay(now, zone);
  const list: string[] = [];
  for (let offset = days - 1; offset >= 0; offset -= 1) list.push(addCivilDays(to, -offset));
  return { from: list[0]!, to, list };
}

type UnitRow = RowDataPacket & { day: string; overdue: number | string; dueToday: number | string; pendingConfirmation: number | string };
type PersonRow = RowDataPacket & { day: string; open: number | string; overdue: number | string; dueToday: number | string; pendingConfirmation: number | string };

/**
 * Histórico da Central: retrato da unidade para quem tem work.read, e retrato próprio ("minhas")
 * para o usuário autenticado. Retratos de outras pessoas nunca são devolvidos.
 * Dias sem gravação aparecem como nulos, para a tela mostrar lacuna em vez de zero.
 *
 * Com o espaço `all` (REI-830), cada dia soma os retratos dos espaços ativos da unidade; o dia só é lacuna se nenhum
 * espaço gravou. Os retratos são contados sem o sigilo de quem lê (comportamento anterior, fora deste escopo).
 */
export class CentralHistoryService {
  constructor(
    private readonly pool: Pool,
    private readonly now: () => Date = () => new Date(),
    private readonly zones: UnitTimeZoneSource = unitTimeZones(pool),
  ) {}

  async history(session: LawSession, spaceId: string, days: number): Promise<LawCentralHistory> {
    if (!Number.isInteger(days) || days < 1 || days > CENTRAL_HISTORY_MAX_DAYS) throw new InvalidCentralHistoryError();
    const scope = await readSpaceScope(this.pool, session, spaceId);
    if (!scope) throw new CentralHistoryWorkspaceNotFoundError();

    const timeZone = await this.zones.zoneOf(session.tenant);
    const { from, to, list } = historyRange(this.now(), days, timeZone);
    const spaces = spaceScopeSql('x', scope);
    // Somas por dia: com um espaço só, cada dia tem uma linha e a soma é a própria linha.
    const [unitRows] = await this.pool.execute<UnitRow[]>(`SELECT DATE_FORMAT(x.snapshot_day, '%Y-%m-%d') AS day,
        SUM(x.overdue) AS overdue, SUM(x.due_today) AS dueToday, SUM(x.pending_confirmation) AS pendingConfirmation
      FROM law_central_daily_snapshots AS x
      WHERE x.organization_id = ? AND x.unit_id = ? AND ${spaces.sql} AND x.snapshot_day BETWEEN ? AND ?
      GROUP BY x.snapshot_day`,
    [session.tenant.organizationId, session.tenant.unitId, ...spaces.values, from, to]);
    const [personRows] = await this.pool.execute<PersonRow[]>(`SELECT DATE_FORMAT(x.snapshot_day, '%Y-%m-%d') AS day,
        SUM(x.open_tasks) AS open, SUM(x.overdue) AS overdue, SUM(x.due_today) AS dueToday,
        SUM(x.pending_confirmation) AS pendingConfirmation
      FROM law_central_daily_person_snapshots AS x
      WHERE x.organization_id = ? AND x.unit_id = ? AND ${spaces.sql} AND x.assignee_issuer = ? AND x.assignee_subject = ?
        AND x.snapshot_day BETWEEN ? AND ?
      GROUP BY x.snapshot_day`,
    [session.tenant.organizationId, session.tenant.unitId, ...spaces.values, session.issuer, session.subject, from, to]);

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
    return { spaceId, spaces: scope.spaces.length, timeZone, from, to, days: daysOut };
  }
}

export const centralHistoryErrors: readonly DomainErrorMapping[] = [
  [InvalidCentralHistoryError, 400, 'invalid_days'],
  [CentralHistoryWorkspaceNotFoundError, 404, 'workspace_not_found'],
];

export function registerCentralHistoryRoutes(app: FastifyInstance, pool: Pool, service = new CentralHistoryService(pool)): void {
  registerDomainErrors(app, centralHistoryErrors);
  app.get<{ Params: { spaceId: string }; Querystring: { days?: string } }>('/workspaces/:spaceId/central/history', {
    schema: { params: lawSpaceScopeParamsSchema }, config: { permission: 'work.read' },
  }, async (request) => {
    const { session } = lawContext(request);
    const days = request.query.days === undefined ? CENTRAL_HISTORY_MAX_DAYS : Number(request.query.days);
    return service.history(session, request.params.spaceId, days);
  });
}
