import { randomUUID } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { LawSession } from '@fokus/auth';
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { hasLawPermission } from './authorization.js';

/**
 * Setores da vara (REI-681): Cartório, Gabinete, Secretaria. Cada setor tem responsável, suplente e fila.
 * Setor nunca é excluído, só arquivado. Um setor usado em expedição não muda de nome, para o histórico seguir legível.
 */
export type SectorStatus = 'complete' | 'no_deputy' | 'no_responsible';

export interface SectorInput {
  name: string;
  /** Cargo do chefe do setor (o responsável), como Magistrado ou Diretor de Secretaria. */
  headTitle: string | null;
  responsibleSubject: string | null;
  deputySubject: string | null;
  /** Ordem em que as tarefas do setor são distribuídas. */
  queue: readonly string[];
}

export interface Sector {
  id: string;
  name: string;
  headTitle: string | null;
  status: 'active' | 'archived';
  responsible: SectorPerson | null;
  deputy: SectorPerson | null;
  queue: readonly SectorPerson[];
  /** Expedições que citam o setor como origem ou cumprimento. */
  inUse: number;
  /** Situação para a chefia: sem responsável ativo nem suplente fica em destaque. */
  health: SectorStatus;
}
/** `alsoIn` lista os outros setores ativos da pessoa quando ela não é chefia nem magistrado: dados antigos que ferem a regra de um setor por servidor. */
export interface SectorPerson { subject: string; displayName: string | null; active: boolean; alsoIn?: readonly string[] }

export class SectorNotFoundError extends Error {}
export class SectorInvalidError extends Error {}
export class SectorPersonNotFoundError extends Error {}
export class SectorNameTakenError extends Error {}
export class SectorInUseError extends Error {}
/** Um servidor só pode estar em um setor, exceto chefia e magistrado. `sector` é o setor onde ele já está. */
export class SectorPersonInAnotherSectorError extends Error {
  constructor(readonly subject: string, readonly sector: string) { super('person_in_another_sector'); }
}

const text = (value: unknown, limit: number): value is string =>
  typeof value === 'string' && value.length >= 1 && value.length <= limit && value.trim() === value;

export function validateSector(input: SectorInput): void {
  if (!text(input.name, 80)) throw new SectorInvalidError('name');
  if (input.headTitle !== null && !text(input.headTitle, 80)) throw new SectorInvalidError('headTitle');
  for (const person of [input.responsibleSubject, input.deputySubject]) if (person !== null && !text(person, 255)) throw new SectorInvalidError('person');
  if (input.responsibleSubject && input.responsibleSubject === input.deputySubject) throw new SectorInvalidError('same_person');
  if (!Array.isArray(input.queue) || input.queue.length > 50 || input.queue.some((subject) => !text(subject, 255))
    || new Set(input.queue).size !== input.queue.length) throw new SectorInvalidError('queue');
}

/** Sem responsável ativo nem suplente ativo: nada atende o setor. Só o suplente faltando é um aviso menor. */
export function sectorHealth(responsible: SectorPerson | null, deputy: SectorPerson | null): SectorStatus {
  if (!responsible?.active && !deputy?.active) return 'no_responsible';
  return responsible?.active && deputy?.active ? 'complete' : 'no_deputy';
}

type SectorRow = RowDataPacket & { id: string; name: string; headTitle: string | null; status: 'active' | 'archived'; responsible: string | null; deputy: string | null };

export class SectorService {
  constructor(private readonly pool: Pool) {}

  /** Todo espaço começa com Cartório e Gabinete. Só semeia o espaço que nunca teve setor: quem arquivou ou renomeou não os vê voltar. */
  private async seedDefaults(session: LawSession, spaceId: string): Promise<void> {
    const scope = [session.tenant.organizationId, session.tenant.unitId, spaceId];
    await this.pool.execute(`INSERT IGNORE INTO law_sectors (organization_id, unit_id, space_id, sector_id, name, head_title)
      SELECT s.organization_id, s.unit_id, s.space_id, UUID(), d.name, d.head_title FROM law_work_spaces AS s
      JOIN (SELECT 'Cartório' AS name, 'Diretor de Secretaria' AS head_title UNION ALL SELECT 'Gabinete', 'Magistrado') AS d
      WHERE s.organization_id = ? AND s.unit_id = ? AND s.space_id = ? AND s.status = 'active'
        AND NOT EXISTS (SELECT 1 FROM law_sectors AS own WHERE own.organization_id = s.organization_id AND own.unit_id = s.unit_id AND own.space_id = s.space_id)`,
    scope);
  }

