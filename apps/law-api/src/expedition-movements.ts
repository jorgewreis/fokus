import type { FastifyInstance } from 'fastify';
import type { LawSession } from '@fokus/auth';
import { isValidCnjNumber, lawProcessActsSchema, type LawActMovement, type LawActMovements, type LawCourtEntry, type LawProcessActs, type LawExpeditionMovement, type LawExpeditionMovementInput } from '@fokus/contracts';
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import type { LawRole } from './authorization.js';
import { moment } from './court-consultations.js';
import { registerDomainErrors } from './http-errors.js';
import { isJudgeAct, loadMovementTree, type MovementTree } from './idle-processes.js';
import { MovementProcessNotFoundError, movementKey } from './movement-links.js';
import { lawContext } from './permission-gate.js';
import { ProcessService } from './processes.js';
import { matchingAct, SectorMoveService, type UnitScope } from './sector-moves.js';

/**
 * Movimentações do DataJud que correspondem aos atos da unidade, para a expedição nascer ligada à que lhe deu origem.
 * A correspondência é a da movimentação entre setores: o código do CNJ decide antes do título. Aqui valem todos os atos,
 * inclusive os que não levam o processo a setor nenhum.
 */

/** A movimentação escolhida não consta mais da consulta, ou não corresponde ao ato informado. */
export class OriginMovementInvalidError extends Error {}

/** Só as mais novas: a lista serve para escolher a origem de um trabalho de agora. */
const MAX_MOVEMENTS = 50;
type Matched = Omit<LawActMovement, 'expeditions'>;

/** As que citam um ato, da mais nova para a mais antiga e sem repetição. */
export function actMovements(entries: readonly LawCourtEntry[], acts: ReadonlyArray<{ act: string; codes: readonly number[] }>): Matched[] {
  const known = acts.map((item) => ({ ...item, moves: true }));
  // O mesmo tipo de andamento se repete muito no processo: a comparação é feita uma vez para cada código e título.
  const found = new Map<string, string | null>();
  const actOf = (code: number, title: string): string | null => {
    const id = `${code}:${title}`;
    if (!found.has(id)) found.set(id, matchingAct([{ title, code }], known));
    return found.get(id)!;
  };
  const byKey = new Map<string, Matched>();
  for (const entry of [...entries].sort((one, other) => moment(other).localeCompare(moment(one)))) {
    const key = movementKey(entry);
    if (!key || !entry.code || byKey.has(key)) continue;
    const act = actOf(entry.code, entry.title);
    if (act) byKey.set(key, { key, code: entry.code, at: entry.at ?? entry.date, title: entry.title, act });
  }
  return [...byKey.values()];
}

/**
 * Despachos, decisões e sentenças do processo, e as movimentações que citam um ato da unidade: servem de motivo para incluir
 * alguém em uma lista de controle. `act` é nulo quando o ato do juiz não corresponde a nenhum dos cadastrados.
 */
export function processActs(entries: readonly LawCourtEntry[], acts: ReadonlyArray<{ act: string; codes: readonly number[] }>, tree: MovementTree): LawProcessActs['acts'] {
  const matched = new Map(actMovements(entries, acts).map((item) => [item.key, item.act]));
  const found = new Map<string, LawProcessActs['acts'][number]>();
  for (const entry of [...entries].sort((one, other) => moment(other).localeCompare(moment(one)))) {
    const at = entry.at ?? entry.date;
    const key = movementKey(entry) ?? `${at}:${entry.title}`;
    if (found.has(key) || !(matched.has(key) || isJudgeAct(entry, tree))) continue;
    found.set(key, { key, at, title: entry.title, act: matched.get(key) ?? null });
  }
  return [...found.values()].slice(0, MAX_MOVEMENTS);
}

async function consultedEntries(pool: Pool, scope: UnitScope, processId: string) {
  const [rows] = await pool.execute<Array<RowDataPacket & { entries: LawCourtEntry[] | null; consultedAt: Date | null }>>(`SELECT result_entries AS entries, consulted_at AS consultedAt
    FROM law_court_consultations WHERE organization_id = ? AND unit_id = ? AND process_id = ? AND source = 'datajud'`, [scope.organizationId, scope.unitId, processId]);
  const entries = rows[0]?.entries ?? [];
  const acts = entries.length ? (await new SectorMoveService(pool).listActs(scope)).map((item) => ({ act: item.act, codes: item.movements.map(({ code }) => code) })) : [];
  return { consultedAt: rows[0]?.consultedAt?.toISOString() ?? null, entries, acts };
}

/** Um ato do processo, pela chave que a tela recebeu. Nulo quando a última consulta não o traz mais. */
export async function processActByKey(pool: Pool, scope: UnitScope, processId: string, key: string): Promise<LawProcessActs['acts'][number] | null> {
  const { entries, acts } = await consultedEntries(pool, scope, processId);
  return entries.length ? processActs(entries, acts, await loadMovementTree(pool)).find((item) => item.key === key) ?? null : null;
}

async function consultedMovements(pool: Pool, scope: UnitScope, processId: string): Promise<{ consultedAt: string | null; movements: Matched[] }> {
  const { consultedAt, entries, acts } = await consultedEntries(pool, scope, processId);
  return { consultedAt, movements: actMovements(entries, acts) };
}

