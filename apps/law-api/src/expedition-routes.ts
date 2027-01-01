/** Rotas HTTP das expedições, separadas do serviço (REI-777). Permissão e erros declarados na rota (etapa 3 do plano de 12/12). */
import { mayDecideReview } from './control-reviews.js';
import { mayEnterControlList } from './control-entries.js';
import type { Pool } from 'mysql2/promise';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { lawControlEntrySchema, lawControlReviewDecisionSchema, type LawControlEntry, type LawControlReviewDecision, lawExpeditionRegistrationSchema, lawExpeditionTemplateRegistrationSchema, lawStandaloneTaskRegistrationSchema, lawExpeditionSchema, type LawExpeditionFromTemplate, type LawExpeditionRegistration, type LawExpeditionTemplateRegistration, type LawExpeditionTemplateVersionInput, type LawTaskDeadlineRule, LAW_TASK_DEADLINE_RULES, type LawStandaloneTaskRegistration, lawCancellationSchema, lawExpeditionUpdateSchema, lawExpeditionTaskAdditionSchema, type LawExpeditionTaskAddition, lawWorkTaskUpdateSchema, type LawCancellation, type LawExpeditionUpdate, type LawWorkTaskUpdate } from '@fokus/contracts';
import type { LawSession } from '@fokus/auth';
import { hasLawPermission, type AuthorizationSnapshot } from './authorization.js';
import { SignerNotFoundError, SignerNoLongerEligibleError } from './signatures.js';
import { ExpeditionWorkspaceNotFoundError, ExpeditionCatalogConflictError, ExpeditionAssigneeRequiredError, ExpeditionProcessNotFoundError, ExpeditionAssigneeNotFoundError, ExpeditionInvalidStateError, ExpeditionRuleLimitError, ExpeditionTemplateChangedError, ExpeditionItemNotFoundError, ExpeditionTemplateNotFoundError, ExpeditionTemplateInUseError, ExpeditionClosedError, ExpeditionAnswerLockedError, ExpeditionChangeNotAllowedError, SignatureRequiredError, SignatureNotFoundError, SignatureClosedError } from './expedition-errors.js';
import { ExpeditionService } from './expeditions.js';
import { OriginMovementInvalidError } from './expedition-movements.js';
import { registerDomainErrors, type DomainErrorMapping } from './http-errors.js';
import { lawContext } from './permission-gate.js';

/** Creating needs work.create; naming who will do a task is a manual allocation and also needs work.assign. */
export function mayCreate(authorization: AuthorizationSnapshot, assignees: readonly (string | null | undefined)[]): boolean {
  return hasLawPermission(authorization, 'work.create')
    && (assignees.every((assignee) => !assignee) || hasLawPermission(authorization, 'work.assign'));
}

/** Códigos padrão do módulo; a rota que precisa de outro código para a mesma classe declara em `config.errors`. */
export const expeditionErrors: readonly DomainErrorMapping[] = [
  [ExpeditionWorkspaceNotFoundError, 404, 'workspace_not_found'],
  [ExpeditionCatalogConflictError, 409, 'expedition_catalog_unavailable'],
  [ExpeditionRuleLimitError, 409, 'hierarchy_rule_limit'],
  [ExpeditionTemplateNotFoundError, 404, 'expedition_template_not_found'],
  [ExpeditionTemplateInUseError, 409, 'template_archived_in_use'],
  [ExpeditionTemplateChangedError, 409, 'template_changed'],
  [ExpeditionProcessNotFoundError, 404, 'process_not_found'],
  [OriginMovementInvalidError, 422, 'origin_movement_unavailable'],
  [ExpeditionAssigneeNotFoundError, 422, 'invalid_assignee'],
  [ExpeditionAssigneeRequiredError, 422, 'assignee_required'],
  [ExpeditionItemNotFoundError, 404, 'work_item_not_found'],
  [ExpeditionClosedError, 409, 'work_item_closed'],
  [ExpeditionInvalidStateError, 409, 'invalid_stage_transition'],
  [ExpeditionAnswerLockedError, 409, 'answer_locked'],
  [ExpeditionChangeNotAllowedError, 403, 'permission_denied'],
  [SignatureRequiredError, 409, 'signature_required'],
  [SignerNotFoundError, 409, 'invalid_signer'],
  [SignatureNotFoundError, 404, 'signature_not_found'],
  [SignatureClosedError, 409, 'signature_closed'],
  [SignerNoLongerEligibleError, 403, 'signer_not_eligible'],
];