  async list(session: LawSession, spaceId: string): Promise<Sector[]> {
    await this.seedDefaults(session, spaceId);
    const scope = [session.tenant.organizationId, session.tenant.unitId, spaceId];
    const [sectors] = await this.pool.execute<SectorRow[]>(`SELECT sector_id AS id, name, head_title AS headTitle, status, responsible_subject AS responsible,
      deputy_subject AS deputy FROM law_sectors WHERE organization_id = ? AND unit_id = ? AND space_id = ? ORDER BY status, name`, scope);
    const [queue] = await this.pool.execute<Array<RowDataPacket & { id: string; subject: string }>>(`SELECT sector_id AS id, subject
      FROM law_sector_queue WHERE organization_id = ? AND unit_id = ? AND space_id = ? ORDER BY sector_id, position`, scope);
    const [people] = await this.pool.execute<Array<RowDataPacket & { subject: string; name: string | null; active: number }>>(`SELECT a.subject,
      a.display_name AS name, (a.status = 'active' AND EXISTS (SELECT 1 FROM law_user_unit_roles AS r WHERE r.issuer = a.issuer
        AND r.subject = a.subject AND r.organization_id = a.organization_id AND r.unit_id = a.unit_id AND r.status = 'active')) AS active
      FROM law_user_unit_assignments AS a WHERE a.organization_id = ? AND a.unit_id = ? AND a.issuer = ?`,
    [session.tenant.organizationId, session.tenant.unitId, session.issuer]);
    const [usage] = await this.pool.execute<Array<RowDataPacket & { name: string; total: number | string }>>(`SELECT sector AS name, COUNT(*) AS total FROM (
        SELECT origin_sector AS sector FROM law_expedition_documents WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND origin_sector IS NOT NULL
        UNION ALL SELECT fulfillment_sector FROM law_expedition_documents WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND fulfillment_sector IS NOT NULL
      ) AS used GROUP BY sector`, [...scope, ...scope]);
    const byPerson = new Map(people.map((person) => [person.subject, person]));
    const placements = await this.placements(this.pool, session);
    const exempt = await this.exemptSubjects(this.pool, session, [...placements.keys()]);
    const person = (subject: string | null, sectorId: string): SectorPerson | null => {
      if (!subject) return null;
      const found = byPerson.get(subject);
      const others = exempt.has(subject) ? [] : (placements.get(subject) ?? []).filter((place) => place.sectorId !== sectorId).map((place) => place.name);
      return { subject, displayName: found?.name ?? null, active: Boolean(found?.active), ...(others.length ? { alsoIn: others } : {}) };
    };
    const used = new Map(usage.map((row) => [row.name, Number(row.total)]));
    return sectors.map((sector) => {
      const responsible = person(sector.responsible, sector.id);
      const deputy = person(sector.deputy, sector.id);
      return {
        id: sector.id, name: sector.name, headTitle: sector.headTitle, status: sector.status, responsible, deputy,
        queue: queue.filter((row) => row.id === sector.id).map((row) => person(row.subject, sector.id)!),
        inUse: used.get(sector.name) ?? 0,
        health: sectorHealth(responsible, deputy),
      };
    });
  }

