/** Rotas HTTP de processos, pessoas-réu e consultas (REI-777: separadas do serviço). */
import type { Pool } from 'mysql2/promise';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { registerSectorMoveRoutes } from './sector-moves.js';
import { registerProcessPeopleRoutes } from './process-people.js';
import { isValidCnjNumber, isLawProcessRegistration, isLawProcessUpdate, LAW_LEGAL_PRIORITY_CODES, lawProcessDefendantRegistrationSchema, lawProcessDefendantSchema, lawProcessListSchema, lawProcessSummarySchema, LAW_PROCESS_UNIT_SITUATIONS, lawProcessSituationInputSchema, lawProcessRegistrationSchema, lawProcessUpdateSchema, lawProcessSchema, type LawLegalPriorityCode, type LawProcessDefendantRegistration, type LawProcessRegistration, type LawProcessUpdate } from '@fokus/contracts';
import { type LawSession } from '@fokus/auth';
import type { CnjTableService } from './cnj-tables.js';
import type { CourtConsultationService } from './court-consultations.js';
import { hasLawPermission } from './authorization.js';
import { InvalidCnjError, ProcessNotFoundError, ProcessPriorityLockedError, ProcessService, ProcessSummaryFilter, InvalidCpfError, InvalidDefendantIdentityError, DuplicateDefendantError, ProcessListService, DefendantService } from './processes.js';

type CodeResolvers = { tables: Pick<CnjTableService, 'resolve'>; court: Pick<CourtConsultationService, 'describe'> };

/** Nomes de classe e assuntos a partir dos números da tabela do CNJ: cópia local, depois a fonte externa, e por fim "Código N". */
export async function namesFromCodes(resolvers: CodeResolvers, cnj: string, classCode: number | null | undefined,
  subjectCodes: readonly number[] | undefined): Promise<{ className?: string; classCode?: number; subjects?: string[]; subjectCodes?: number[] }> {
  const result: { className?: string; classCode?: number; subjects?: string[]; subjectCodes?: number[] } = {};
  let described: Awaited<ReturnType<CodeResolvers['court']['describe']>> | undefined;
  const nameOf = async (kind: 'class' | 'subject', code: number): Promise<string> => {
    const local = await resolvers.tables.resolve(kind, code);
    if (local) return local.name;
    described ??= await resolvers.court.describe(cnj.replace(/\D/g, ''));
    const remote = kind === 'class' ? described?.class : described?.subjects.find((item) => item.code === code);
    return remote && remote.code === code && remote.name ? remote.name : `Código ${code}`;
  };
  if (classCode !== undefined && classCode !== null) {
    result.className = await nameOf('class', classCode);
    result.classCode = classCode;
  }
  if (subjectCodes && subjectCodes.length > 0) {
    const names = await Promise.all(subjectCodes.map((code) => nameOf('subject', code)));
    // Assuntos com o mesmo nome valem uma vez só; o código guardado é o do primeiro.
    const keep = names.map((name, index) => names.indexOf(name) === index);
    result.subjects = names.filter((_, index) => keep[index]);
    result.subjectCodes = subjectCodes.filter((_, index) => keep[index]);
  }
  return result;
}