/** Confere no servidor a movimentação escolhida na tela. O título e a data gravados são os da consulta, nunca os do pedido. */
export async function originMovement(pool: Pool, scope: UnitScope, processId: string, origin: string, input: LawExpeditionMovementInput): Promise<LawExpeditionMovement> {
  const found = (await consultedMovements(pool, scope, processId)).movements.find((item) => item.key === input.key);
  if (!found || found.act !== origin) throw new OriginMovementInvalidError();
  return { key: found.key, code: found.code, at: found.at, title: found.title, courtId: input.courtId ?? null };
}

type ExpeditionScope = readonly [organizationId: string, unitId: string, spaceId: string, expeditionId: string];

export async function saveOriginMovement(connection: PoolConnection, scope: ExpeditionScope, processId: string, movement: LawExpeditionMovement): Promise<void> {
  await connection.execute(`INSERT INTO law_expedition_movements (organization_id, unit_id, space_id, expedition_id, process_id, movement_key, movement_code, movement_at, movement_title, court_movement_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [...scope, processId, movement.key, movement.code, movement.at, movement.title.slice(0, 500), movement.courtId]);
}

export async function readOriginMovement(database: Pick<Pool, 'execute'>, scope: ExpeditionScope): Promise<LawExpeditionMovement | null> {
  const [rows] = await database.execute<Array<RowDataPacket & LawExpeditionMovement>>(`SELECT movement_key AS \`key\`, movement_code AS code, movement_at AS at, movement_title AS title, court_movement_id AS courtId
    FROM law_expedition_movements WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND expedition_id = ?`, [...scope]);
  const row = rows[0];
  return row ? { key: row.key, code: row.code, at: row.at, title: row.title, courtId: row.courtId } : null;
}

/** Trocada a origem, a movimentação deixa de corresponder ao ato, e o vínculo sai. Devolve o que saiu, para a auditoria. */
export async function dropOriginMovement(connection: PoolConnection, scope: ExpeditionScope): Promise<string | null> {
  const current = await readOriginMovement(connection, scope);
  if (current) await connection.execute('DELETE FROM law_expedition_movements WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND expedition_id = ?', [...scope]);
  return current?.key ?? null;
}

export class ExpeditionMovementService {
  constructor(private readonly pool: Pool) {}

  /** Os atos do processo, para o motivo da inclusão em lista de controle. */
  async actsOf(session: LawSession, role: LawRole, cnj: string): Promise<LawProcessActs> {
    const process = await new ProcessService(this.pool).findByCnj(session, role, cnj);
    if (!process) throw new MovementProcessNotFoundError();
    const { consultedAt, entries, acts } = await consultedEntries(this.pool, session.tenant, process.id);
    return { consultedAt, acts: entries.length ? processActs(entries, acts, await loadMovementTree(this.pool)) : [] };
  }

  async forProcess(session: LawSession, role: LawRole, cnj: string): Promise<LawActMovements> {
    const process = await new ProcessService(this.pool).findByCnj(session, role, cnj);
    if (!process) throw new MovementProcessNotFoundError();
    const { consultedAt, movements } = await consultedMovements(this.pool, session.tenant, process.id);
    // Quantas expedições cada uma já gerou. A cancelada não conta: o trabalho dela não foi feito.
    const [used] = await this.pool.execute<Array<RowDataPacket & { key: string; total: number | string }>>(`SELECT m.movement_key AS \`key\`, COUNT(*) AS total FROM law_expedition_movements AS m
      JOIN law_work_items AS wi ON wi.organization_id = m.organization_id AND wi.unit_id = m.unit_id AND wi.space_id = m.space_id AND wi.work_item_id = m.expedition_id
      JOIN law_workflow_states AS s ON s.organization_id = wi.organization_id AND s.unit_id = wi.unit_id AND s.space_id = wi.space_id AND s.workflow_id = wi.workflow_id
        AND s.state_id = wi.state_id AND s.category <> 'cancelled'
      WHERE m.organization_id = ? AND m.unit_id = ? AND m.process_id = ? GROUP BY m.movement_key`, [session.tenant.organizationId, session.tenant.unitId, process.id]);
    const totals = new Map(used.map((row) => [row.key, Number(row.total)]));
    return { consultedAt, movements: movements.slice(0, MAX_MOVEMENTS).map((item) => ({ ...item, expeditions: totals.get(item.key) ?? 0 })) };
  }
}

export function registerExpeditionMovementRoutes(app: FastifyInstance, pool: Pool, service = new ExpeditionMovementService(pool)): void {
  registerDomainErrors(app, [[MovementProcessNotFoundError, 404, 'process_not_found']]);
  app.get<{ Params: { cnj: string } }>('/processes/:cnj/act-movements', {
    schema: { params: { type: 'object', additionalProperties: false, required: ['cnj'], properties: { cnj: { type: 'string', minLength: 1, maxLength: 25 } } } },
    config: { permission: ['process.read', 'work.create'] },
  }, async (request, reply) => {
    const { session, authorization } = lawContext(request);
    if (!isValidCnjNumber(request.params.cnj)) return reply.code(422).send({ error: 'invalid_cnj' });
    return service.forProcess(session, authorization.role, request.params.cnj);
  });  app.get<{ Params: { cnj: string } }>('/processes/:cnj/acts', {
    schema: { params: { type: 'object', additionalProperties: false, required: ['cnj'], properties: { cnj: { type: 'string', minLength: 1, maxLength: 25 } } }, response: { 200: lawProcessActsSchema } },
    config: { permission: 'process.read' },
  }, async (request, reply) => {
    const { session, authorization } = lawContext(request);
    if (!isValidCnjNumber(request.params.cnj)) return reply.code(422).send({ error: 'invalid_cnj' });
    return service.actsOf(session, authorization.role, request.params.cnj);
  });
}