  async create(session: LawSession, spaceId: string, input: SectorInput): Promise<Sector> {
    validateSector(input);
    await this.seedDefaults(session, spaceId);
    const sectorId = randomUUID();
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      await this.requireActiveSpace(connection, session, spaceId);
      await this.requirePeople(connection, session, [input.responsibleSubject, input.deputySubject, ...input.queue]);
      await this.requireOneSectorEach(connection, session, sectorId, [input.responsibleSubject, input.deputySubject, ...input.queue]);
      try {
        await connection.execute(`INSERT INTO law_sectors (organization_id, unit_id, space_id, sector_id, name, head_title, responsible_subject, deputy_subject)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, [session.tenant.organizationId, session.tenant.unitId, spaceId, sectorId, input.name,
          input.headTitle, input.responsibleSubject, input.deputySubject]);
      } catch (error) {
        if ((error as { code?: string }).code === 'ER_DUP_ENTRY') throw new SectorNameTakenError();
        throw error;
      }
      await this.writeQueue(connection, session, spaceId, sectorId, input.queue);
      await this.audit(connection, session, 'work.sector.created', sectorId, { name: input.name, queue: input.queue.length });
      await connection.commit();
    } catch (error) { await connection.rollback(); throw error; } finally { connection.release(); }
    return this.get(session, spaceId, sectorId);
  }

  async update(session: LawSession, spaceId: string, sectorId: string, input: SectorInput): Promise<Sector> {
    validateSector(input);
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const [rows] = await connection.execute<SectorRow[]>(`SELECT sector_id AS id, name, head_title AS headTitle, status, responsible_subject AS responsible,
        deputy_subject AS deputy FROM law_sectors WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND sector_id = ? LIMIT 1 FOR UPDATE`,
      [session.tenant.organizationId, session.tenant.unitId, spaceId, sectorId]);
      const current = rows[0];
      if (!current || current.status === 'archived') throw new SectorNotFoundError();
      if (current.name !== input.name && await this.usageOf(connection, session, spaceId, current.name) > 0) throw new SectorInUseError();
      await this.requirePeople(connection, session, [input.responsibleSubject, input.deputySubject, ...input.queue]);
      await this.requireOneSectorEach(connection, session, sectorId, [input.responsibleSubject, input.deputySubject, ...input.queue]);
      try {
        await connection.execute(`UPDATE law_sectors SET name = ?, head_title = ?, responsible_subject = ?, deputy_subject = ?
          WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND sector_id = ?`, [input.name, input.headTitle, input.responsibleSubject,
          input.deputySubject, session.tenant.organizationId, session.tenant.unitId, spaceId, sectorId]);
      } catch (error) {
        if ((error as { code?: string }).code === 'ER_DUP_ENTRY') throw new SectorNameTakenError();
        throw error;
      }
      await this.writeQueue(connection, session, spaceId, sectorId, input.queue);
      await this.audit(connection, session, 'work.sector.updated', sectorId, {
        name: input.name, previousName: current.name, responsibleChanged: current.responsible !== input.responsibleSubject,
        deputyChanged: current.deputy !== input.deputySubject, queue: input.queue.length,
      });
      await connection.commit();
    } catch (error) { await connection.rollback(); throw error; } finally { connection.release(); }
    return this.get(session, spaceId, sectorId);
  }

  /** Setor nunca é excluído: arquivar o tira da lista de uso e preserva o que já o cita. */
  async archive(session: LawSession, spaceId: string, sectorId: string): Promise<void> {
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const [result] = await connection.execute<RowDataPacket[] & { affectedRows: number }>(`UPDATE law_sectors SET status = 'archived'
        WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND sector_id = ? AND status = 'active'`,
      [session.tenant.organizationId, session.tenant.unitId, spaceId, sectorId]);
      if (!(result as unknown as { affectedRows: number }).affectedRows) throw new SectorNotFoundError();
      await this.audit(connection, session, 'work.sector.archived', sectorId, {});
      await connection.commit();
    } catch (error) { await connection.rollback(); throw error; } finally { connection.release(); }
  }

  private async get(session: LawSession, spaceId: string, sectorId: string): Promise<Sector> {
    const found = (await this.list(session, spaceId)).find((sector) => sector.id === sectorId);
    if (!found) throw new SectorNotFoundError();
    return found;
  }

  private async usageOf(connection: PoolConnection, session: LawSession, spaceId: string, name: string): Promise<number> {
    const [rows] = await connection.execute<Array<RowDataPacket & { total: number | string }>>(`SELECT COUNT(*) AS total FROM law_expedition_documents
      WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND (origin_sector = ? OR fulfillment_sector = ?)`,
    [session.tenant.organizationId, session.tenant.unitId, spaceId, name, name]);
    return Number(rows[0]?.total ?? 0);
  }

  private async writeQueue(connection: PoolConnection, session: LawSession, spaceId: string, sectorId: string, queue: readonly string[]): Promise<void> {
    const scope = [session.tenant.organizationId, session.tenant.unitId, spaceId, sectorId];
    await connection.execute(`DELETE FROM law_sector_queue WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND sector_id = ?`, scope);
    for (const [index, subject] of queue.entries()) {
      await connection.execute(`INSERT INTO law_sector_queue (organization_id, unit_id, space_id, sector_id, position, subject) VALUES (?, ?, ?, ?, ?, ?)`,
        [...scope, index + 1, subject]);
    }
  }

  private async requirePeople(connection: PoolConnection, session: LawSession, subjects: readonly (string | null)[]): Promise<void> {
    for (const subject of new Set(subjects.filter((item): item is string => Boolean(item)))) {
      const [people] = await connection.execute<RowDataPacket[]>(`SELECT 1 FROM law_user_unit_assignments
        WHERE issuer = ? AND subject = ? AND organization_id = ? AND unit_id = ? AND status = 'active' LIMIT 1`,
      [session.issuer, subject, session.tenant.organizationId, session.tenant.unitId]);
      if (!people.length) throw new SectorPersonNotFoundError();
    }
  }

  /** Onde cada pessoa está hoje: responsável, suplente ou fila de qualquer setor ativo da unidade, de todos os espaços. */
  private async placements(database: Pool | PoolConnection, session: LawSession): Promise<Map<string, Array<{ sectorId: string; name: string }>>> {
    const scope = [session.tenant.organizationId, session.tenant.unitId];
    const [rows] = await database.execute<Array<RowDataPacket & { subject: string; sectorId: string; name: string }>>(`
      SELECT responsible_subject AS subject, sector_id AS sectorId, name FROM law_sectors
        WHERE organization_id = ? AND unit_id = ? AND status = 'active' AND responsible_subject IS NOT NULL
      UNION SELECT deputy_subject, sector_id, name FROM law_sectors
        WHERE organization_id = ? AND unit_id = ? AND status = 'active' AND deputy_subject IS NOT NULL
      UNION SELECT q.subject, s.sector_id, s.name FROM law_sector_queue AS q
        JOIN law_sectors AS s ON s.organization_id = q.organization_id AND s.unit_id = q.unit_id AND s.space_id = q.space_id AND s.sector_id = q.sector_id
        WHERE s.organization_id = ? AND s.unit_id = ? AND s.status = 'active'`, [...scope, ...scope, ...scope]);
    const map = new Map<string, Array<{ sectorId: string; name: string }>>();
    for (const row of rows) map.set(row.subject, [...(map.get(row.subject) ?? []), { sectorId: row.sectorId, name: row.name }]);
    return map;
  }

  /** Chefia e magistrado respondem por mais de um setor. Vale qualquer perfil ativo da pessoa com esse papel. */
  private async exemptSubjects(database: Pool | PoolConnection, session: LawSession, subjects: readonly string[]): Promise<Set<string>> {
    if (!subjects.length) return new Set();
    const marks = subjects.map(() => '?').join(', ');
    const [rows] = await database.execute<Array<RowDataPacket & { subject: string }>>(`SELECT DISTINCT p.subject AS subject FROM law_user_unit_role_profiles AS p
      JOIN law_user_unit_roles AS r ON r.issuer = p.issuer AND r.subject = p.subject AND r.organization_id = p.organization_id AND r.unit_id = p.unit_id AND r.status = 'active'
      WHERE p.issuer = ? AND p.organization_id = ? AND p.unit_id = ? AND p.role_code IN ('judge', 'lead') AND p.subject IN (${marks})`,
    [session.issuer, session.tenant.organizationId, session.tenant.unitId, ...subjects]);
    return new Set(rows.map((row) => row.subject));
  }

  private async requireOneSectorEach(connection: PoolConnection, session: LawSession, sectorId: string, subjects: readonly (string | null)[]): Promise<void> {
    const wanted = [...new Set(subjects.filter((item): item is string => Boolean(item)))];
    if (!wanted.length) return;
    const placements = await this.placements(connection, session);
    const exempt = await this.exemptSubjects(connection, session, wanted);
    for (const subject of wanted) {
      if (exempt.has(subject)) continue;
      const elsewhere = (placements.get(subject) ?? []).find((place) => place.sectorId !== sectorId);
      if (elsewhere) throw new SectorPersonInAnotherSectorError(subject, elsewhere.name);
    }
  }

  private async requireActiveSpace(connection: PoolConnection, session: LawSession, spaceId: string): Promise<void> {
    const [spaces] = await connection.execute<Array<RowDataPacket & { status: string }>>(`SELECT status FROM law_work_spaces
      WHERE organization_id = ? AND unit_id = ? AND space_id = ? LIMIT 1`, [session.tenant.organizationId, session.tenant.unitId, spaceId]);
    if (!spaces.length || spaces[0]!.status !== 'active') throw new SectorNotFoundError();
  }

  private async audit(connection: PoolConnection, session: LawSession, action: string, resourceId: string, eventData: Record<string, unknown>): Promise<void> {
    await connection.execute(`INSERT INTO law_audit_events
      (event_id, organization_id, unit_id, actor_issuer, actor_subject, action_code, resource_type, resource_id, event_data)
      VALUES (?, ?, ?, ?, ?, ?, 'sector', ?, ?)`, [randomUUID(), session.tenant.organizationId, session.tenant.unitId,
      session.issuer, session.subject, action, resourceId, JSON.stringify(eventData)]);
  }
}

const spaceParams = {
  type: 'object', additionalProperties: false, required: ['spaceId'],
  properties: { spaceId: { type: 'string', minLength: 1, maxLength: 64 } },
} as const;
const sectorParams = {
  type: 'object', additionalProperties: false, required: ['spaceId', 'sectorId'],
  properties: { spaceId: { type: 'string', minLength: 1, maxLength: 64 }, sectorId: { type: 'string', minLength: 1, maxLength: 64 } },
} as const;
const person = { anyOf: [{ type: 'string', minLength: 1, maxLength: 255 }, { type: 'null' }] } as const;
const bodySchema = {
  type: 'object', additionalProperties: false, required: ['name', 'headTitle', 'responsibleSubject', 'deputySubject', 'queue'], properties: {
    name: { type: 'string', minLength: 1, maxLength: 80 },
    headTitle: { anyOf: [{ type: 'string', minLength: 1, maxLength: 80 }, { type: 'null' }] },
    responsibleSubject: person,
    deputySubject: person,
    queue: { type: 'array', maxItems: 50, items: { type: 'string', minLength: 1, maxLength: 255 } },
  },
} as const;

export function registerSectorRoutes(app: FastifyInstance, pool: Pool): void {
  const service = new SectorService(pool);
  const session = (request: FastifyRequest) => (request as FastifyRequest & { lawSession: LawSession }).lawSession;
  const authorize = async (request: FastifyRequest, permission: 'read' | 'process.catalog.manage') => {
    const authorization = await app.authorizationService.resolve(session(request));
    if (!authorization) return false;
    // Setores são do módulo Processos (REI-702): quem consulta processos ou tarefas lê, só process.catalog.manage grava.
    if (permission === 'read') return hasLawPermission(authorization, 'process.read') || hasLawPermission(authorization, 'work.read');
    return hasLawPermission(authorization, permission);
  };
  const failure = (error: unknown, reply: { code(status: number): { send(body: unknown): unknown } }) => {
    if (error instanceof SectorNotFoundError) return reply.code(404).send({ error: 'sector_not_found' });
    if (error instanceof SectorInvalidError) return reply.code(422).send({ error: 'invalid_sector' });
    if (error instanceof SectorPersonNotFoundError) return reply.code(422).send({ error: 'invalid_person' });
    if (error instanceof SectorNameTakenError) return reply.code(409).send({ error: 'sector_name_taken' });
    if (error instanceof SectorInUseError) return reply.code(409).send({ error: 'sector_in_use' });
    if (error instanceof SectorPersonInAnotherSectorError) return reply.code(409).send({ error: 'person_in_another_sector', reason: error.sector });
    throw error;
  };

  app.get<{ Params: { spaceId: string } }>('/workspaces/:spaceId/sectors', { schema: { params: spaceParams } }, async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    if (!await authorize(request, 'read')) return reply.code(403).send({ error: 'permission_denied' });
    return service.list(session(request), request.params.spaceId);
  });
  app.post<{ Params: { spaceId: string }; Body: SectorInput }>('/workspaces/:spaceId/sectors', {
    schema: { params: spaceParams, body: bodySchema },
  }, async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    if (!await authorize(request, 'process.catalog.manage')) return reply.code(403).send({ error: 'permission_denied' });
    try { return reply.code(201).send(await service.create(session(request), request.params.spaceId, request.body)); } catch (error) { return failure(error, reply); }
  });
  app.put<{ Params: { spaceId: string; sectorId: string }; Body: SectorInput }>('/workspaces/:spaceId/sectors/:sectorId', {
    schema: { params: sectorParams, body: bodySchema },
  }, async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    if (!await authorize(request, 'process.catalog.manage')) return reply.code(403).send({ error: 'permission_denied' });
    try { return await service.update(session(request), request.params.spaceId, request.params.sectorId, request.body); } catch (error) { return failure(error, reply); }
  });
  app.delete<{ Params: { spaceId: string; sectorId: string } }>('/workspaces/:spaceId/sectors/:sectorId', {
    schema: { params: sectorParams },
  }, async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    if (!await authorize(request, 'process.catalog.manage')) return reply.code(403).send({ error: 'permission_denied' });
    try { await service.archive(session(request), request.params.spaceId, request.params.sectorId); return reply.code(204).send(); } catch (error) { return failure(error, reply); }
  });
}