export function registerProcessRoutes(app: FastifyInstance, pool: Pool, cpfSecret: string, resolvers?: CodeResolvers): void {
  const processes = new ProcessService(pool);
  const lists = new ProcessListService(pool);
  const defendants = new DefendantService(pool, cpfSecret);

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
      const { classCode, subjectCodes, ...base } = request.body;
      const named = resolvers && (classCode != null || (subjectCodes?.length ?? 0) > 0)
        ? await namesFromCodes(resolvers, base.cnj, classCode, subjectCodes) : {};
      const result = await processes.createOrReuse(session, authorization.role, { ...base, ...named });
      reply.header('Cache-Control', 'no-store');
      return reply.code(result.reused ? 200 : 201).send(result);
    } catch (error) {
      if (error instanceof InvalidCnjError) return reply.header('Cache-Control', 'no-store').code(422).send({ error: 'invalid_cnj' });
      if (error instanceof ProcessNotFoundError) return reply.header('Cache-Control', 'no-store').code(404).send({ error: 'process_not_found' });
      if (error instanceof TypeError) return reply.header('Cache-Control', 'no-store').code(422).send({ error: 'invalid_process' });
      throw error;
    }
  });

  registerSectorMoveRoutes(app, pool, (session, role, cnj) => processes.findByCnj(session, role, cnj), isValidCnjNumber);

  app.get<{ Querystring: { q?: string; limit?: number; sector?: string; class?: string; priority?: LawLegalPriorityCode } }>('/processes', {
    schema: {
      querystring: { type: 'object', additionalProperties: false, properties: {
        q: { type: 'string', maxLength: 30 }, sector: { type: 'string', maxLength: 64 },
        class: { type: 'string', minLength: 1, maxLength: 255 }, priority: { type: 'string', enum: [...LAW_LEGAL_PRIORITY_CODES] }, limit: { type: 'integer', minimum: 1, maximum: 100, default: 50 },
      } },
      response: { 200: lawProcessListSchema },
    },
  }, async (request, reply) => {
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    const authorization = await app.authorizationService.resolve(session);
    if (!authorization || !hasLawPermission(authorization, 'process.read')) {
      return reply.header('Cache-Control', 'no-store').code(403).send({ error: 'permission_denied' });
    }
    const processesList = await lists.list(session, authorization.role, { query: request.query.q, limit: request.query.limit ?? 50, sector: request.query.sector, className: request.query.class, priority: request.query.priority });
    return reply.header('Cache-Control', 'no-store').send({ processes: processesList });
  });

  app.get<{ Querystring: ProcessSummaryFilter }>('/processes/summary', {
    schema: {
      querystring: { type: 'object', additionalProperties: false, properties: { situation: { type: 'string', minLength: 1, maxLength: 120 }, class: { type: 'string', minLength: 1, maxLength: 255 } } },
      response: { 200: lawProcessSummarySchema, 403: { type: 'object', additionalProperties: false, required: ['error'], properties: { error: { type: 'string' } } } },
    },
  }, async (request, reply) => {
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    const authorization = await app.authorizationService.resolve(session);
    if (!authorization || !hasLawPermission(authorization, 'process.read')) {
      return reply.header('Cache-Control', 'no-store').code(403).send({ error: 'permission_denied' });
    }
    const { situation, class: className } = request.query;
    return reply.header('Cache-Control', 'no-store').send(await lists.summary(session, authorization.role, new Date(), {
      ...(situation !== undefined && { situation }), ...(className !== undefined && { class: className }),
    }));
  });

  app.patch<{ Params: { cnj: string }; Body: LawProcessUpdate }>('/processes/:cnj', {
    schema: {
      params: { type: 'object', additionalProperties: false, required: ['cnj'], properties: {
        cnj: { type: 'string', minLength: 1, maxLength: 25 },
      } },
      body: lawProcessUpdateSchema,
      response: { 200: lawProcessSchema },
    },
  }, async (request, reply) => {
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    const authorization = await app.authorizationService.resolve(session);
    reply.header('Cache-Control', 'no-store');
    if (!authorization || !hasLawPermission(authorization, 'process.create')) {
      return reply.code(403).send({ error: 'permission_denied' });
    }
    if (!isValidCnjNumber(request.params.cnj)) return reply.code(422).send({ error: 'invalid_cnj' });
    if (!isLawProcessUpdate(request.body)) return reply.code(422).send({ error: 'invalid_process' });
    try {
      const { classCode, subjectCodes, ...base } = request.body;
      const named = resolvers && (classCode != null || (subjectCodes?.length ?? 0) > 0)
        ? await namesFromCodes(resolvers, request.params.cnj, classCode, subjectCodes) : {};
      const cleared: LawProcessUpdate = {
        ...(classCode === null ? { className: null } : {}),
        ...(subjectCodes && subjectCodes.length === 0 ? { subjects: [] } : {}),
      };
      return await processes.update(session, authorization.role, request.params.cnj, { ...base, ...named, ...cleared });
    } catch (error) {
      if (error instanceof InvalidCnjError) return reply.code(422).send({ error: 'invalid_cnj' });
      if (error instanceof ProcessNotFoundError) return reply.code(404).send({ error: 'process_not_found' });
      if (error instanceof ProcessPriorityLockedError) return reply.code(422).send({ error: 'priority_locked' });
      if (error instanceof TypeError) return reply.code(422).send({ error: 'invalid_process' });
      throw error;
    }
  });

  app.put<{ Params: { cnj: string }; Body: { text: string } }>('/processes/:cnj/situation', {
    schema: {
      params: { type: 'object', additionalProperties: false, required: ['cnj'], properties: { cnj: { type: 'string', minLength: 1, maxLength: 25 } } },
      body: lawProcessSituationInputSchema,
    },
  }, async (request, reply) => {
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    const authorization = await app.authorizationService.resolve(session);
    reply.header('Cache-Control', 'no-store');
    if (!authorization || !hasLawPermission(authorization, 'process.create')) return reply.code(403).send({ error: 'permission_denied' });
    if (!isValidCnjNumber(request.params.cnj)) return reply.code(422).send({ error: 'invalid_cnj' });
    const text = request.body.text.trim();
    if (text !== '' && !(LAW_PROCESS_UNIT_SITUATIONS as readonly string[]).includes(text)) {
      return reply.code(422).send({ error: 'invalid_situation' });
    }
    const process = await processes.findByCnj(session, authorization.role, request.params.cnj);
    if (!process) return reply.code(404).send({ error: 'process_not_found' });
    const outcome = await lists.setManualSituation(session, process.id, text);
    if (outcome === 'not_found') return reply.code(404).send({ error: 'process_not_found' });
    return reply.code(204).send();
  });

  app.get<{ Params: { cnj: string } }>('/processes/:cnj/defendants', {
    schema: {
      params: { type: 'object', additionalProperties: false, required: ['cnj'], properties: { cnj: { type: 'string', minLength: 1, maxLength: 25 } } },
      response: { 200: { type: 'object', additionalProperties: false, required: ['defendants'],
        properties: { defendants: { type: 'array', items: lawProcessDefendantSchema } } } },
    },
  }, async (request, reply) => {
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    const authorization = await app.authorizationService.resolve(session);
    if (!authorization || !hasLawPermission(authorization, 'process.read')) {
      return reply.header('Cache-Control', 'no-store').code(403).send({ error: 'permission_denied' });
    }
    if (!isValidCnjNumber(request.params.cnj)) return reply.header('Cache-Control', 'no-store').code(422).send({ error: 'invalid_cnj' });
    const process = await processes.findByCnj(session, authorization.role, request.params.cnj);
    reply.header('Cache-Control', 'no-store');
    if (!process) return reply.code(404).send({ error: 'process_not_found' });
    return { defendants: await defendants.list(session, process.id) };
  });

  app.post<{ Params: { cnj: string }; Body: LawProcessDefendantRegistration }>('/processes/:cnj/defendants', {
    schema: {
      params: { type: 'object', additionalProperties: false, required: ['cnj'], properties: { cnj: { type: 'string', minLength: 1, maxLength: 25 } } },
      body: lawProcessDefendantRegistrationSchema,
      response: { 201: lawProcessDefendantSchema },
    },
  }, async (request, reply) => {
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    const authorization = await app.authorizationService.resolve(session);
    if (!authorization || !hasLawPermission(authorization, 'process.create')) {
      return reply.header('Cache-Control', 'no-store').code(403).send({ error: 'permission_denied' });
    }
    if (!isValidCnjNumber(request.params.cnj)) return reply.header('Cache-Control', 'no-store').code(422).send({ error: 'invalid_cnj' });
    reply.header('Cache-Control', 'no-store');
    const process = await processes.findByCnj(session, authorization.role, request.params.cnj);
    if (!process) return reply.code(404).send({ error: 'process_not_found' });
    try {
      return reply.code(201).send(await defendants.add(session, process.id, request.body));
    } catch (error) {
      if (error instanceof InvalidCpfError) return reply.code(422).send({ error: 'invalid_cpf' });
      if (error instanceof InvalidDefendantIdentityError) return reply.code(422).send({ error: 'invalid_defendant_identity' });
      if (error instanceof DuplicateDefendantError) return reply.code(409).send({ error: 'defendant_already_registered' });
      throw error;
    }
  });

  registerProcessPeopleRoutes(app, pool, (session, role, cnj) => processes.findByCnj(session, role, cnj), isValidCnjNumber);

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