/** `TypeError` só vale por rota: nunca no módulo, para um erro de programação não virar 422. */
const invalid = (code: string): readonly DomainErrorMapping[] => [[TypeError, 422, code]];

const params = { type: 'object', additionalProperties: false, required: ['spaceId'], properties: { spaceId: { type: 'string', minLength: 1, maxLength: 64 } } } as const;
const templateParams = { type: 'object', additionalProperties: false, required: ['spaceId', 'templateId'], properties: {
  spaceId: { type: 'string', minLength: 1, maxLength: 64 }, templateId: { type: 'string', format: 'uuid' },
} } as const;
const itemParams = { type: 'object', additionalProperties: false, required: ['spaceId', 'workItemId'], properties: {
  spaceId: { type: 'string', minLength: 1, maxLength: 64 }, workItemId: { type: 'string', minLength: 1, maxLength: 64 },
} } as const;
const expeditionParams = { type: 'object', additionalProperties: false, required: ['spaceId', 'expeditionId'], properties: {
  spaceId: { type: 'string', minLength: 1, maxLength: 64 }, expeditionId: { type: 'string', minLength: 1, maxLength: 64 },
} } as const;
type ItemParams = { spaceId: string; workItemId: string };
type TemplateParams = { spaceId: string; templateId: string };
type ExpeditionParams = { spaceId: string; expeditionId: string };

