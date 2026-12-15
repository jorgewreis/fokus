import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { LawSession } from '@fokus/auth';
import type { LawProcessSectorMove, LawSectorMoveAct } from '@fokus/contracts';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { hasLawPermission } from './authorization.js';
import { registerDomainErrors, type DomainErrorMapping } from './http-errors.js';
import { lawContext } from './permission-gate.js';

/**
 * Movimentação do processo entre Gabinete e Cartório (REI-683).
 * Sem registro, o processo está no Cartório. Atos como Despacho, Sentença, Decisão interlocutória e Termo de audiência
 * movem o processo do Gabinete para o Cartório, por consulta nova ao DataJud ou por modelo; o caminho inverso é manual.
 */
export type SectorMoveOrigin = 'manual' | 'model' | 'datajud';
export interface UnitScope { organizationId: string; unitId: string }
export interface ProcessSectorState { id: string; name: string; since: string | null; origin: SectorMoveOrigin | null; act: string | null }

export class MoveSectorNotFoundError extends Error {}
export class MoveActsInvalidError extends Error {}

/** Compara sem acento, caixa nem espaços repetidos. */
export const plain = (value: string): string => value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

/** Título do andamento que cita um ato habilitado: "Expedição de despacho" e "Despacho" valem o mesmo. */
export function matchingAct(titles: readonly string[], acts: readonly string[]): string | null {
  const wanted = acts.map((act) => [act, plain(act)] as const);
  for (const title of titles) {
    const normalized = plain(title);
    const hit = wanted.find(([, key]) => key.length > 0 && normalized.includes(key));
    if (hit) return hit[0];
  }
  return null;
}

const iso = (value: Date | string): string => (value instanceof Date ? value : new Date(value)).toISOString();

export class SectorMoveService {
  constructor(private readonly pool: Pool) {}

  /** Unidade criada depois da migração começa com os atos padrão; só semeia quando não há nenhum (a lista nunca fica vazia). */
  private async seedActs(scope: UnitScope): Promise<void> {
    await this.pool.execute(`INSERT IGNORE INTO law_sector_move_acts (organization_id, unit_id, act, position)
      SELECT ?, ?, d.act, d.position FROM (SELECT 'Despacho' AS act, 1 AS position UNION ALL SELECT 'Sentença', 2 UNION ALL SELECT 'Decisão interlocutória', 3
        UNION ALL SELECT 'Termo de audiência', 4) AS d WHERE NOT EXISTS (SELECT 1 FROM law_sector_move_acts WHERE organization_id = ? AND unit_id = ?)`,
    [scope.organizationId, scope.unitId, scope.organizationId, scope.unitId]);
  }

  async listActs(scope: UnitScope): Promise<LawSectorMoveAct[]> {
    await this.seedActs(scope);
    const [rows] = await this.pool.execute<Array<RowDataPacket & { act: string; enabled: number }>>(`SELECT act, enabled FROM law_sector_move_acts
      WHERE organization_id = ? AND unit_id = ? ORDER BY position`, [scope.organizationId, scope.unitId]);
    return rows.map((row) => ({ act: row.act, enabled: Boolean(row.enabled) }));
  }

