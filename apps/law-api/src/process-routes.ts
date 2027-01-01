/** Rotas HTTP de processos, pessoas-réu e consultas (REI-777: separadas do serviço). */
import type { Pool } from 'mysql2/promise';
import type { FastifyInstance } from 'fastify';
import { registerControlEntryRoutes } from './control-entries.js';
import { registerJudicialActRoute } from './idle-processes.js';
import { registerCustodySignalRoute } from './custody-signals.js';
import { registerIdleReportRoute } from './idle-report.js';
import { registerSectorMoveRoutes } from './sector-moves.js';
import { ModuleAccessService } from './module-access.js';
import { registerProcessLinkRoutes } from './process-links.js';
import { defendantsAddon, registerProcessPeopleRoutes } from './process-people.js';
import { isValidCnjNumber, isLawProcessRegistration, isLawProcessUpdate, LAW_CUSTODY_SIGNALS, LAW_IDLE_LIST_FILTERS, LAW_PRESCRIPTION_FILTERS, LAW_LEGAL_PRIORITY_CODES, lawConsultationHealthSchema, lawProcessDailySeriesSchema, lawProcessDefendantRegistrationSchema, lawProcessDefendantSchema, lawProcessHistorySchema, lawProcessListSchema, lawProcessSummarySchema, LAW_PROCESS_UNIT_SITUATIONS, lawProcessSituationInputSchema, lawProcessRegistrationSchema, lawProcessUpdateSchema, lawProcessSchema, type LawCustodySignalKind, type LawIdleListFilter, type LawPrescriptionFilter, type LawLegalPriorityCode, type LawProcessDefendantRegistration, type LawProcessRegistration, type LawProcessUpdate } from '@fokus/contracts';
import type { CnjTableService } from './cnj-tables.js';
import type { CourtConsultationService, CourtQueueStatus } from './court-consultations.js';
import { registerDomainErrors, type DomainErrorMapping } from './http-errors.js';
import { lawContext } from './permission-gate.js';
import { hasLawPermission } from './authorization.js';
import { DAILY_SERIES_MAX_DAYS, InvalidDailySeriesError, ProcessDailySeriesService } from './process-daily-series.js';
import { ProcessHistoryService } from './process-history.js';
import { ProcessCompetenceError, ProcessPriorityCompetenceError } from './process-competence.js';
import { InvalidCnjError, ProcessNotFoundError, ProcessPriorityAutomaticError, ProcessPriorityLockedError, ProcessService, ProcessSummaryFilter, InvalidCpfError, InvalidDefendantIdentityError, DuplicateDefendantError, ProcessListService, DefendantService, readCustodySignals } from './processes.js';

type CodeResolvers = {
  tables: Pick<CnjTableService, 'resolve'>;
  court: Pick<CourtConsultationService, 'describe' | 'queueStatus'>;
};

/** Soma por status da fila DataJud/DJEN para o card do painel (REI-853). */
export function consultationHealthFromQueue(status: CourtQueueStatus) {
  const of = (state: CourtQueueStatus['counts'][number]['status']) =>
    status.counts.filter((count) => count.status === state).reduce((sum, count) => sum + count.total, 0);
  return {
    available: status.available,
    pending: of('pending'),
    running: of('running'),
    failed: of('failed'),
    oldestPendingAt: status.oldestPendingAt,
  };
}

