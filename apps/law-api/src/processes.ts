import { randomUUID } from 'node:crypto';
import type { Pool, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import {
  isValidCnjNumber,
  isLawProcessRegistration,
  lawProcessRegistrationSchema,
  lawProcessSchema,
  type LawProcess,
  type LawProcessRegistration,
} from '@fokus/contracts';
import type { LawSession } from '@fokus/auth';
import { hasLawPermission, type LawRole } from './authorization.js';

type ProcessRow = RowDataPacket & {
  processId: string;
  cnjDigits: string;
  defendantName: string;
  confidentialityLevel: number;
  createdAt: Date | string;
  createdByIssuer: string;
  createdBySubject: string;
};

function canonicalCnjDigits(value: string): string {
  if (!isValidCnjNumber(value)) throw new InvalidCnjError();
  return value.replace(/\D/g, '');
}

export function formatCnjNumber(digits: string): string {
  if (!/^\d{20}$/.test(digits)) throw new Error('A canonical CNJ value must contain 20 digits.');
  return `${digits.slice(0, 7)}-${digits.slice(7, 9)}.${digits.slice(9, 13)}.${digits.slice(13, 14)}.${digits.slice(14, 16)}.${digits.slice(16, 20)}`;
}

function mapProcess(session: LawSession, row: ProcessRow): LawProcess {
  const createdAt = row.createdAt instanceof Date ? row.createdAt.toISOString() : new Date(row.createdAt).toISOString();
  return {
    organizationId: session.tenant.organizationId,
    unitId: session.tenant.unitId,
    id: row.processId,
    cnj: formatCnjNumber(row.cnjDigits),
    defendantName: row.defendantName,
    confidentialityLevel: row.confidentialityLevel as LawProcess['confidentialityLevel'],
    createdAt,
  };
}

export class InvalidCnjError extends Error {}
export class ProcessNotFoundError extends Error {}

function canReadProcess(row: ProcessRow, session: LawSession, role: LawRole): boolean {
  if (row.confidentialityLevel === 0) return true;
  if (row.confidentialityLevel === 1) return role === 'lead' || role === 'server';
  // Until per-process inclusion management is delivered, higher levels fail closed
  // and remain visible only to the identity that registered the record.
  return row.createdByIssuer === session.issuer && row.createdBySubject === session.subject;
}

export class ProcessService {
  constructor(private readonly pool: Pool) {}

  async createOrReuse(session: LawSession, role: LawRole, input: LawProcessRegistration): Promise<{ process: LawProcess; reused: boolean }> {
    const cnjDigits = canonicalCnjDigits(input.cnj);
    if (input.defendantName.trim() !== input.defendantName || input.defendantName.length < 1 || input.defendantName.length > 255
      || !Number.isInteger(input.confidentialityLevel) || input.confidentialityLevel < 0 || input.confidentialityLevel > 5) {
      throw new TypeError('Process registration is invalid.');
    }

    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const processId = randomUUID();
      const [insert] = await connection.execute<ResultSetHeader>(`
        INSERT INTO law_processes
          (organization_id, unit_id, process_id, cnj_digits, defendant_name, confidentiality_level,
           created_by_issuer, created_by_subject)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE process_id = law_processes.process_id
      `, [
        session.tenant.organizationId, session.tenant.unitId, processId, cnjDigits, input.defendantName,
        input.confidentialityLevel, session.issuer, session.subject,
      ]);
      const created = insert.affectedRows === 1;
      const [rows] = await connection.execute<ProcessRow[]>(`
        SELECT process_id AS processId, cnj_digits AS cnjDigits, defendant_name AS defendantName,
          confidentiality_level AS confidentialityLevel, created_at AS createdAt,
          created_by_issuer AS createdByIssuer, created_by_subject AS createdBySubject
        FROM law_processes
        WHERE organization_id = ? AND unit_id = ? AND cnj_digits = ?
        LIMIT 1
      `, [session.tenant.organizationId, session.tenant.unitId, cnjDigits]);
      const row = rows[0];
      if (!row) throw new Error('Process insert did not return a tenant-scoped record.');
      if (!canReadProcess(row, session, role)) throw new ProcessNotFoundError();

      const [audit] = await connection.execute<ResultSetHeader>(`
        INSERT INTO law_audit_events
          (event_id, organization_id, unit_id, actor_issuer, actor_subject, action_code, resource_type, resource_id, event_data)
        VALUES (?, ?, ?, ?, ?, ?, 'process', ?, ?)
      `, [
        randomUUID(), session.tenant.organizationId, session.tenant.unitId, session.issuer, session.subject,
        created ? 'process.created' : 'process.reused', row.processId,
        JSON.stringify({ confidentialityLevel: row.confidentialityLevel }),
      ]);
      if (audit.affectedRows !== 1) throw new Error('Process audit event was not recorded.');
      await connection.commit();
      return { process: mapProcess(session, row), reused: !created };
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  async findByCnj(session: LawSession, role: LawRole, value: string): Promise<LawProcess | null> {
    const cnjDigits = canonicalCnjDigits(value);
    const [rows] = await this.pool.execute<ProcessRow[]>(`
      SELECT process_id AS processId, cnj_digits AS cnjDigits, defendant_name AS defendantName,
        confidentiality_level AS confidentialityLevel, created_at AS createdAt,
        created_by_issuer AS createdByIssuer, created_by_subject AS createdBySubject
      FROM law_processes
      WHERE organization_id = ? AND unit_id = ? AND cnj_digits = ?
      LIMIT 1
    `, [session.tenant.organizationId, session.tenant.unitId, cnjDigits]);
    return rows[0] && canReadProcess(rows[0], session, role) ? mapProcess(session, rows[0]) : null;
  }
}

export function registerProcessRoutes(app: FastifyInstance, pool: Pool): void {
  const processes = new ProcessService(pool);

  app.post<{ Body: LawProcessRegistration }>('/processes', {
    schema: {
      body: lawProcessRegistrationSchema,
      response: {
        200: { type: 'object', additionalProperties: false, required: ['process', 'reused'], properties: {
          process: lawProcessSchema, reused: { type: 'boolean', const: true },
        } },
        201: { type: 'object', additionalProperties: false, required: ['process', 'reused'], properties: {
          process: lawProcessSchema, reused: { type: 'boolean', const: false },
        } },
      },
    },
  }, async (request, reply) => {
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    const authorization = await app.authorizationService.resolve(session);
    if (!authorization || !hasLawPermission(authorization, 'process.create')) {
      return reply.header('Cache-Control', 'no-store').code(403).send({ error: 'permission_denied' });
    }
    if (!isValidCnjNumber(request.body.cnj)) {
      return reply.header('Cache-Control', 'no-store').code(422).send({ error: 'invalid_cnj' });
    }
    if (!isLawProcessRegistration(request.body)) {
      return reply.header('Cache-Control', 'no-store').code(422).send({ error: 'invalid_process' });
    }
    try {
      const result = await processes.createOrReuse(session, authorization.role, request.body);
      reply.header('Cache-Control', 'no-store');
      return reply.code(result.reused ? 200 : 201).send(result);
    } catch (error) {
      if (error instanceof InvalidCnjError) return reply.header('Cache-Control', 'no-store').code(422).send({ error: 'invalid_cnj' });
      if (error instanceof ProcessNotFoundError) return reply.header('Cache-Control', 'no-store').code(404).send({ error: 'process_not_found' });
      if (error instanceof TypeError) return reply.header('Cache-Control', 'no-store').code(422).send({ error: 'invalid_process' });
      throw error;
    }
  });

  app.get<{ Params: { cnj: string } }>('/processes/:cnj', {
    schema: {
      params: { type: 'object', additionalProperties: false, required: ['cnj'], properties: {
        cnj: { type: 'string', minLength: 1, maxLength: 25 },
      } },
      response: { 200: lawProcessSchema },
    },
  }, async (request, reply) => {
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    const authorization = await app.authorizationService.resolve(session);
    if (!authorization || !hasLawPermission(authorization, 'process.read')) {
      return reply.header('Cache-Control', 'no-store').code(403).send({ error: 'permission_denied' });
    }
    if (!isValidCnjNumber(request.params.cnj)) {
      return reply.header('Cache-Control', 'no-store').code(422).send({ error: 'invalid_cnj' });
    }
    const process = await processes.findByCnj(session, authorization.role, request.params.cnj);
    reply.header('Cache-Control', 'no-store');
    if (!process) return reply.code(404).send({ error: 'process_not_found' });
    return process;
  });
}