  async saveActs(session: LawSession, acts: readonly LawSectorMoveAct[]): Promise<LawSectorMoveAct[]> {
    const names = acts.map((item) => plain(item.act));
    if (acts.length < 1 || acts.length > 30 || acts.some((item) => typeof item.act !== 'string' || item.act.trim() !== item.act || !item.act || item.act.length > 80)
      || new Set(names).size !== names.length) throw new MoveActsInvalidError();
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const scope = [session.tenant.organizationId, session.tenant.unitId];
      await connection.execute('DELETE FROM law_sector_move_acts WHERE organization_id = ? AND unit_id = ?', scope);
      for (const [index, item] of acts.entries()) {
        await connection.execute('INSERT INTO law_sector_move_acts (organization_id, unit_id, act, position, enabled) VALUES (?, ?, ?, ?, ?)',
          [...scope, item.act, index + 1, item.enabled ? 1 : 0]);
      }
      await this.audit(connection, session, 'work.sector_move_acts.updated', 'acts', { total: acts.length, enabled: acts.filter((item) => item.enabled).length });
      await connection.commit();
    } catch (error) { await connection.rollback(); throw error; } finally { connection.release(); }
    return this.listActs(session.tenant);
  }

  /** Cartório e Gabinete ativos do mesmo espaço da unidade. Sem eles, a movimentação não existe. */
  async resolve(scope: UnitScope): Promise<{ spaceId: string; cartorio: { id: string; name: string }; gabinete: { id: string; name: string } } | null> {
    const [rows] = await this.pool.execute<Array<RowDataPacket & { spaceId: string; id: string; name: string }>>(`SELECT s.space_id AS spaceId, s.sector_id AS id, s.name
      FROM law_sectors AS s JOIN law_work_spaces AS w ON w.organization_id = s.organization_id AND w.unit_id = s.unit_id AND w.space_id = s.space_id AND w.status = 'active'
      WHERE s.organization_id = ? AND s.unit_id = ? AND s.status = 'active' ORDER BY s.space_id, s.name`, [scope.organizationId, scope.unitId]);
    for (const spaceId of new Set(rows.map((row) => row.spaceId))) {
      const own = rows.filter((row) => row.spaceId === spaceId);
      const cartorio = own.find((row) => plain(row.name) === 'cartorio');
      const gabinete = own.find((row) => plain(row.name) === 'gabinete');
      if (cartorio && gabinete) return { spaceId, cartorio: { id: cartorio.id, name: cartorio.name }, gabinete: { id: gabinete.id, name: gabinete.name } };
    }
    return null;
  }

  async current(scope: UnitScope, processId: string): Promise<ProcessSectorState | null> {
    const resolved = await this.resolve(scope);
    if (!resolved) return null;
    const [rows] = await this.pool.execute<Array<RowDataPacket & { id: string; name: string; since: Date; origin: SectorMoveOrigin; act: string | null }>>(`SELECT p.sector_id AS id, s.name,
      p.moved_at AS since, p.origin, p.act FROM law_process_sectors AS p JOIN law_sectors AS s ON s.organization_id = p.organization_id AND s.unit_id = p.unit_id
      AND s.space_id = p.space_id AND s.sector_id = p.sector_id WHERE p.organization_id = ? AND p.unit_id = ? AND p.process_id = ? LIMIT 1`,
    [scope.organizationId, scope.unitId, processId]);
    const row = rows[0];
    if (!row) return { id: resolved.cartorio.id, name: resolved.cartorio.name, since: null, origin: null, act: null };
    return { id: row.id, name: row.name, since: iso(row.since), origin: row.origin, act: row.act };
  }

  /** Setor atual de vários processos de uma vez, para a lista. */
  async currentFor(scope: UnitScope, processIds: readonly string[]): Promise<Map<string, ProcessSectorState>> {
    const result = new Map<string, ProcessSectorState>();
    const resolved = await this.resolve(scope);
    if (!resolved || processIds.length === 0) return result;
    const [rows] = await this.pool.execute<Array<RowDataPacket & { processId: string; id: string; name: string; since: Date; origin: SectorMoveOrigin; act: string | null }>>(`SELECT p.process_id AS processId,
      p.sector_id AS id, s.name, p.moved_at AS since, p.origin, p.act FROM law_process_sectors AS p JOIN law_sectors AS s ON s.organization_id = p.organization_id
      AND s.unit_id = p.unit_id AND s.space_id = p.space_id AND s.sector_id = p.sector_id WHERE p.organization_id = ? AND p.unit_id = ?
      AND p.process_id IN (${processIds.map(() => '?').join(', ')})`, [scope.organizationId, scope.unitId, ...processIds]);
    const known = new Map(rows.map((row) => [row.processId, row]));
    for (const processId of processIds) {
      const row = known.get(processId);
      result.set(processId, row
        ? { id: row.id, name: row.name, since: iso(row.since), origin: row.origin, act: row.act }
        : { id: resolved.cartorio.id, name: resolved.cartorio.name, since: null, origin: null, act: null });
    }
    return result;
  }

  /** Quantos processos estão no setor; quem nunca foi movido conta no Cartório. */
  async countIn(scope: UnitScope, sectorId: string): Promise<number> {
    const [own] = await this.pool.execute<Array<RowDataPacket & { total: number | string }>>(`SELECT COUNT(*) AS total FROM law_process_sectors
      WHERE organization_id = ? AND unit_id = ? AND sector_id = ?`, [scope.organizationId, scope.unitId, sectorId]);
    let total = Number(own[0]?.total ?? 0);
    const resolved = await this.resolve(scope);
    if (resolved?.cartorio.id === sectorId) {
      const [free] = await this.pool.execute<Array<RowDataPacket & { total: number | string }>>(`SELECT COUNT(*) AS total FROM law_processes AS p
        WHERE p.organization_id = ? AND p.unit_id = ? AND NOT EXISTS (SELECT 1 FROM law_process_sectors AS ps WHERE ps.organization_id = p.organization_id
          AND ps.unit_id = p.unit_id AND ps.process_id = p.process_id)`, [scope.organizationId, scope.unitId]);
      total += Number(free[0]?.total ?? 0);
    }
    return total;
  }

  async history(scope: UnitScope, processId: string): Promise<LawProcessSectorMove[]> {
    const [rows] = await this.pool.execute<Array<RowDataPacket & { id: string; fromName: string | null; toName: string; origin: SectorMoveOrigin; act: string | null; by: string | null; at: Date }>>(`SELECT m.event_id AS id,
      f.name AS fromName, t.name AS toName, m.origin, m.act, a.display_name AS \`by\`, m.moved_at AS at FROM law_process_sector_moves AS m
      JOIN law_sectors AS t ON t.organization_id = m.organization_id AND t.unit_id = m.unit_id AND t.space_id = m.space_id AND t.sector_id = m.to_sector_id
      LEFT JOIN law_sectors AS f ON f.organization_id = m.organization_id AND f.unit_id = m.unit_id AND f.space_id = m.space_id AND f.sector_id = m.from_sector_id
      LEFT JOIN law_user_unit_assignments AS a ON a.organization_id = m.organization_id AND a.unit_id = m.unit_id AND a.issuer = m.moved_by_issuer AND a.subject = m.moved_by_subject
      WHERE m.organization_id = ? AND m.unit_id = ? AND m.process_id = ? ORDER BY m.moved_at DESC, m.event_id LIMIT 50`,
    [scope.organizationId, scope.unitId, processId]);
    return rows.map((row) => ({ id: row.id, fromSector: row.fromName, toSector: row.toName, origin: row.origin, act: row.act, movedBy: row.by, movedAt: iso(row.at) }));
  }

  /** Movimentação manual para qualquer setor ativo. Mesmo setor não faz nada. */
  async move(session: LawSession, processId: string, sectorId: string): Promise<ProcessSectorState> {
    const scope = session.tenant;
    const resolved = await this.resolve(scope);
    if (!resolved) throw new MoveSectorNotFoundError();
    const [targets] = await this.pool.execute<RowDataPacket[]>(`SELECT 1 FROM law_sectors WHERE organization_id = ? AND unit_id = ? AND space_id = ?
      AND sector_id = ? AND status = 'active' LIMIT 1`, [scope.organizationId, scope.unitId, resolved.spaceId, sectorId]);
    if (!targets.length) throw new MoveSectorNotFoundError();
    await this.record(scope, resolved.spaceId, processId, sectorId, 'manual', null, { issuer: session.issuer, subject: session.subject });
    return (await this.current(scope, processId))!;
  }

  /**
   * Andamentos novos de uma consulta ao DataJud, ou a origem/ato de uma expedição criada por modelo: se citam um ato habilitado
   * e o processo está no Gabinete, ele vai para o Cartório. Quem já está no Cartório fica onde está.
   */
  async applyActs(scope: UnitScope, processId: string, titles: readonly string[], origin: 'datajud' | 'model',
    idempotencyKey: string | null = null): Promise<boolean> {
    if (titles.length === 0) return false;
    // Uma nova tentativa da mesma movimentação (REI-829) reconhece a que já foi gravada e não move de novo.
    if (idempotencyKey && await this.movedWith(scope, idempotencyKey)) return true;
    const acts = (await this.listActs(scope)).filter((item) => item.enabled).map((item) => item.act);
    const act = matchingAct(titles, acts);
    if (!act) return false;
    const resolved = await this.resolve(scope);
    if (!resolved) return false;
    const current = await this.current(scope, processId);
    if (!current || current.id !== resolved.gabinete.id) return false;
    await this.record(scope, resolved.spaceId, processId, resolved.cartorio.id, origin, act, null, idempotencyKey);
    return true;
  }

  private async movedWith(scope: UnitScope, idempotencyKey: string): Promise<boolean> {
    const [rows] = await this.pool.execute<RowDataPacket[]>(`SELECT 1 FROM law_process_sector_moves
      WHERE organization_id = ? AND unit_id = ? AND idempotency_key = ? LIMIT 1`, [scope.organizationId, scope.unitId, idempotencyKey]);
    return rows.length > 0;
  }

  private async record(scope: UnitScope, spaceId: string, processId: string, toSectorId: string, origin: SectorMoveOrigin, act: string | null,
    actor: { issuer: string; subject: string } | null, idempotencyKey: string | null = null): Promise<void> {
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const [rows] = await connection.execute<Array<RowDataPacket & { sectorId: string }>>(`SELECT sector_id AS sectorId FROM law_process_sectors
        WHERE organization_id = ? AND unit_id = ? AND process_id = ? FOR UPDATE`, [scope.organizationId, scope.unitId, processId]);
      let fromId: string | null = rows[0]?.sectorId ?? null;
      if (!fromId) {
        const resolved = await this.resolve(scope);
        fromId = resolved?.cartorio.id ?? null;
      }
      if (fromId === toSectorId) { await connection.rollback(); return; }
      await connection.execute(`INSERT INTO law_process_sectors (organization_id, unit_id, process_id, space_id, sector_id, moved_at, origin, act)
        VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP(3), ?, ?) ON DUPLICATE KEY UPDATE space_id = VALUES(space_id), sector_id = VALUES(sector_id),
        moved_at = VALUES(moved_at), origin = VALUES(origin), act = VALUES(act)`, [scope.organizationId, scope.unitId, processId, spaceId, toSectorId, origin, act]);
      await connection.execute(`INSERT INTO law_process_sector_moves (event_id, organization_id, unit_id, process_id, space_id, from_sector_id, to_sector_id,
        origin, act, idempotency_key, moved_by_issuer, moved_by_subject) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [randomUUID(), scope.organizationId,
        scope.unitId, processId, spaceId, fromId, toSectorId, origin, act, idempotencyKey, actor?.issuer ?? null, actor?.subject ?? null]);
      // Movimentação automática não tem usuário: o histórico do processo já a registra. A manual também vai à auditoria.
      if (actor) await connection.execute(`INSERT INTO law_audit_events (event_id, organization_id, unit_id, actor_issuer, actor_subject, action_code, resource_type, resource_id, event_data)
        VALUES (?, ?, ?, ?, ?, 'process.sector.moved', 'process', ?, ?)`, [randomUUID(), scope.organizationId, scope.unitId, actor.issuer,
        actor.subject, processId, JSON.stringify({ to: toSectorId, origin, act })]);
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      // Outra execução gravou a mesma movimentação ao mesmo tempo: ela já está feita.
      if (idempotencyKey && (error as { code?: string }).code === 'ER_DUP_ENTRY') return;
      throw error;
    } finally { connection.release(); }
  }

  private async audit(connection: { execute: Pool['execute'] }, session: LawSession, action: string, resourceId: string, eventData: Record<string, unknown>): Promise<void> {
    await connection.execute(`INSERT INTO law_audit_events (event_id, organization_id, unit_id, actor_issuer, actor_subject, action_code, resource_type, resource_id, event_data)
      VALUES (?, ?, ?, ?, ?, ?, 'sector_move_acts', ?, ?)`, [randomUUID(), session.tenant.organizationId, session.tenant.unitId, session.issuer, session.subject,
      action, resourceId, JSON.stringify(eventData)]);
  }
}

const cnjParams = {
  type: 'object', additionalProperties: false, required: ['cnj'], properties: { cnj: { type: 'string', minLength: 1, maxLength: 25 } },
} as const;

/** Erros do serviço de movimentação; o módulo os declara uma vez e o handler central responde. */
export const sectorMoveErrors: readonly DomainErrorMapping[] = [
  [MoveActsInvalidError, 422, 'invalid_acts'],
  [MoveSectorNotFoundError, 404, 'sector_not_found'],
];

/** Rotas dos atos (configuração) e da movimentação do processo. `findProcess` aplica a visibilidade do processo ao papel. */
export function registerSectorMoveRoutes(app: FastifyInstance, pool: Pool,
  findProcess: (session: LawSession, role: Parameters<typeof hasLawPermission>[0]['role'], cnj: string) => Promise<{ id: string } | null>,
  isValidCnj: (value: string) => boolean, service = new SectorMoveService(pool)): void {
  registerDomainErrors(app, sectorMoveErrors);

  app.get('/process-sectors', { config: { permission: 'process.read' } }, async (request) => {
    const resolved = await service.resolve(lawContext(request).session.tenant);
    return { sectors: resolved ? [resolved.gabinete, resolved.cartorio] : [] };
  });
  // Quem lê processos ou trabalho vê os atos: uma permissão ou a outra, decidida aqui.
  app.get('/sector-move-acts', { config: { permission: 'authorized' } }, async (request, reply) => {
    const { session, authorization } = lawContext(request);
    if (!(hasLawPermission(authorization, 'process.read') || hasLawPermission(authorization, 'work.read'))) return reply.code(403).send({ error: 'permission_denied' });
    return { acts: await service.listActs(session.tenant) };
  });
  app.put<{ Body: { acts: LawSectorMoveAct[] } }>('/sector-move-acts', {
    schema: { body: { type: 'object', additionalProperties: false, required: ['acts'], properties: { acts: { type: 'array', minItems: 1, maxItems: 30, items: {
      type: 'object', additionalProperties: false, required: ['act', 'enabled'], properties: { act: { type: 'string', minLength: 1, maxLength: 80 }, enabled: { type: 'boolean' } },
    } } } } },
    config: { permission: 'process.catalog.manage' },
  }, async (request) => ({ acts: await service.saveActs(lawContext(request).session, request.body.acts) }));
  app.get<{ Params: { cnj: string } }>('/processes/:cnj/sector-moves', { schema: { params: cnjParams }, config: { permission: 'process.read' } }, async (request, reply) => {
    const { session, authorization } = lawContext(request);
    if (!isValidCnj(request.params.cnj)) return reply.code(422).send({ error: 'invalid_cnj' });
    const process = await findProcess(session, authorization.role, request.params.cnj);
    if (!process) return reply.code(404).send({ error: 'process_not_found' });
    return { moves: await service.history(session.tenant, process.id) };
  });
  app.post<{ Params: { cnj: string }; Body: { sectorId: string } }>('/processes/:cnj/sector', {
    schema: { params: cnjParams, body: { type: 'object', additionalProperties: false, required: ['sectorId'], properties: { sectorId: { type: 'string', minLength: 1, maxLength: 64 } } } },
    config: { permission: 'process.create' },
  }, async (request, reply) => {
    const { session, authorization } = lawContext(request);
    if (!isValidCnj(request.params.cnj)) return reply.code(422).send({ error: 'invalid_cnj' });
    const process = await findProcess(session, authorization.role, request.params.cnj);
    if (!process) return reply.code(404).send({ error: 'process_not_found' });
    return service.move(session, process.id, request.body.sectorId);
  });
}
