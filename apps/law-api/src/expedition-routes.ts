/** Rotas HTTP das expedições, separadas do serviço (REI-777). */
import type { Pool } from 'mysql2/promise';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { lawExpeditionRegistrationSchema, lawExpeditionTemplateRegistrationSchema, lawStandaloneTaskRegistrationSchema, lawExpeditionSchema, type LawExpeditionFromTemplate, type LawExpeditionRegistration, type LawExpeditionTemplateRegistration, type LawStandaloneTaskRegistration, lawCancellationSchema, lawExpeditionUpdateSchema, lawExpeditionTaskAdditionSchema, type LawExpeditionTaskAddition, lawWorkTaskUpdateSchema, type LawCancellation, type LawExpeditionUpdate, type LawWorkTaskUpdate, lawSignatureChoiceSchema, type LawSignatureChoice } from '@fokus/contracts';
import type { LawSession } from '@fokus/auth';
import { hasLawPermission, type AuthorizationSnapshot } from './authorization.js';
import { SignatureSignerMissingError, SignatureSystemMissingError, SignerNotFoundError, SignerWithoutAccessError, SignerNoLongerEligibleError } from './signatures.js';
import { ExpeditionWorkspaceNotFoundError, ExpeditionCatalogConflictError, ExpeditionAssigneeRequiredError, ExpeditionCustomFieldError, ExpeditionProcessNotFoundError, ExpeditionAssigneeNotFoundError, ExpeditionInvalidStateError, ExpeditionRuleLimitError, ExpeditionTemplateChangedError, ExpeditionItemNotFoundError, ExpeditionTemplateNotFoundError, ExpeditionTemplateInUseError, ExpeditionClosedError, ExpeditionChangeNotAllowedError, SignatureRequiredError, SignatureNotFoundError, SignatureClosedError } from './expedition-errors.js';
import { ExpeditionService, type TemplateTask } from './expeditions.js';

/** Creating needs work.create; naming who will do a task is a manual allocation and also needs work.assign. */
export function mayCreate(authorization: AuthorizationSnapshot, assignees: readonly (string | null | undefined)[]): boolean {
  return hasLawPermission(authorization, 'work.create')
    && (assignees.every((assignee) => !assignee) || hasLawPermission(authorization, 'work.assign'));
}

const signatureRefusals = [
  [SignatureRequiredError, 'signature_required'],
  [SignatureSignerMissingError, 'signature_signer_missing'],
  [SignatureSystemMissingError, 'signature_system_missing'],
  [SignerNotFoundError, 'invalid_signer'],
  [SignerWithoutAccessError, 'signer_without_access'],
] as const;