/** Nomes de classe e assuntos a partir dos números da tabela do CNJ: cópia local, depois a fonte externa, e por fim "Código N". */
export async function namesFromCodes(resolvers: CodeResolvers, cnj: string, classCode: number | null | undefined,
  subjectCodes: readonly number[] | undefined): Promise<{ className?: string; classCode?: number; subjects?: string[]; subjectCodes?: number[] }> {
  const result: { className?: string; classCode?: number; subjects?: string[]; subjectCodes?: number[] } = {};
  let described: Awaited<ReturnType<CodeResolvers['court']['describe']>> | undefined;
  const nameOf = async (kind: 'class' | 'subject', code: number): Promise<string> => {
    const local = await resolvers.tables.resolve(kind, code);
    if (local) return local.name;
    described ??= await resolvers.court.describe(cnj.replace(/\D/g, ''));
    const remote = kind === 'class'
      ? described?.description.class
      : described?.description.subjects.find((item) => item.code === code);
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

/** Erros do domínio de processos e réus; `TypeError` (corpo que o serviço recusa) só nas rotas de escrita, como `invalid_process`. */
export const processErrors: readonly DomainErrorMapping[] = [
  [InvalidCnjError, 422, 'invalid_cnj'],
  [ProcessNotFoundError, 404, 'process_not_found'],
  [ProcessPriorityLockedError, 422, 'priority_locked'],
  [ProcessPriorityAutomaticError, 422, 'priority_automatic'],
  [ProcessCompetenceError, 409, 'competence_not_active'],
  [ProcessPriorityCompetenceError, 422, 'priority_not_offered'],
  [InvalidCpfError, 422, 'invalid_cpf'],
  [InvalidDefendantIdentityError, 422, 'invalid_defendant_identity'],
  [DuplicateDefendantError, 409, 'defendant_already_registered'],
  [InvalidDailySeriesError, 400, 'invalid_days'],
];
const invalidProcess: readonly DomainErrorMapping[] = [[TypeError, 422, 'invalid_process']];
const cnjParams = { type: 'object', additionalProperties: false, required: ['cnj'], properties: { cnj: { type: 'string', minLength: 1, maxLength: 25 } } } as const;

export function registerProcessRoutes(app: FastifyInstance, pool: Pool, cpfSecret: string, resolvers?: CodeResolvers,
  dailySeries: Pick<ProcessDailySeriesService, 'series'> = new ProcessDailySeriesService(pool)): void {
  const processes = new ProcessService(pool);
  const lists = new ProcessListService(pool);
  const defendants = new DefendantService(pool, cpfSecret);
  const history = new ProcessHistoryService(pool);
  registerDomainErrors(app, processErrors);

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
    config: { permission: 'process.create', errors: invalidProcess },
  }, async (request, reply) => {
    const { session, authorization } = lawContext(request);
    if (!isValidCnjNumber(request.body.cnj)) return reply.code(422).send({ error: 'invalid_cnj' });
    if (!isLawProcessRegistration(request.body)) return reply.code(422).send({ error: 'invalid_process' });
    const { classCode, subjectCodes, ...base } = request.body;
    const named = resolvers && (classCode != null || (subjectCodes?.length ?? 0) > 0)
      ? await namesFromCodes(resolvers, base.cnj, classCode, subjectCodes) : {};
    const result = await processes.createOrReuse(session, authorization.role, { ...base, ...named });
    return reply.code(result.reused ? 200 : 201).send(result);
  });

  registerSectorMoveRoutes(app, pool, (session, role, cnj) => processes.findByCnj(session, role, cnj), isValidCnjNumber);

  app.get<{ Querystring: {
    q?: string; limit?: number; page?: number; sector?: string; class?: string; priority?: LawLegalPriorityCode;
    hasNews?: boolean; restricted?: boolean; situation?: string;
    sectorOrigin?: 'manual' | 'model' | 'datajud' | 'none'; idle?: LawIdleListFilter; prescription?: LawPrescriptionFilter; custody?: LawCustodySignalKind;
  } }>('/processes', {
    schema: {
      querystring: { type: 'object', additionalProperties: false, properties: {
        // 100 caracteres: CNJ ou nome da parte (REI-856); era 30 quando a busca era só por dígitos.
        q: { type: 'string', maxLength: 100 }, sector: { type: 'string', maxLength: 64 },
        class: { type: 'string', minLength: 1, maxLength: 255 }, priority: { type: 'string', enum: [...LAW_LEGAL_PRIORITY_CODES] },
        // Drill-down dos KPIs (REI-849) e filtro do Acervo (REI-850): `none` ou rótulo da unidade.
        hasNews: { type: 'boolean' }, restricted: { type: 'boolean' },
        situation: { type: 'string', enum: ['none', ...LAW_PROCESS_UNIT_SITUATIONS] },
        // Origem da movimentação de setor atual (REI-860).
        sectorOrigin: { type: 'string', enum: ['manual', 'model', 'datajud', 'none'] },
        // Processos parados (28/12/2026): faixa do alerta, pausados ou sem informação.
        idle: { type: 'string', enum: [...LAW_IDLE_LIST_FILTERS] },
        // Prescrição (28/12/2026): situação ou risco da imputação em pior situação.
        prescription: { type: 'string', enum: [...LAW_PRESCRIPTION_FILTERS] },
        // Prisão sem registro (01/01/2027): o que o andamento indica e a ficha não tem.
        custody: { type: 'string', enum: [...LAW_CUSTODY_SIGNALS] },
        limit: { type: 'integer', minimum: 1, maximum: 100, default: 50 },
        // Página numerada (REI-924): a resposta traz o total com os mesmos filtros e a página de fato devolvida.
        page: { type: 'integer', minimum: 1, maximum: 100_000, default: 1 },
      } },
      response: { 200: lawProcessListSchema },
    },
    config: { permission: 'process.read' },
  }, async (request) => {
    const { session, authorization } = lawContext(request);
    return lists.list(session, authorization.role, {
      readsExpeditions: hasLawPermission(authorization, 'work.read'),
      query: request.query.q, limit: request.query.limit ?? 50, page: request.query.page ?? 1, sector: request.query.sector,
      className: request.query.class, priority: request.query.priority,
      ...(request.query.hasNews === true ? { hasNews: true } : {}),
      ...(request.query.restricted === true ? { restricted: true } : {}),
      ...(request.query.situation !== undefined ? { situation: request.query.situation } : {}),
      ...(request.query.sectorOrigin !== undefined ? { sectorOrigin: request.query.sectorOrigin } : {}),
      ...(request.query.idle !== undefined ? { idle: request.query.idle } : {}),
      ...(request.query.prescription !== undefined ? { prescription: request.query.prescription } : {}),
      ...(request.query.custody !== undefined ? { custody: request.query.custody } : {}),
    });
  });

  app.get<{ Querystring: ProcessSummaryFilter }>('/processes/summary', {
    schema: {
      querystring: { type: 'object', additionalProperties: false, properties: { situation: { type: 'string', minLength: 1, maxLength: 120 }, class: { type: 'string', minLength: 1, maxLength: 255 } } },
      response: { 200: lawProcessSummarySchema, 403: { type: 'object', additionalProperties: false, required: ['error'], properties: { error: { type: 'string' } } } },
    },
    config: { permission: 'process.read' },
  }, async (request) => {
    const { session, authorization } = lawContext(request);
    const { situation, class: className } = request.query;
    return lists.summary(session, authorization.role, new Date(), {
      ...(situation !== undefined && { situation }), ...(className !== undefined && { class: className }),
    }, hasLawPermission(authorization, 'work.read'));
  });

  // Série por dia do painel do Início (REI-895): processos ativos, prazos em 5 dias e andamentos do DataJud.
  app.get<{ Querystring: { days?: string } }>('/processes/daily-series', {
    schema: {
      querystring: { type: 'object', additionalProperties: false, properties: { days: { type: 'string', pattern: '^[0-9]{1,3}$' } } },
      response: { 200: lawProcessDailySeriesSchema },
    },
    config: { permission: 'process.read' },
  }, async (request) => {
    const { session, authorization } = lawContext(request);
    const days = request.query.days === undefined ? DAILY_SERIES_MAX_DAYS : Number(request.query.days);
    return dailySeries.series(session, authorization.role, days, hasLawPermission(authorization, 'work.read'));
  });

  // Saúde da fila no módulo Processos (REI-853): quem lê processos vê pendentes/esgotadas sem ir a Sistema › Integrações.
  app.get('/processes/consultation-health', {
    schema: { response: { 200: lawConsultationHealthSchema } },
    config: { permission: 'process.read' },
  }, async (request) => {
    const { session } = lawContext(request);
    if (!resolvers) {
      return { available: false, pending: 0, running: 0, failed: 0, oldestPendingAt: null };
    }
    return consultationHealthFromQueue(await resolvers.court.queueStatus(session));
  });

  app.patch<{ Params: { cnj: string }; Body: LawProcessUpdate }>('/processes/:cnj', {
    schema: { params: cnjParams, body: lawProcessUpdateSchema, response: { 200: lawProcessSchema } },
    config: { permission: 'process.create', errors: invalidProcess },
  }, async (request, reply) => {
    const { session, authorization } = lawContext(request);
    if (!isValidCnjNumber(request.params.cnj)) return reply.code(422).send({ error: 'invalid_cnj' });
    if (!isLawProcessUpdate(request.body)) return reply.code(422).send({ error: 'invalid_process' });
    const { classCode, subjectCodes, ...base } = request.body;
    const named = resolvers && (classCode != null || (subjectCodes?.length ?? 0) > 0)
      ? await namesFromCodes(resolvers, request.params.cnj, classCode, subjectCodes) : {};
    const cleared: LawProcessUpdate = {
      ...(classCode === null ? { className: null } : {}),
      ...(subjectCodes && subjectCodes.length === 0 ? { subjects: [] } : {}),
    };
    return processes.update(session, authorization.role, request.params.cnj, { ...base, ...named, ...cleared });
  });

  app.put<{ Params: { cnj: string }; Body: { text: string; origin?: 'datajud' | 'manual' } }>('/processes/:cnj/situation', {
    schema: { params: cnjParams, body: lawProcessSituationInputSchema },
    config: { permission: 'process.create' },
  }, async (request, reply) => {
    const { session, authorization } = lawContext(request);
    if (!isValidCnjNumber(request.params.cnj)) return reply.code(422).send({ error: 'invalid_cnj' });
    const text = request.body.text.trim();
    if (text !== '' && !(LAW_PROCESS_UNIT_SITUATIONS as readonly string[]).includes(text)) {
      return reply.code(422).send({ error: 'invalid_situation' });
    }
    const process = await processes.findByCnj(session, authorization.role, request.params.cnj);
    if (!process) return reply.code(404).send({ error: 'process_not_found' });
    const origin = request.body.origin === 'datajud' ? 'datajud' : 'manual';
    const outcome = await lists.setManualSituation(session, process.id, text, origin);
    if (outcome === 'not_found') return reply.code(404).send({ error: 'process_not_found' });
    return reply.code(204).send();
  });

  app.get<{ Params: { cnj: string } }>('/processes/:cnj/defendants', {
    schema: {
      params: cnjParams,
      response: { 200: { type: 'object', additionalProperties: false, required: ['defendants'],
        properties: { defendants: { type: 'array', items: lawProcessDefendantSchema } } } },
    },
    config: { permission: 'process.read' },
  }, async (request, reply) => {
    const { session, authorization } = lawContext(request);
    if (!isValidCnjNumber(request.params.cnj)) return reply.code(422).send({ error: 'invalid_cnj' });
    const process = await processes.findByCnj(session, authorization.role, request.params.cnj);
    if (!process) return reply.code(404).send({ error: 'process_not_found' });
    return { defendants: await defendants.list(session, process.id) };
  });

  // Histórico de sigilo, situação e classe (REI-858). Inclusões só para quem já pode ver a lista viva.
  app.get<{ Params: { cnj: string } }>('/processes/:cnj/history', {
    schema: { params: cnjParams, response: { 200: lawProcessHistorySchema } },
    config: { permission: 'process.read' },
  }, async (request, reply) => {
    const { session, authorization } = lawContext(request);
    if (!isValidCnjNumber(request.params.cnj)) return reply.code(422).send({ error: 'invalid_cnj' });
    const process = await processes.findByCnj(session, authorization.role, request.params.cnj);
    if (!process) return reply.code(404).send({ error: 'process_not_found' });
    const includeInclusions = hasLawPermission(authorization, 'process.inclusions.manage')
      && authorization.roles.some((role) => role === 'judge' || role === 'lead');
    return history.list(session, process.id, { includeInclusions });
  });

  app.post<{ Params: { cnj: string }; Body: LawProcessDefendantRegistration }>('/processes/:cnj/defendants', {
    schema: { params: cnjParams, body: lawProcessDefendantRegistrationSchema, response: { 201: lawProcessDefendantSchema } },
    config: { permission: 'process.create' },
  }, async (request, reply) => {
    const { session, authorization } = lawContext(request);
    if (!isValidCnjNumber(request.params.cnj)) return reply.code(422).send({ error: 'invalid_cnj' });
    const process = await processes.findByCnj(session, authorization.role, request.params.cnj);
    if (!process) return reply.code(404).send({ error: 'process_not_found' });
    return reply.code(201).send(await defendants.add(session, process.id, request.body));
  });

  registerJudicialActRoute(app, pool, (session, role, cnj) => processes.findByCnj(session, role, cnj), isValidCnjNumber);
  registerCustodySignalRoute(app, pool, { find: (session, role, cnj) => processes.findByCnj(session, role, cnj), isValidCnj: isValidCnjNumber,
    signal: async (session, processId) => (await readCustodySignals(pool, session.tenant, processId)).get(processId) ?? null });
  registerIdleReportRoute(app, pool, lists);
  registerControlEntryRoutes(app, pool, (session, role, cnj) => processes.findByCnj(session, role, cnj), isValidCnjNumber);
  registerProcessPeopleRoutes(app, pool, (session, role, cnj) => processes.findByCnj(session, role, cnj), isValidCnjNumber);
  registerProcessLinkRoutes(app, pool, processes, isValidCnjNumber, defendantsAddon(new ModuleAccessService(pool)));

  app.get<{ Params: { cnj: string } }>('/processes/:cnj', {
    schema: { params: cnjParams, response: { 200: lawProcessSchema } },
    config: { permission: 'process.read' },
  }, async (request, reply) => {
    const { session, authorization } = lawContext(request);
    if (!isValidCnjNumber(request.params.cnj)) return reply.code(422).send({ error: 'invalid_cnj' });
    const process = await processes.findByCnj(session, authorization.role, request.params.cnj);
    if (!process) return reply.code(404).send({ error: 'process_not_found' });
    return process;
  });
}
