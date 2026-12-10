import { randomUUID } from 'node:crypto';
import type { Pool, PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import {
  isLawPerson,
  isLawPersonRegistration,
  LAW_PERSON_KINDS,
  lawPeopleSummarySchema,
  lawPersonRegistrationSchema,
  lawPersonSchema,
  type LawPeopleSummary,
  type LawPerson,
  type LawPersonKind,
  type LawPersonRegistration,
} from '@fokus/contracts';
import type { LawSession } from '@fokus/auth';
import { hasLawPermission, type LawRole } from './authorization.js';

type PersonRow = RowDataPacket & {
  personId: string;
  fullName: string;
  personKind: LawPersonKind;
  createdAt: Date | string;
  updatedAt: Date | string;
};

export const LAW_PEOPLE_LIST_LIMIT = 200;

export class PersonNotFoundError extends Error {}

/** Filtros da lista (REI-701): busca por parte do nome e tipo. */
export type PeopleListFilter = { query?: string; kind?: LawPersonKind };

type SummaryRow = RowDataPacket & { personKind: LawPersonKind; total: number | string; recent: number | string | null };

const RECENT_DAYS = 30;

/** Escapa os curingas do LIKE para que `%` e `_` digitados sejam procurados como texto. */
export function likeContains(text: string): string {
  return `%${text.replace(/[\\%_]/g, (match) => `\\${match}`)}%`;
}

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function mapPerson(session: LawSession, row: PersonRow): LawPerson {
  return {
    organizationId: session.tenant.organizationId,
    unitId: session.tenant.unitId,
    id: row.personId,
    fullName: row.fullName,
    kind: row.personKind,
    createdAt: toIso(row.createdAt),
    updatedAt: toIso(row.updatedAt),
  };
}

const selectPerson = `
  SELECT person_id AS personId, full_name AS fullName, person_kind AS personKind,
    created_at AS createdAt, updated_at AS updatedAt
  FROM law_people
`;

/** Cadastro de pessoas da unidade. Nunca cruza organização ou unidade e não guarda CPF (REI-512). */
export class PeopleService {
  constructor(private readonly pool: Pool) {}

  async list(session: LawSession, filter: PeopleListFilter = {}): Promise<LawPerson[]> {
    const conditions = ['organization_id = ?', 'unit_id = ?'];
    const values: string[] = [session.tenant.organizationId, session.tenant.unitId];
    if (filter.kind) {
      conditions.push('person_kind = ?');
      values.push(filter.kind);
    }
    const query = filter.query?.trim();
    if (query) {
      conditions.push('full_name LIKE ?');
      values.push(likeContains(query));
    }
    const [rows] = await this.pool.execute<PersonRow[]>(`${selectPerson}
      WHERE ${conditions.join(' AND ')}
      ORDER BY full_name, person_id
      LIMIT ${LAW_PEOPLE_LIST_LIMIT}
    `, values);
    return rows.map((row) => mapPerson(session, row));
  }

  /** Contagens do painel sobre todo o cadastro da unidade, sem o limite da lista (REI-701). */
  async summary(session: LawSession, now: Date = new Date()): Promise<LawPeopleSummary> {
    const since = new Date(now.getTime() - RECENT_DAYS * 24 * 60 * 60 * 1000);
    const [rows] = await this.pool.execute<SummaryRow[]>(`
      SELECT person_kind AS personKind, COUNT(*) AS total, SUM(created_at >= ?) AS recent
      FROM law_people
      WHERE organization_id = ? AND unit_id = ?
      GROUP BY person_kind
    `, [since, session.tenant.organizationId, session.tenant.unitId]);
    return summarizePeople(rows, now);
  }

  async create(session: LawSession, input: LawPersonRegistration): Promise<LawPerson> {
    if (!isLawPersonRegistration(input)) throw new TypeError('Person registration is invalid.');
    return this.withAudit(session, 'person.created', async (connection, personId) => {
      await connection.execute(`
        INSERT INTO law_people
          (organization_id, unit_id, person_id, full_name, person_kind, created_by_issuer, created_by_subject)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `, [session.tenant.organizationId, session.tenant.unitId, personId, input.fullName, input.kind,
        session.issuer, session.subject]);
      return this.readOne(connection, session, personId);
    }, (person) => ({ kind: person.kind }));
  }

  async update(session: LawSession, personId: string, input: Partial<LawPersonRegistration>): Promise<LawPerson> {
    if (Object.keys(input).length === 0) throw new TypeError('Person update is empty.');
    if (input.fullName !== undefined && !isLawPersonRegistration({ fullName: input.fullName, kind: input.kind ?? 'other' })) {
      throw new TypeError('Person update is invalid.');
    }
    if (input.kind !== undefined && !LAW_PERSON_KINDS.includes(input.kind)) throw new TypeError('Person update is invalid.');
    return this.withAudit(session, 'person.updated', async (connection) => {
      const [existing] = await connection.execute<PersonRow[]>(`${selectPerson}
        WHERE organization_id = ? AND unit_id = ? AND person_id = ? FOR UPDATE
      `, [session.tenant.organizationId, session.tenant.unitId, personId]);
      if (!existing[0]) throw new PersonNotFoundError();
      await connection.execute(`
        UPDATE law_people SET full_name = ?, person_kind = ?
        WHERE organization_id = ? AND unit_id = ? AND person_id = ?
      `, [input.fullName ?? existing[0].fullName, input.kind ?? existing[0].personKind,
        session.tenant.organizationId, session.tenant.unitId, personId]);
      return this.readOne(connection, session, personId);
    }, (person) => ({ changed: Object.keys(input).sort(), kind: person.kind }), personId);
  }

  private async readOne(connection: Pool | PoolConnection, session: LawSession, personId: string): Promise<LawPerson> {
    const [rows] = await connection.execute<PersonRow[]>(`${selectPerson}
      WHERE organization_id = ? AND unit_id = ? AND person_id = ?
    `, [session.tenant.organizationId, session.tenant.unitId, personId]);
    if (!rows[0]) throw new Error('Person record was not found after write.');
    return mapPerson(session, rows[0]);
  }

  private async withAudit(
    session: LawSession,
    actionCode: 'person.created' | 'person.updated',
    operation: (connection: PoolConnection, personId: string) => Promise<LawPerson>,
    eventData: (person: LawPerson) => Record<string, unknown>,
    existingPersonId?: string,
  ): Promise<LawPerson> {
    const personId = existingPersonId ?? randomUUID();
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const person = await operation(connection, personId);
      const [audit] = await connection.execute<ResultSetHeader>(`
        INSERT INTO law_audit_events
          (event_id, organization_id, unit_id, actor_issuer, actor_subject, action_code, resource_type, resource_id, event_data)
        VALUES (?, ?, ?, ?, ?, ?, 'person', ?, ?)
      `, [randomUUID(), session.tenant.organizationId, session.tenant.unitId, session.issuer, session.subject,
        actionCode, personId, JSON.stringify(eventData(person))]);
      if (audit.affectedRows !== 1) throw new Error('Person audit event was not recorded.');
      await connection.commit();
      return person;
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }
}

export function summarizePeople(rows: ReadonlyArray<{ personKind: LawPersonKind; total: number | string; recent: number | string | null }>, now: Date): LawPeopleSummary {
  const byKind = Object.fromEntries(LAW_PERSON_KINDS.map((kind) => [kind, 0])) as Record<LawPersonKind, number>;
  let total = 0;
  let recent = 0;
  for (const row of rows) {
    if (!LAW_PERSON_KINDS.includes(row.personKind)) continue;
    const count = Number(row.total);
    byKind[row.personKind] += count;
    total += count;
    recent += Number(row.recent ?? 0);
  }
  return { total, recent, byKind, generatedAt: now.toISOString() };
}

const errorResponse = {
  type: 'object', additionalProperties: false, required: ['error'], properties: { error: { type: 'string' } },
} as const;

const personIdParams = {
  type: 'object', additionalProperties: false, required: ['id'],
  properties: { id: { type: 'string', minLength: 1, maxLength: 36 } },
} as const;

export function registerPeopleRoutes(app: FastifyInstance, pool: Pool): void {
  const people = new PeopleService(pool);

  const authorize = async (request: FastifyRequest, permission: 'person.read' | 'person.manage') => {
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    const authorization = await app.authorizationService.resolve(session);
    const role: LawRole | null = authorization?.role ?? null;
    const allowed = Boolean(authorization && hasLawPermission(authorization, permission));
    return { session, allowed, role };
  };

  app.get('/people/summary', {
    schema: {
      response: { 200: lawPeopleSummarySchema, 403: errorResponse },
    },
  }, async (request, reply) => {
    const { session, allowed } = await authorize(request, 'person.read');
    if (!allowed) return reply.header('Cache-Control', 'no-store').code(403).send({ error: 'permission_denied' });
    reply.header('Cache-Control', 'no-store');
    return people.summary(session);
  });

  app.get<{ Querystring: { q?: string; kind?: LawPersonKind } }>('/people', {
    schema: {
      querystring: {
        type: 'object', additionalProperties: false,
        properties: {
          q: { type: 'string', maxLength: 255 },
          kind: { type: 'string', enum: LAW_PERSON_KINDS },
        },
      },
      response: {
        200: { type: 'object', additionalProperties: false, required: ['people'], properties: {
          people: { type: 'array', maxItems: LAW_PEOPLE_LIST_LIMIT, items: lawPersonSchema },
        } },
        403: errorResponse,
      },
    },
  }, async (request, reply) => {
    const { session, allowed } = await authorize(request, 'person.read');
    if (!allowed) return reply.header('Cache-Control', 'no-store').code(403).send({ error: 'permission_denied' });
    reply.header('Cache-Control', 'no-store');
    return { people: await people.list(session, { query: request.query.q, kind: request.query.kind }) };
  });

  app.post<{ Body: LawPersonRegistration }>('/people', {
    schema: {
      body: lawPersonRegistrationSchema,
      response: {
        201: { type: 'object', additionalProperties: false, required: ['person'], properties: { person: lawPersonSchema } },
        403: errorResponse,
        422: errorResponse,
      },
    },
  }, async (request, reply) => {
    const { session, allowed } = await authorize(request, 'person.manage');
    if (!allowed) return reply.header('Cache-Control', 'no-store').code(403).send({ error: 'permission_denied' });
    if (!isLawPersonRegistration(request.body)) {
      return reply.header('Cache-Control', 'no-store').code(422).send({ error: 'invalid_person' });
    }
    const person = await people.create(session, request.body);
    return reply.header('Cache-Control', 'no-store').code(201).send({ person });
  });

  app.patch<{ Params: { id: string }; Body: Partial<LawPersonRegistration> }>('/people/:id', {
    schema: {
      params: personIdParams,
      body: {
        type: 'object', additionalProperties: false, minProperties: 1,
        properties: {
          fullName: lawPersonRegistrationSchema.properties.fullName,
          kind: lawPersonRegistrationSchema.properties.kind,
        },
      },
      response: {
        200: { type: 'object', additionalProperties: false, required: ['person'], properties: { person: lawPersonSchema } },
        403: errorResponse,
        404: errorResponse,
        422: errorResponse,
      },
    },
  }, async (request, reply) => {
    const { session, allowed } = await authorize(request, 'person.manage');
    if (!allowed) return reply.header('Cache-Control', 'no-store').code(403).send({ error: 'permission_denied' });
    try {
      const person = await people.update(session, request.params.id, request.body);
      if (!isLawPerson(person)) throw new Error('Person response is invalid.');
      return reply.header('Cache-Control', 'no-store').code(200).send({ person });
    } catch (error) {
      if (error instanceof PersonNotFoundError) return reply.header('Cache-Control', 'no-store').code(404).send({ error: 'person_not_found' });
      if (error instanceof TypeError) return reply.header('Cache-Control', 'no-store').code(422).send({ error: 'invalid_person' });
      throw error;
    }
  });
}
