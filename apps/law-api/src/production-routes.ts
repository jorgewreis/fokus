/** Rotas da distribuição por produção (REI-854): prévia auditada, elegibilidade e ativação da política. */
import type { Pool } from 'mysql2/promise';
import type { FastifyInstance } from 'fastify';
import {
  lawProductionDistributionPreviewSchema,
  lawProductionDistributionStatusSchema,
  lawProductionPolicyActivationSchema,
} from '@fokus/contracts';
import { AuthorizationDeniedError, AuthorizationService } from './authorization.js';
import { registerDomainErrors, type DomainErrorMapping } from './http-errors.js';
import { lawContext } from './permission-gate.js';
import {
  activateProductionPolicy,
  ProductionDistributionConflictError,
  ProductionDistributionInactiveError,
  ProductionDistributionService,
} from './production-distribution.js';
import { InvalidProductionPolicyError, ProductionPolicyService } from './production-policy.js';

const errors: readonly DomainErrorMapping[] = [
  [AuthorizationDeniedError, 403, 'permission_denied'],
  [InvalidProductionPolicyError, 422, 'invalid_production_policy'],
  [ProductionDistributionInactiveError, 409, 'production_policy_inactive'],
  [ProductionDistributionConflictError, 409, 'production_distribution_conflict'],
];

export function registerProductionRoutes(app: FastifyInstance, pool: Pool, authorization: AuthorizationService): void {
  const policies = new ProductionPolicyService(pool, authorization);
  const distribution = new ProductionDistributionService(pool, policies);
  registerDomainErrors(app, errors);

  app.get('/unit/production/distribution', {
    schema: { response: { 200: lawProductionDistributionStatusSchema } },
    config: { permission: 'work.catalog.manage' },
  }, async (request) => distribution.status(lawContext(request).session));

  app.put<{ Body: { subjects: string[] } }>('/unit/production/eligibility', {
    schema: {
      body: {
        type: 'object', additionalProperties: false, required: ['subjects'],
        properties: { subjects: { type: 'array', maxItems: 500, items: { type: 'string', minLength: 1, maxLength: 255 } } },
      },
      response: { 200: lawProductionDistributionStatusSchema },
    },
    config: { permission: 'work.catalog.manage' },
  }, async (request) => distribution.setEligibility(lawContext(request).session, request.body.subjects));

  app.post<{ Body: { subjects?: string[] } }>('/unit/production/distribution/preview', {
    schema: {
      body: {
        type: 'object', additionalProperties: false,
        properties: { subjects: { type: 'array', maxItems: 500, items: { type: 'string', minLength: 1, maxLength: 255 } } },
      },
      response: { 200: lawProductionDistributionPreviewSchema },
    },
    config: { permission: 'work.catalog.manage' },
  }, async (request) => distribution.preview(lawContext(request).session, request.body.subjects));

  app.post<{ Body: { policyVersionId: string; countingStartsAt: string } }>('/unit/production/policy/activate', {
    schema: {
      body: {
        type: 'object', additionalProperties: false, required: ['policyVersionId', 'countingStartsAt'],
        properties: {
          policyVersionId: { type: 'string', format: 'uuid' },
          countingStartsAt: { type: 'string', format: 'date-time' },
        },
      },
      response: { 200: lawProductionPolicyActivationSchema },
    },
    config: { permission: 'work.catalog.manage' },
  }, async (request) => activateProductionPolicy(
    policies,
    lawContext(request).session,
    request.body.policyVersionId,
    request.body.countingStartsAt,
  ));

  app.post<{ Body: unknown }>('/unit/production/policy', {
    schema: {
      body: { type: 'object' },
      response: {
        201: {
          type: 'object', additionalProperties: false,
          required: ['id', 'pendingLimit', 'complexityWeightsTenths', 'taskPriorityWeightsTenths', 'defaultComplexityLevel'],
          properties: {
            id: { type: 'string', format: 'uuid' },
            pendingLimit: { type: 'integer', minimum: 0 },
            complexityWeightsTenths: { type: 'object', additionalProperties: { type: 'integer', minimum: 0 } },
            taskPriorityWeightsTenths: { type: 'object', additionalProperties: { type: 'integer', minimum: 0 } },
            defaultComplexityLevel: { type: 'integer', minimum: 1, maximum: 5 },
          },
        },
      },
    },
    config: { permission: 'work.catalog.manage' },
  }, async (request, reply) => reply.code(201).send(await policies.create(lawContext(request).session, request.body)));
}