export function registerExpeditionRoutes(app: FastifyInstance, pool: Pool): void {
  const service = new ExpeditionService(pool);
  const params = { type: 'object', additionalProperties: false, required: ['spaceId'], properties: { spaceId: { type: 'string', minLength: 1, maxLength: 64 } } } as const;
  app.post<{ Params: { spaceId: string } }>('/workspaces/:spaceId/expedition-catalog/initialize', { schema: { params } }, async (request, reply) => {
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    const authorization = await app.authorizationService.resolve(session);
    if (!authorization || !hasLawPermission(authorization, 'work.catalog.manage')) return reply.header('Cache-Control', 'no-store').code(403).send({ error: 'permission_denied' });
    try { await service.initializeCatalog(session, request.params.spaceId); return reply.header('Cache-Control', 'no-store').code(204).send(); }
    catch (error) {
      if (error instanceof ExpeditionWorkspaceNotFoundError) return reply.header('Cache-Control', 'no-store').code(404).send({ error: 'workspace_not_found' });
      if (error instanceof ExpeditionCatalogConflictError) return reply.header('Cache-Control', 'no-store').code(409).send({ error: 'expedition_catalog_conflict' });
      if (error instanceof ExpeditionRuleLimitError) return reply.header('Cache-Control', 'no-store').code(409).send({ error: 'expedition_catalog_conflict' });
      throw error;
    }
  });
  app.get<{ Params: { spaceId: string } }>('/workspaces/:spaceId/expedition-templates', { schema: { params } }, async (request, reply) => {
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    const authorization = await app.authorizationService.resolve(session);
    if (!authorization || !hasLawPermission(authorization, 'work.read')) return reply.header('Cache-Control', 'no-store').code(403).send({ error: 'permission_denied' });
    return reply.header('Cache-Control', 'no-store').send(await service.listTemplates(session, request.params.spaceId));
  });
  app.get<{ Params: { spaceId: string; templateId: string } }>('/workspaces/:spaceId/expedition-templates/:templateId', { schema: { params: {
    type: 'object', additionalProperties: false, required: ['spaceId', 'templateId'], properties: {
      spaceId: { type: 'string', minLength: 1, maxLength: 64 }, templateId: { type: 'string', format: 'uuid' },
    },
  } } }, async (request, reply) => {
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    const authorization = await app.authorizationService.resolve(session);
    if (!authorization || !hasLawPermission(authorization, 'work.read')) return reply.header('Cache-Control', 'no-store').code(403).send({ error: 'permission_denied' });
    const result = await service.getTemplate(session, request.params.spaceId, request.params.templateId);
    if (!result) return reply.header('Cache-Control', 'no-store').code(404).send({ error: 'expedition_template_not_found' });
    return reply.header('Cache-Control', 'no-store').send(result);
  });
  app.get<{ Params: { spaceId: string; templateId: string } }>('/workspaces/:spaceId/expedition-templates/:templateId/open-expeditions', { schema: { params: {
    type: 'object', additionalProperties: false, required: ['spaceId', 'templateId'], properties: {
      spaceId: { type: 'string', minLength: 1, maxLength: 64 }, templateId: { type: 'string', format: 'uuid' },
    },
  } } }, async (request, reply) => {
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    const authorization = await app.authorizationService.resolve(session);
    if (!authorization || !hasLawPermission(authorization, 'work.catalog.manage')) return reply.header('Cache-Control', 'no-store').code(403).send({ error: 'permission_denied' });
    const result = await service.openExpeditionsOnOlderVersion(session, authorization.role, request.params.spaceId, request.params.templateId);
    if (!result) return reply.header('Cache-Control', 'no-store').code(404).send({ error: 'expedition_template_not_found' });
    return reply.header('Cache-Control', 'no-store').send(result);
  });
  app.post<{ Params: { spaceId: string }; Body: LawExpeditionTemplateRegistration }>('/workspaces/:spaceId/expedition-templates', {
    schema: { params, body: lawExpeditionTemplateRegistrationSchema },
  }, async (request, reply) => {
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    const authorization = await app.authorizationService.resolve(session);
    if (!authorization || !hasLawPermission(authorization, 'work.catalog.manage')) return reply.header('Cache-Control', 'no-store').code(403).send({ error: 'permission_denied' });
    try { return reply.header('Cache-Control', 'no-store').code(201).send(await service.createTemplate(session, request.params.spaceId, request.body)); }
    catch (error) {
      if (error instanceof ExpeditionWorkspaceNotFoundError) return reply.header('Cache-Control', 'no-store').code(404).send({ error: 'workspace_not_found' });
      if (error instanceof TypeError) return reply.header('Cache-Control', 'no-store').code(422).send({ error: 'invalid_expedition_template' });
      throw error;
    }
  });
  app.post<{ Params: { spaceId: string; templateId: string }; Body: { tasks: readonly TemplateTask[]; questions?: readonly string[] } }>('/workspaces/:spaceId/expedition-templates/:templateId/versions', {
    schema: { params: { type: 'object', additionalProperties: false, required: ['spaceId', 'templateId'], properties: {
      spaceId: { type: 'string', minLength: 1, maxLength: 64 }, templateId: { type: 'string', format: 'uuid' },
    } }, body: { type: 'object', additionalProperties: false, required: ['tasks'], properties: {
      tasks: (lawExpeditionTemplateRegistrationSchema as { properties: { tasks: Record<string, unknown> } }).properties.tasks,
      questions: (lawExpeditionTemplateRegistrationSchema as { properties: { questions: Record<string, unknown> } }).properties.questions,
    } } },
  }, async (request, reply) => {
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    const authorization = await app.authorizationService.resolve(session);
    if (!authorization || !hasLawPermission(authorization, 'work.catalog.manage')) return reply.header('Cache-Control', 'no-store').code(403).send({ error: 'permission_denied' });
    try { return reply.header('Cache-Control', 'no-store').send(await service.publishTemplateVersion(session, request.params.spaceId, request.params.templateId, request.body.tasks, request.body.questions ?? [])); }
    catch (error) {
      if (error instanceof ExpeditionTemplateNotFoundError) return reply.header('Cache-Control', 'no-store').code(404).send({ error: 'expedition_template_not_found' });
      if (error instanceof TypeError) return reply.header('Cache-Control', 'no-store').code(422).send({ error: 'invalid_expedition_template' });
      throw error;
    }
  });
  app.delete<{ Params: { spaceId: string; templateId: string }; Body: { permanent: boolean } }>('/workspaces/:spaceId/expedition-templates/:templateId', {
    schema: { params: { type: 'object', additionalProperties: false, required: ['spaceId', 'templateId'], properties: {
      spaceId: { type: 'string', minLength: 1, maxLength: 64 }, templateId: { type: 'string', format: 'uuid' },
    } }, body: { type: 'object', additionalProperties: false, required: ['permanent'], properties: { permanent: { type: 'boolean' } } } },
  }, async (request, reply) => {
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    const authorization = await app.authorizationService.resolve(session);
    if (!authorization || !hasLawPermission(authorization, 'work.catalog.manage')) return reply.header('Cache-Control', 'no-store').code(403).send({ error: 'permission_denied' });
    try {
      await service.archiveOrDeleteTemplate(session, request.params.spaceId, request.params.templateId, request.body.permanent);
      return reply.header('Cache-Control', 'no-store').code(204).send();
    } catch (error) {
      if (error instanceof ExpeditionTemplateNotFoundError) return reply.header('Cache-Control', 'no-store').code(404).send({ error: 'expedition_template_not_found' });
      if (error instanceof ExpeditionTemplateInUseError) return reply.header('Cache-Control', 'no-store').code(409).send({ error: 'template_archived_in_use' });
      throw error;
    }
  });
  app.post<{ Params: { spaceId: string }; Body: LawExpeditionFromTemplate }>('/workspaces/:spaceId/expeditions/from-template', {
    schema: { params, body: { type: 'object', additionalProperties: false,
      required: ['processCnj', 'origin', 'priority', 'templateId'], properties: {
        processCnj: { type: 'string', minLength: 20, maxLength: 25 }, origin: { type: 'string', minLength: 1, maxLength: 120 },
        priority: { type: 'string', enum: ['low', 'medium', 'high', 'urgent', 'critical'] },
        determinationTitle: { type: 'string', minLength: 1, maxLength: 500 }, templateId: { type: 'string', format: 'uuid' },
        templateVersion: { type: 'integer', minimum: 1 },
        document: { type: 'object', additionalProperties: false, required: ['type'], properties: {
          type: { type: 'string', minLength: 1, maxLength: 80 }, number: { type: 'string', minLength: 1, maxLength: 60 },
          recipient: { type: 'string', minLength: 1, maxLength: 200 }, originSector: { type: 'string', minLength: 1, maxLength: 80 },
          fulfillmentSector: { type: 'string', minLength: 1, maxLength: 80 }, plannedSendDate: { type: 'string', minLength: 10, maxLength: 10 },
        } },
        includedPositions: { type: 'array', maxItems: 100, items: { type: 'integer', minimum: 1, maximum: 100 } },
        answers: { type: 'array', maxItems: 20, items: { type: 'boolean' } },
        // Sem dueInDays nem assigneeSubjects: prazo, pontuação, prioridade mínima e regra pertencem ao modelo de tarefa.
        allocationModes: { type: 'array', minItems: 1, maxItems: 100,
          items: { type: ['string', 'null'], enum: ['rule', 'lottery', 'self_claim', null] } },
      } } },
  }, async (request, reply) => {
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    const authorization = await app.authorizationService.resolve(session);
    if (!authorization || !mayCreate(authorization, [])) return reply.header('Cache-Control', 'no-store').code(403).send({ error: 'permission_denied' });
    try {
      const result = await service.createFromTemplate(session, authorization.role, request.params.spaceId, request.body);
      return reply.header('Cache-Control', 'no-store').code(201).send(result);
    } catch (error) {
      if (error instanceof ExpeditionTemplateChangedError) return reply.header('Cache-Control', 'no-store').code(409).send({ error: 'template_changed' });
      if (error instanceof ExpeditionTemplateNotFoundError) return reply.header('Cache-Control', 'no-store').code(404).send({ error: 'expedition_template_not_found' });
      if (error instanceof ExpeditionProcessNotFoundError) return reply.header('Cache-Control', 'no-store').code(404).send({ error: 'process_not_found' });
      if (error instanceof ExpeditionAssigneeNotFoundError) return reply.header('Cache-Control', 'no-store').code(422).send({ error: 'invalid_assignee' });
      if (error instanceof ExpeditionCatalogConflictError) return reply.header('Cache-Control', 'no-store').code(409).send({ error: 'expedition_catalog_conflict', reason: error.reason });
      if (error instanceof ExpeditionRuleLimitError) return reply.header('Cache-Control', 'no-store').code(409).send({ error: 'hierarchy_rule_limit' });
      if (error instanceof TypeError) return reply.header('Cache-Control', 'no-store').code(422).send({ error: 'invalid_expedition' });
      throw error;
    }
  });
  app.post<{ Params: { spaceId: string }; Body: LawStandaloneTaskRegistration }>('/workspaces/:spaceId/standalone-tasks', {
    schema: { params, body: lawStandaloneTaskRegistrationSchema },
  }, async (request, reply) => {
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    const authorization = await app.authorizationService.resolve(session);
    if (!authorization || !mayCreate(authorization, [request.body.assigneeSubject])) return reply.header('Cache-Control', 'no-store').code(403).send({ error: 'permission_denied' });
    try { return reply.header('Cache-Control', 'no-store').code(201).send(await service.createStandaloneTask(session, authorization.role, request.params.spaceId, request.body)); }
    catch (error) {
      if (error instanceof ExpeditionWorkspaceNotFoundError) return reply.header('Cache-Control', 'no-store').code(404).send({ error: 'workspace_not_found' });
      if (error instanceof ExpeditionCatalogConflictError) return reply.header('Cache-Control', 'no-store').code(409).send({ error: 'expedition_catalog_unavailable' });
      if (error instanceof ExpeditionRuleLimitError) return reply.header('Cache-Control', 'no-store').code(409).send({ error: 'hierarchy_rule_limit' });
      if (error instanceof ExpeditionProcessNotFoundError) return reply.header('Cache-Control', 'no-store').code(404).send({ error: 'process_not_found' });
      if (error instanceof ExpeditionAssigneeNotFoundError) return reply.header('Cache-Control', 'no-store').code(422).send({ error: 'invalid_assignee' });
      if (error instanceof ExpeditionAssigneeRequiredError) return reply.header('Cache-Control', 'no-store').code(422).send({ error: 'assignee_required' });
      if (error instanceof ExpeditionCustomFieldError) return reply.header('Cache-Control', 'no-store').code(422).send({ error: 'invalid_custom_field' });
      if (error instanceof TypeError) return reply.header('Cache-Control', 'no-store').code(422).send({ error: 'invalid_standalone_task' });
      throw error;
    }
  });
  app.post<{ Params: { spaceId: string; expeditionId: string }; Body: { templateId: string } }>('/workspaces/:spaceId/expeditions/:expeditionId/migrate-template', {
    schema: { params: { type: 'object', additionalProperties: false, required: ['spaceId', 'expeditionId'], properties: {
      spaceId: { type: 'string', minLength: 1, maxLength: 64 }, expeditionId: { type: 'string', minLength: 1, maxLength: 64 },
    } }, body: { type: 'object', additionalProperties: false, required: ['templateId'], properties: { templateId: { type: 'string', format: 'uuid' } } } },
  }, async (request, reply) => {
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    const authorization = await app.authorizationService.resolve(session);
    if (!authorization || !hasLawPermission(authorization, 'work.update')) return reply.header('Cache-Control', 'no-store').code(403).send({ error: 'permission_denied' });
    try {
      await service.migrateExpedition(session, authorization.role, request.params.spaceId, request.params.expeditionId, request.body.templateId);
      return reply.header('Cache-Control', 'no-store').code(204).send();
    } catch (error) {
      if (error instanceof ExpeditionTemplateNotFoundError) return reply.header('Cache-Control', 'no-store').code(404).send({ error: 'expedition_template_not_found' });
      if (error instanceof ExpeditionAssigneeNotFoundError) return reply.header('Cache-Control', 'no-store').code(422).send({ error: 'invalid_assignee' });
      if (error instanceof ExpeditionItemNotFoundError) return reply.header('Cache-Control', 'no-store').code(404).send({ error: 'work_item_not_found' });
      if (error instanceof ExpeditionClosedError) return reply.header('Cache-Control', 'no-store').code(409).send({ error: 'work_item_closed' });
      if (error instanceof ExpeditionCatalogConflictError) return reply.header('Cache-Control', 'no-store').code(409).send({ error: 'expedition_catalog_unavailable' });
      if (error instanceof ExpeditionRuleLimitError) return reply.header('Cache-Control', 'no-store').code(409).send({ error: 'hierarchy_rule_limit' });
      throw error;
    }
  });
  app.post<{ Params: { spaceId: string }; Body: LawExpeditionRegistration }>('/workspaces/:spaceId/expeditions', {
    schema: { params, body: lawExpeditionRegistrationSchema, response: { 201: lawExpeditionSchema } },
  }, async (request, reply) => {
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    const authorization = await app.authorizationService.resolve(session);
    if (!authorization || !mayCreate(authorization, request.body.tasks.map((task) => task.assigneeSubject))) return reply.header('Cache-Control', 'no-store').code(403).send({ error: 'permission_denied' });
    try {
      const result = await service.create(session, authorization.role, request.params.spaceId, request.body);
      return reply.header('Cache-Control', 'no-store').code(201).send(result);
    } catch (error) {
      if (error instanceof ExpeditionWorkspaceNotFoundError) return reply.header('Cache-Control', 'no-store').code(404).send({ error: 'workspace_not_found' });
      if (error instanceof ExpeditionCatalogConflictError) return reply.header('Cache-Control', 'no-store').code(409).send({ error: 'expedition_catalog_unavailable' });
      if (error instanceof ExpeditionRuleLimitError) return reply.header('Cache-Control', 'no-store').code(409).send({ error: 'hierarchy_rule_limit' });
      if (error instanceof ExpeditionProcessNotFoundError) return reply.header('Cache-Control', 'no-store').code(404).send({ error: 'process_not_found' });
      if (error instanceof ExpeditionAssigneeNotFoundError) return reply.header('Cache-Control', 'no-store').code(422).send({ error: 'invalid_assignee' });
      if (error instanceof TypeError) return reply.header('Cache-Control', 'no-store').code(422).send({ error: 'invalid_expedition' });
      throw error;
    }
  });
  app.get<{ Params: { spaceId: string } }>('/workspaces/:spaceId/expeditions', { schema: { params } }, async (request, reply) => {
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    const authorization = await app.authorizationService.resolve(session);
    if (!authorization || !hasLawPermission(authorization, 'work.read')) return reply.header('Cache-Control', 'no-store').code(403).send({ error: 'permission_denied' });
    return reply.header('Cache-Control', 'no-store').send(await service.list(session, authorization.role, request.params.spaceId));
  });
  app.get<{ Params: { spaceId: string; expeditionId: string } }>('/workspaces/:spaceId/expeditions/:expeditionId', { schema: { params: {
    type: 'object', additionalProperties: false, required: ['spaceId', 'expeditionId'], properties: {
      spaceId: { type: 'string', minLength: 1, maxLength: 64 }, expeditionId: { type: 'string', minLength: 1, maxLength: 64 },
    },
  }, response: { 200: lawExpeditionSchema } } }, async (request, reply) => {
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    const authorization = await app.authorizationService.resolve(session);
    if (!authorization || !hasLawPermission(authorization, 'work.read')) return reply.header('Cache-Control', 'no-store').code(403).send({ error: 'permission_denied' });
    const result = await service.get(session, authorization.role, request.params.spaceId, request.params.expeditionId);
    if (!result) return reply.header('Cache-Control', 'no-store').code(404).send({ error: 'expedition_not_found' });
    return reply.header('Cache-Control', 'no-store').send(result);
  });
  app.get<{ Params: { spaceId: string; workItemId: string } }>('/workspaces/:spaceId/work-items/:workItemId/stage-history', {
    schema: { params: { type: 'object', additionalProperties: false, required: ['spaceId', 'workItemId'], properties: {
      spaceId: { type: 'string', minLength: 1, maxLength: 64 }, workItemId: { type: 'string', minLength: 1, maxLength: 64 },
    } }, response: { 200: { type: 'array', items: { type: 'object', additionalProperties: false,
      required: ['fromStage', 'toStage', 'actorSubject', 'occurredAt', 'reason'], properties: {
        reason: { type: ['string', 'null'], maxLength: 500 },
        fromStage: { type: 'string', minLength: 1, maxLength: 80 }, toStage: { type: 'string', minLength: 1, maxLength: 80 },
        actorSubject: { type: 'string', minLength: 1, maxLength: 255 }, occurredAt: { type: 'string', format: 'date-time' },
      } } } } },
  }, async (request, reply) => {
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    const authorization = await app.authorizationService.resolve(session);
    if (!authorization || !hasLawPermission(authorization, 'work.read')) return reply.header('Cache-Control', 'no-store').code(403).send({ error: 'permission_denied' });
    const history = await service.taskStageHistory(session, authorization.role, request.params.spaceId, request.params.workItemId);
    if (!history) return reply.header('Cache-Control', 'no-store').code(404).send({ error: 'work_item_not_found' });
    return reply.header('Cache-Control', 'no-store').send(history);
  });
  app.patch<{ Params: { spaceId: string; workItemId: string }; Body: { stage: string; signature?: LawSignatureChoice; customFieldValues?: { fieldId: string; value: unknown }[] } }>('/workspaces/:spaceId/work-items/:workItemId/stage', {
    schema: { params: { type: 'object', additionalProperties: false, required: ['spaceId', 'workItemId'], properties: {
      spaceId: { type: 'string', minLength: 1, maxLength: 64 }, workItemId: { type: 'string', minLength: 1, maxLength: 64 },
    } }, body: { type: 'object', additionalProperties: false, required: ['stage'], properties: {
      stage: { type: 'string', minLength: 1, maxLength: 80 }, signature: lawSignatureChoiceSchema,
      customFieldValues: { type: 'array', maxItems: 50, items: { type: 'object', additionalProperties: false, required: ['fieldId', 'value'],
        properties: { fieldId: { type: 'string', minLength: 1, maxLength: 64 }, value: {} } } },
    } } },
  }, async (request, reply) => {
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    const authorization = await app.authorizationService.resolve(session);
    if (!authorization || !hasLawPermission(authorization, 'work.update')) return reply.header('Cache-Control', 'no-store').code(403).send({ error: 'permission_denied' });
    try { await service.transitionTask(session, authorization.role, request.params.spaceId, request.params.workItemId, request.body.stage,
      Boolean(authorization.policies.assignment_changes_enabled), request.body.signature, request.body.customFieldValues); return reply.header('Cache-Control', 'no-store').code(204).send(); }
    catch (error) {
      if (error instanceof ExpeditionCustomFieldError) return reply.header('Cache-Control', 'no-store').code(422).send({ error: 'invalid_custom_field' });
      if (error instanceof ExpeditionItemNotFoundError) return reply.header('Cache-Control', 'no-store').code(404).send({ error: 'work_item_not_found' });
      if (error instanceof ExpeditionInvalidStateError) return reply.header('Cache-Control', 'no-store').code(409).send({ error: 'invalid_stage_transition' });
      const refusal = signatureRefusals.find(([type]) => error instanceof type);
      if (refusal) return reply.header('Cache-Control', 'no-store').code(409).send({ error: refusal[1] });
      throw error;
    }
  });

  app.post<{ Params: { spaceId: string; signatureId: string } }>('/workspaces/:spaceId/signatures/:signatureId/completion', {
    schema: { params: { type: 'object', additionalProperties: false, required: ['spaceId', 'signatureId'], properties: {
      spaceId: { type: 'string', minLength: 1, maxLength: 64 }, signatureId: { type: 'string', minLength: 1, maxLength: 64 },
    } } },
  }, async (request, reply) => {
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    const authorization = await app.authorizationService.resolve(session);
    reply.header('Cache-Control', 'no-store');
    if (!authorization || !hasLawPermission(authorization, 'work.update')) return reply.code(403).send({ error: 'permission_denied' });
    try {
      await service.completeSignature(session, authorization.role, request.params.spaceId, request.params.signatureId);
      return reply.code(204).send();
    } catch (error) {
      if (error instanceof SignatureNotFoundError || error instanceof ExpeditionItemNotFoundError) {
        return reply.code(404).send({ error: 'signature_not_found' });
      }
      if (error instanceof SignatureClosedError) return reply.code(409).send({ error: 'signature_closed' });
      if (error instanceof SignerNoLongerEligibleError) return reply.code(403).send({ error: 'signer_not_eligible' });
      throw error;
    }
  });

  const itemParams = { type: 'object', additionalProperties: false, required: ['spaceId', 'workItemId'], properties: {
    spaceId: { type: 'string', minLength: 1, maxLength: 64 }, workItemId: { type: 'string', minLength: 1, maxLength: 64 },
  } } as const;
  const expeditionParams = { type: 'object', additionalProperties: false, required: ['spaceId', 'expeditionId'], properties: {
    spaceId: { type: 'string', minLength: 1, maxLength: 64 }, expeditionId: { type: 'string', minLength: 1, maxLength: 64 },
  } } as const;
  type ItemParams = { spaceId: string; workItemId: string };
  const correct = async (request: FastifyRequest, reply: FastifyReply,
    action: (session: LawSession, authorization: AuthorizationSnapshot) => Promise<void>) => {
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    const authorization = await app.authorizationService.resolve(session);
    reply.header('Cache-Control', 'no-store');
    if (!authorization || !hasLawPermission(authorization, 'work.update')) return reply.code(403).send({ error: 'permission_denied' });
    try {
      await action(session, authorization);
      return reply.code(204).send();
    } catch (error) {
      if (error instanceof ExpeditionChangeNotAllowedError) return reply.code(403).send({ error: 'permission_denied' });
      if (error instanceof ExpeditionItemNotFoundError) return reply.code(404).send({ error: 'work_item_not_found' });
      if (error instanceof ExpeditionClosedError) return reply.code(409).send({ error: 'work_item_closed' });
      if (error instanceof ExpeditionInvalidStateError) return reply.code(409).send({ error: 'invalid_stage_transition' });
      if (error instanceof TypeError) return reply.code(422).send({ error: 'invalid_change' });
      throw error;
    }
  };
  app.post<{ Params: ItemParams; Body: LawCancellation }>('/workspaces/:spaceId/work-items/:workItemId/cancellation',
    { schema: { params: itemParams, body: lawCancellationSchema } },
    (request, reply) => correct(request, reply, (session, authorization) => service.cancel(session, authorization.role,
      request.params.spaceId, request.params.workItemId, request.body.reason, hasLawPermission(authorization, 'work.assign'))));
  app.post<{ Params: { spaceId: string; expeditionId: string }; Body: LawExpeditionTaskAddition }>(
    '/workspaces/:spaceId/expeditions/:expeditionId/tasks', { schema: { params: expeditionParams, body: lawExpeditionTaskAdditionSchema } },
    async (request, reply) => {
      const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
      const authorization = await app.authorizationService.resolve(session);
      reply.header('Cache-Control', 'no-store');
      if (!authorization || !mayCreate(authorization, [request.body.assigneeSubject])) return reply.code(403).send({ error: 'permission_denied' });
      try {
        return reply.code(201).send(await service.addTask(session, authorization.role,
          request.params.spaceId, request.params.expeditionId, request.body));
      } catch (error) {
        if (error instanceof ExpeditionItemNotFoundError) return reply.code(404).send({ error: 'work_item_not_found' });
        if (error instanceof ExpeditionClosedError) return reply.code(409).send({ error: 'work_item_closed' });
        if (error instanceof ExpeditionAssigneeNotFoundError) return reply.code(422).send({ error: 'invalid_assignee' });
        if (error instanceof ExpeditionCatalogConflictError) return reply.code(409).send({ error: 'expedition_catalog_unavailable' });
        if (error instanceof ExpeditionRuleLimitError) return reply.code(409).send({ error: 'hierarchy_rule_limit' });
        if (error instanceof TypeError) return reply.code(422).send({ error: 'invalid_change' });
        throw error;
      }
    });
  app.post<{ Params: ItemParams }>('/workspaces/:spaceId/work-items/:workItemId/conclusion',
    { schema: { params: itemParams } },
    (request, reply) => correct(request, reply, (session, authorization) => service.conclude(session, authorization.role,
      request.params.spaceId, request.params.workItemId, hasLawPermission(authorization, 'work.assign'))));
  app.patch<{ Params: ItemParams; Body: LawWorkTaskUpdate }>('/workspaces/:spaceId/work-items/:workItemId',
    { schema: { params: itemParams, body: lawWorkTaskUpdateSchema } },
    (request, reply) => correct(request, reply, (session, authorization) => service.updateTask(session, authorization.role,
      request.params.spaceId, request.params.workItemId, request.body)));
  app.patch<{ Params: { spaceId: string; expeditionId: string }; Body: LawExpeditionUpdate }>('/workspaces/:spaceId/expeditions/:expeditionId',
    { schema: { params: expeditionParams, body: lawExpeditionUpdateSchema } },
    (request, reply) => correct(request, reply, (session, authorization) => service.updateExpedition(session, authorization.role,
      request.params.spaceId, request.params.expeditionId, request.body)));
}