export function registerExpeditionRoutes(app: FastifyInstance, pool: Pool): void {
  const service = new ExpeditionService(pool);
  registerDomainErrors(app, expeditionErrors);

  app.post<{ Params: { spaceId: string } }>('/workspaces/:spaceId/expedition-catalog/initialize', {
    schema: { params },
    config: { permission: 'work.catalog.manage', errors: [[ExpeditionCatalogConflictError, 409, 'expedition_catalog_conflict'], [ExpeditionRuleLimitError, 409, 'expedition_catalog_conflict']] },
  }, async (request, reply) => {
    await service.initializeCatalog(lawContext(request).session, request.params.spaceId);
    return reply.code(204).send();
  });
  app.get<{ Params: { spaceId: string } }>('/workspaces/:spaceId/expedition-templates', { schema: { params }, config: { permission: 'work.read' } },
    async (request) => service.listTemplates(lawContext(request).session, request.params.spaceId));
  app.get<{ Params: TemplateParams }>('/workspaces/:spaceId/expedition-templates/:templateId/open-expeditions', {
    schema: { params: templateParams }, config: { permission: 'work.catalog.manage' },
  }, async (request, reply) => {
    const { session, authorization } = lawContext(request);
    const result = await service.openExpeditionsOnOlderVersion(session, authorization.role, request.params.spaceId, request.params.templateId);
    if (!result) return reply.code(404).send({ error: 'expedition_template_not_found' });
    return result;
  });
  app.post<{ Params: { spaceId: string }; Body: LawExpeditionTemplateRegistration }>('/workspaces/:spaceId/expedition-templates', {
    schema: { params, body: lawExpeditionTemplateRegistrationSchema },
    config: { permission: 'work.catalog.manage', errors: invalid('invalid_expedition_template') },
  }, async (request, reply) => reply.code(201).send(await service.createTemplate(lawContext(request).session, request.params.spaceId, request.body)));
  app.post<{ Params: TemplateParams; Body: LawExpeditionTemplateVersionInput }>('/workspaces/:spaceId/expedition-templates/:templateId/versions', {
    schema: { params: templateParams, body: { type: 'object', additionalProperties: false, required: ['tasks'], properties: {
      ...(lawExpeditionTemplateRegistrationSchema as { properties: Record<string, unknown> }).properties,
    } } },
    config: { permission: 'work.catalog.manage', errors: invalid('invalid_expedition_template') },
  }, async (request) => service.publishTemplateVersion(lawContext(request).session, request.params.spaceId, request.params.templateId, request.body.tasks, request.body.questions ?? [], request.body));
  app.post<{ Params: { spaceId: string }; Body: { start?: string; tasks: { dueInDays: number; deadlineRule?: LawTaskDeadlineRule; defenseTerm?: boolean; publicTerm?: boolean; startsWithPrevious?: boolean }[] } }>('/workspaces/:spaceId/expedition-templates/forecast', {
    schema: { params, body: { type: 'object', additionalProperties: false, required: ['tasks'], properties: {
      start: { type: 'string', format: 'date-time' },
      tasks: { type: 'array', maxItems: 100, items: { type: 'object', additionalProperties: false, required: ['dueInDays'], properties: {
        dueInDays: { type: 'integer', minimum: 1, maximum: 3650 }, deadlineRule: { type: 'string', enum: [...LAW_TASK_DEADLINE_RULES] }, defenseTerm: { type: 'boolean' }, publicTerm: { type: 'boolean' }, startsWithPrevious: { type: 'boolean' } } } },
    } } },
    config: { permission: 'work.catalog.manage' },
  }, async (request) => {
    const start = request.body.start ? new Date(request.body.start) : new Date();
    const { session, authorization } = lawContext(request);
    const { dues, rules } = await service.forecast(session, authorization.role, start, request.body.tasks);
    return { start: start.toISOString(), dues: dues.map((due) => due.toISOString()), rules };
  });
  // Previsão para quem cria: a mesma conta da criação, com a Agenda da unidade, sem gravar nada.
  app.get<{ Params: { spaceId: string }; Querystring: { days: number; rule?: LawTaskDeadlineRule; defense?: boolean; public?: boolean; cnj?: string } }>('/workspaces/:spaceId/deadline-forecast', {
    schema: { params, querystring: { type: 'object', additionalProperties: false, required: ['days'], properties: {
      days: { type: 'integer', minimum: 1, maximum: 3650 }, rule: { type: 'string', enum: [...LAW_TASK_DEADLINE_RULES] }, defense: { type: 'boolean' }, public: { type: 'boolean' },
      cnj: { type: 'string', minLength: 20, maxLength: 25 } } } },
    config: { permission: 'work.create' },
  }, async (request) => {
    const { session, authorization } = lawContext(request);
    const { dues, rules, doubled } = await service.forecast(session, authorization.role, new Date(),
      [{ dueInDays: request.query.days, deadlineRule: request.query.rule, defenseTerm: request.query.defense, publicTerm: request.query.public }], request.query.cnj);
    return { dueAt: dues[0]!.toISOString(), rule: rules[0]!, ...(doubled[0] ? { doubled: doubled[0] } : {}) };
  });
  app.delete<{ Params: TemplateParams; Body: { permanent: boolean } }>('/workspaces/:spaceId/expedition-templates/:templateId', {
    schema: { params: templateParams, body: { type: 'object', additionalProperties: false, required: ['permanent'], properties: { permanent: { type: 'boolean' } } } },
    config: { permission: 'work.catalog.manage' },
  }, async (request, reply) => {
    await service.archiveOrDeleteTemplate(lawContext(request).session, request.params.spaceId, request.params.templateId, request.body.permanent);
    return reply.code(204).send();
  });
  app.post<{ Params: { spaceId: string }; Body: LawExpeditionFromTemplate }>('/workspaces/:spaceId/expeditions/from-template', {
    schema: { params, body: { type: 'object', additionalProperties: false,
      required: ['processCnj', 'origin', 'priority', 'templateId'], properties: {
        processCnj: { type: 'string', minLength: 20, maxLength: 25 }, origin: { type: 'string', minLength: 1, maxLength: 120 },
        originMovement: { type: 'object', additionalProperties: false, required: ['key'], properties: {
          key: { type: 'string', minLength: 3, maxLength: 80 }, courtId: { type: 'string', pattern: '^[0-9]{1,20}$' } } },
        priority: { type: 'string', enum: ['low', 'medium', 'high', 'urgent', 'critical'] },
        determinationTitle: { type: 'string', minLength: 1, maxLength: 500 }, templateId: { type: 'string', format: 'uuid' },
        templateVersion: { type: 'integer', minimum: 1 },
        document: { type: 'object', additionalProperties: false, required: ['type'], properties: {
          type: { type: 'string', minLength: 1, maxLength: 80 }, number: { type: 'string', minLength: 1, maxLength: 60 },
          recipient: { type: 'string', minLength: 1, maxLength: 200 }, originSector: { type: 'string', minLength: 1, maxLength: 80 },
          fulfillmentSector: { type: 'string', minLength: 1, maxLength: 80 }, plannedSendDate: { type: 'string', minLength: 10, maxLength: 10 },
        } },
        includedPositions: { type: 'array', maxItems: 100, items: { type: 'integer', minimum: 1, maximum: 100 } },
        answers: { type: 'array', maxItems: 20, items: { anyOf: [{ type: 'boolean' }, { type: 'integer', minimum: 1, maximum: 10 }] } },
        // Sem dueInDays nem assigneeSubjects: prazo, pontuação, prioridade mínima e regra pertencem ao modelo de tarefa.
        allocationModes: { type: 'array', minItems: 1, maxItems: 100,
          items: { type: ['string', 'null'], enum: ['rule', 'lottery', 'self_claim', null] } },
      } } },
    config: { permission: 'authorized', errors: [
      // O conflito de catálogo aqui diz qual peça faltou, para a tela orientar o reparo.
      [ExpeditionCatalogConflictError, (error) => ({ statusCode: 409, body: { error: 'expedition_catalog_conflict', reason: (error as ExpeditionCatalogConflictError).reason } })],
      ...invalid('invalid_expedition'),
    ] },
  }, async (request, reply) => {
    const { session, authorization } = lawContext(request);
    if (!mayCreate(authorization, []) || (request.body.originMovement && !hasLawPermission(authorization, 'process.read'))) return reply.code(403).send({ error: 'permission_denied' });
    return reply.code(201).send(await service.createFromTemplate(session, authorization.role, request.params.spaceId, request.body));
  });
  app.post<{ Params: { spaceId: string }; Body: LawStandaloneTaskRegistration }>('/workspaces/:spaceId/standalone-tasks', {
    schema: { params, body: lawStandaloneTaskRegistrationSchema },
    config: { permission: 'authorized', errors: invalid('invalid_standalone_task') },
  }, async (request, reply) => {
    const { session, authorization } = lawContext(request);
    if (!mayCreate(authorization, [request.body.assigneeSubject])) return reply.code(403).send({ error: 'permission_denied' });
    return reply.code(201).send(await service.createStandaloneTask(session, authorization.role, request.params.spaceId, request.body));
  });
  app.post<{ Params: ExpeditionParams; Body: { templateId: string } }>('/workspaces/:spaceId/expeditions/:expeditionId/migrate-template', {
    schema: { params: expeditionParams, body: { type: 'object', additionalProperties: false, required: ['templateId'], properties: { templateId: { type: 'string', format: 'uuid' } } } },
    config: { permission: 'work.update' },
  }, async (request, reply) => {
    const { session, authorization } = lawContext(request);
    await service.migrateExpedition(session, authorization.role, request.params.spaceId, request.params.expeditionId, request.body.templateId);
    return reply.code(204).send();
  });
  app.post<{ Params: { spaceId: string }; Body: LawExpeditionRegistration }>('/workspaces/:spaceId/expeditions', {
    schema: { params, body: lawExpeditionRegistrationSchema, response: { 201: lawExpeditionSchema } },
    config: { permission: 'authorized', errors: invalid('invalid_expedition') },
  }, async (request, reply) => {
    const { session, authorization } = lawContext(request);
    if (!mayCreate(authorization, request.body.tasks.map((task) => task.assigneeSubject))) return reply.code(403).send({ error: 'permission_denied' });
    return reply.code(201).send(await service.create(session, authorization.role, request.params.spaceId, request.body));
  });
  app.get<{ Params: { spaceId: string } }>('/workspaces/:spaceId/expeditions', { schema: { params }, config: { permission: 'work.read' } }, async (request) => {
    const { session, authorization } = lawContext(request);
    return service.list(session, authorization.role, request.params.spaceId);
  });
  app.get<{ Params: ExpeditionParams }>('/workspaces/:spaceId/expeditions/:expeditionId', {
    schema: { params: expeditionParams, response: { 200: lawExpeditionSchema } }, config: { permission: 'work.read' },
  }, async (request, reply) => {
    const { session, authorization } = lawContext(request);
    const result = await service.get(session, authorization.role, request.params.spaceId, request.params.expeditionId);
    if (!result) return reply.code(404).send({ error: 'expedition_not_found' });
    return result;
  });
  app.get<{ Params: ItemParams }>('/workspaces/:spaceId/work-items/:workItemId/stage-history', {
    schema: { params: itemParams, response: { 200: { type: 'array', items: { type: 'object', additionalProperties: false,
      required: ['fromStage', 'toStage', 'actorSubject', 'occurredAt', 'reason'], properties: {
        reason: { type: ['string', 'null'], maxLength: 500 },
        fromStage: { type: 'string', minLength: 1, maxLength: 80 }, toStage: { type: 'string', minLength: 1, maxLength: 80 },
        actorSubject: { type: 'string', minLength: 1, maxLength: 255 }, occurredAt: { type: 'string', format: 'date-time' },
      } } } } },
    config: { permission: 'work.read' },
  }, async (request, reply) => {
    const { session, authorization } = lawContext(request);
    const history = await service.taskStageHistory(session, authorization.role, request.params.spaceId, request.params.workItemId);
    if (!history) return reply.code(404).send({ error: 'work_item_not_found' });
    return history;
  });
  app.patch<{ Params: ItemParams; Body: { stage: string; numberSectorId?: string; controlEntry?: LawControlEntry; reviewDecision?: LawControlReviewDecision } }>('/workspaces/:spaceId/work-items/:workItemId/stage', {
    schema: { params: itemParams, body: { type: 'object', additionalProperties: false, required: ['stage'], properties: {
      stage: { type: 'string', minLength: 1, maxLength: 80 },
      numberSectorId: { type: 'string', minLength: 1, maxLength: 64 }, controlEntry: lawControlEntrySchema, reviewDecision: lawControlReviewDecisionSchema,
    } } },
    config: { permission: 'work.update' },
  }, async (request, reply) => {
    const { session, authorization } = lawContext(request);
    await service.transitionTask(session, authorization.role, request.params.spaceId, request.params.workItemId, request.body.stage,
      Boolean(authorization.policies.assignment_changes_enabled), request.body.numberSectorId, { ...(request.body.controlEntry ? { entry: request.body.controlEntry } : {}), allowed: mayEnterControlList(authorization) },
      { ...(request.body.reviewDecision ? { decision: request.body.reviewDecision } : {}), allowed: mayDecideReview(authorization) });
    return reply.code(204).send();
  });

  app.post<{ Params: { spaceId: string; signatureId: string }; Body: { reason?: string } | null | undefined }>('/workspaces/:spaceId/signatures/:signatureId/return', {
    schema: { body: { type: ['object', 'null'], additionalProperties: false, properties: { reason: { type: 'string', maxLength: 500 } } }, params: { type: 'object', additionalProperties: false, required: ['spaceId', 'signatureId'], properties: {
      spaceId: { type: 'string', minLength: 1, maxLength: 64 }, signatureId: { type: 'string', minLength: 1, maxLength: 64 },
    } } },
    config: { permission: 'work.update', errors: [[ExpeditionItemNotFoundError, 404, 'signature_not_found']] },
  }, async (request, reply) => {
    const { session, authorization } = lawContext(request);
    await service.returnSignature(session, authorization.role, request.params.spaceId, request.params.signatureId, request.body?.reason);
    return reply.code(204).send();
  });

  app.post<{ Params: { spaceId: string; signatureId: string }; Body: { numberSectorId?: string; controlEntry?: LawControlEntry } | null | undefined }>('/workspaces/:spaceId/signatures/:signatureId/completion', {
    schema: { body: { type: ['object', 'null'], additionalProperties: false, properties: { numberSectorId: { type: 'string', minLength: 1, maxLength: 64 }, controlEntry: lawControlEntrySchema } }, params: { type: 'object', additionalProperties: false, required: ['spaceId', 'signatureId'], properties: {
      spaceId: { type: 'string', minLength: 1, maxLength: 64 }, signatureId: { type: 'string', minLength: 1, maxLength: 64 },
    } } },
    // A assinatura é a peça pedida: um item de trabalho ausente responde como assinatura ausente.
    config: { permission: 'work.update', errors: [[ExpeditionItemNotFoundError, 404, 'signature_not_found']] },
  }, async (request, reply) => {
    const { session, authorization } = lawContext(request);
    await service.completeSignature(session, authorization.role, request.params.spaceId, request.params.signatureId, request.body?.numberSectorId,
      Boolean(authorization.policies.assignment_changes_enabled), { ...(request.body?.controlEntry ? { entry: request.body.controlEntry } : {}), allowed: mayEnterControlList(authorization) });
    return reply.code(204).send();
  });

  // Correções de tarefa e expedição: mesma permissão, mesmo 204 e o mesmo 422 `invalid_change` para corpo que o serviço recusa.
  const correction = { permission: 'work.update', errors: invalid('invalid_change') } as const;
  const correct = async (request: FastifyRequest, reply: FastifyReply,
    action: (session: LawSession, authorization: AuthorizationSnapshot) => Promise<void>) => {
    const { session, authorization } = lawContext(request);
    await action(session, authorization);
    return reply.code(204).send();
  };
  app.post<{ Params: ItemParams; Body: LawCancellation }>('/workspaces/:spaceId/work-items/:workItemId/cancellation',
    { schema: { params: itemParams, body: lawCancellationSchema }, config: correction },
    (request, reply) => correct(request, reply, (session, authorization) => service.cancel(session, authorization.role,
      request.params.spaceId, request.params.workItemId, request.body.reason, hasLawPermission(authorization, 'work.assign'))));
  app.post<{ Params: ExpeditionParams; Body: LawExpeditionTaskAddition }>(
    '/workspaces/:spaceId/expeditions/:expeditionId/tasks', { schema: { params: expeditionParams, body: lawExpeditionTaskAdditionSchema }, config: { permission: 'authorized', errors: invalid('invalid_change') } },
    async (request, reply) => {
      const { session, authorization } = lawContext(request);
      if (!mayCreate(authorization, [request.body.assigneeSubject])) return reply.code(403).send({ error: 'permission_denied' });
      return reply.code(201).send(await service.addTask(session, authorization.role, request.params.spaceId, request.params.expeditionId, request.body));
    });
  app.post<{ Params: ItemParams }>('/workspaces/:spaceId/work-items/:workItemId/conclusion',
    { schema: { params: itemParams }, config: correction },
    (request, reply) => correct(request, reply, (session, authorization) => service.conclude(session, authorization.role,
      request.params.spaceId, request.params.workItemId, hasLawPermission(authorization, 'work.assign'))));
  app.patch<{ Params: ItemParams; Body: LawWorkTaskUpdate }>('/workspaces/:spaceId/work-items/:workItemId',
    { schema: { params: itemParams, body: lawWorkTaskUpdateSchema }, config: correction },
    (request, reply) => correct(request, reply, (session, authorization) => service.updateTask(session, authorization.role,
      request.params.spaceId, request.params.workItemId, request.body)));
  app.patch<{ Params: ExpeditionParams; Body: LawExpeditionUpdate }>('/workspaces/:spaceId/expeditions/:expeditionId',
    { schema: { params: expeditionParams, body: lawExpeditionUpdateSchema }, config: correction },
    (request, reply) => correct(request, reply, (session, authorization) => service.updateExpedition(session, authorization.role,
      request.params.spaceId, request.params.expeditionId, request.body)));
  app.patch<{ Params: ExpeditionParams; Body: { answers: { question: number; option: number }[] } }>('/workspaces/:spaceId/expeditions/:expeditionId/answers',
    { schema: { params: expeditionParams, body: { type: 'object', additionalProperties: false, required: ['answers'], properties: {
      answers: { type: 'array', minItems: 1, maxItems: 20, items: { type: 'object', additionalProperties: false, required: ['question', 'option'], properties: {
        question: { type: 'integer', minimum: 1, maximum: 20 }, option: { type: 'integer', minimum: 1, maximum: 10 } } } } } } }, config: correction },
    (request, reply) => correct(request, reply, (session, authorization) => service.changeAnswers(session, authorization.role,
      request.params.spaceId, request.params.expeditionId, request.body.answers)));
}
