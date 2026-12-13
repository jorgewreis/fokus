/** Rotas HTTP de autorização, perfis e membros da unidade, separadas do serviço (REI-777). */
import type { Pool } from 'mysql2/promise';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { LawSession } from '@fokus/auth';
import { lawSystemSummarySchema } from '@fokus/contracts';
import { AuthorizationDeniedError, UnitPolicyDeniedError, InvalidAssignmentError, WorkItemNotFoundError, WorkItemClosedError, ProcessInclusionTargetNotFoundError, InvalidRoleProfileError, RoleProfileNotFoundError, UnitMemberNotFoundError, ActiveProfileUnavailableError, LastAdministratorError, InvalidMemberCpfError, MemberCpfAlreadyLinkedError } from './authorization-errors.js';
import { ProfileLeavesManySectorsError } from './profile-sectors.js';
import { AuthorizationService, LAW_PERMISSIONS, LAW_ROLES, SubstituteNotFoundError, type LawPermission, type LawRole } from './authorization.js';

export function registerAuthorization(app: FastifyInstance, pool: Pool, cpfIdentitySecret: string): void {
  const service = new AuthorizationService(pool, cpfIdentitySecret);
  app.decorate('authorizationService', service);

  app.get('/auth/authorization', async (request, reply) => {
    const snapshot = await service.resolve((request as FastifyRequest & { lawSession: LawSession }).lawSession);
    reply.header('Cache-Control', 'no-store');
    if (!snapshot) return reply.code(403).send({ error: 'profile_unavailable' });
    return snapshot;
  });

  app.put<{ Body: { profileCode: string | null } }>('/authorization/active-profile', {
    schema: { body: { type: 'object', additionalProperties: false, required: ['profileCode'], properties: {
      profileCode: { type: ['string', 'null'], minLength: 1, maxLength: 64 },
    } } },
  }, async (request, reply) => {
    try {
      reply.header('Cache-Control', 'no-store');
      return await service.setActiveProfile((request as FastifyRequest & { lawSession: LawSession }).lawSession, request.body.profileCode);
    } catch (error) {
      if (error instanceof ActiveProfileUnavailableError) return reply.code(422).send({ error: 'profile_not_available' });
      throw error;
    }
  });

  app.get('/authorization/profiles', async (request, reply) => {
    try {
      reply.header('Cache-Control', 'no-store');
      return await service.listRoleProfiles((request as FastifyRequest & { lawSession: LawSession }).lawSession);
    } catch (error) {
      if (error instanceof AuthorizationDeniedError) return reply.code(403).send({ error: 'permission_denied' });
      throw error;
    }
  });

  app.get('/authorization/members', async (request, reply) => {
    try {
      reply.header('Cache-Control', 'no-store');
      return await service.listUnitMembers((request as FastifyRequest & { lawSession: LawSession }).lawSession);
    } catch (error) {
      if (error instanceof AuthorizationDeniedError) return reply.code(403).send({ error: 'permission_denied' });
      throw error;
    }
  });

  app.get('/authorization/summary', {
    schema: { response: { 200: lawSystemSummarySchema, 403: { type: 'object', additionalProperties: false, required: ['error'], properties: { error: { type: 'string' } } } } },
  }, async (request, reply) => {
    try {
      reply.header('Cache-Control', 'no-store');
      return await service.summary((request as FastifyRequest & { lawSession: LawSession }).lawSession);
    } catch (error) {
      if (error instanceof AuthorizationDeniedError) return reply.code(403).send({ error: 'permission_denied' });
      throw error;
    }
  });

  app.get('/authorization/audit', async (request, reply) => {
    try {
      reply.header('Cache-Control', 'no-store');
      return await service.listProfileAudit((request as FastifyRequest & { lawSession: LawSession }).lawSession);
    } catch (error) {
      if (error instanceof AuthorizationDeniedError) return reply.code(403).send({ error: 'permission_denied' });
      throw error;
    }
  });

  app.put<{ Params: { subject: string }; Body: { cpf: string } }>('/authorization/members/:subject/identity', {
    schema: { params: { type: 'object', additionalProperties: false, required: ['subject'], properties: {
      subject: { type: 'string', minLength: 1, maxLength: 255 },
    } }, body: { type: 'object', additionalProperties: false, required: ['cpf'], properties: {
      cpf: { type: 'string', minLength: 11, maxLength: 14, pattern: '^(?:\\d{11}|\\d{3}\\.\\d{3}\\.\\d{3}-\\d{2})$' },
    } } },
  }, async (request, reply) => {
    try {
      await service.linkMemberCpf((request as FastifyRequest & { lawSession: LawSession }).lawSession,
        request.params.subject, request.body.cpf);
      return reply.header('Cache-Control', 'no-store').code(204).send();
    } catch (error) {
      if (error instanceof AuthorizationDeniedError) return reply.code(403).send({ error: 'permission_denied' });
      if (error instanceof UnitMemberNotFoundError) return reply.code(404).send({ error: 'member_not_found' });
      if (error instanceof InvalidMemberCpfError) return reply.code(422).send({ error: 'invalid_cpf' });
      if (error instanceof MemberCpfAlreadyLinkedError) return reply.code(409).send({ error: 'cpf_already_linked' });
      throw error;
    }
  });

  app.post<{ Body: { displayName: string; baseRole: LawRole; permissions: LawPermission[] } }>('/authorization/profiles', {
    schema: { body: { type: 'object', additionalProperties: false, required: ['displayName', 'baseRole', 'permissions'], properties: {
      displayName: { type: 'string', minLength: 1, maxLength: 80 },
      baseRole: { type: 'string', enum: [...LAW_ROLES] },
      permissions: { type: 'array', uniqueItems: true, items: { type: 'string', enum: [...LAW_PERMISSIONS] } },
    } } },
  }, async (request, reply) => {
    try {
      const profileCode = await service.createRoleProfile((request as FastifyRequest & { lawSession: LawSession }).lawSession, request.body);
      return reply.code(201).header('Cache-Control', 'no-store').send({ profileCode });
    } catch (error) {
      if (error instanceof AuthorizationDeniedError) return reply.code(403).send({ error: 'permission_denied' });
      if (error instanceof InvalidRoleProfileError) return reply.code(422).send({ error: 'invalid_profile' });
      throw error;
    }
  });

  app.put<{ Params: { profileCode: string }; Body: { permissions: LawPermission[] } }>('/authorization/profiles/:profileCode', {
    schema: { params: { type: 'object', additionalProperties: false, required: ['profileCode'], properties: {
      profileCode: { type: 'string', minLength: 1, maxLength: 64, pattern: '^[a-z0-9-]+$' },
    } }, body: { type: 'object', additionalProperties: false, required: ['permissions'], properties: {
      permissions: { type: 'array', uniqueItems: true, items: { type: 'string', enum: [...LAW_PERMISSIONS] } },
    } } },
  }, async (request, reply) => {
    try {
      await service.updateRoleProfile((request as FastifyRequest & { lawSession: LawSession }).lawSession,
        request.params.profileCode, request.body.permissions);
      return reply.header('Cache-Control', 'no-store').code(204).send();
    } catch (error) {
      if (error instanceof AuthorizationDeniedError) return reply.code(403).send({ error: 'permission_denied' });
      if (error instanceof RoleProfileNotFoundError) return reply.code(404).send({ error: 'profile_not_found' });
      if (error instanceof InvalidRoleProfileError) return reply.code(422).send({ error: 'invalid_profile' });
      throw error;
    }
  });

  app.put<{ Params: { subject: string }; Body: { profileCodes: string[] } }>('/authorization/members/:subject/profiles', {
    schema: { params: { type: 'object', additionalProperties: false, required: ['subject'], properties: {
      subject: { type: 'string', minLength: 1, maxLength: 255 },
    } }, body: { type: 'object', additionalProperties: false, required: ['profileCodes'], properties: {
      profileCodes: { type: 'array', minItems: 1, maxItems: 8, uniqueItems: true,
        items: { type: 'string', minLength: 1, maxLength: 64, pattern: '^[a-z0-9-]+$' } },
    } } },
  }, async (request, reply) => {
    try {
      await service.setMemberProfiles((request as FastifyRequest & { lawSession: LawSession }).lawSession,
        request.params.subject, request.body.profileCodes);
      return reply.header('Cache-Control', 'no-store').code(204).send();
    } catch (error) {
      if (error instanceof AuthorizationDeniedError) return reply.code(403).send({ error: 'permission_denied' });
      if (error instanceof RoleProfileNotFoundError || error instanceof UnitMemberNotFoundError) return reply.code(404).send({ error: 'profile_or_member_not_found' });
      if (error instanceof LastAdministratorError) return reply.code(409).send({ error: 'last_administrator' });
      if (error instanceof ProfileLeavesManySectorsError) return reply.code(409).send({ error: 'profile_leaves_many_sectors', reason: error.sectors.join(', ') });
      if (error instanceof InvalidRoleProfileError) return reply.code(422).send({ error: 'invalid_profiles' });
      throw error;
    }
  });

  app.patch<{ Params: { subject: string }; Body: { profileCode: string } }>('/authorization/members/:subject/profile', {
    schema: { params: { type: 'object', additionalProperties: false, required: ['subject'], properties: {
      subject: { type: 'string', minLength: 1, maxLength: 255 },
    } }, body: { type: 'object', additionalProperties: false, required: ['profileCode'], properties: {
      profileCode: { type: 'string', minLength: 1, maxLength: 64, pattern: '^[a-z0-9-]+$' },
    } } },
  }, async (request, reply) => {
    try {
      await service.assignMemberProfile((request as FastifyRequest & { lawSession: LawSession }).lawSession,
        request.params.subject, request.body.profileCode);
      return reply.header('Cache-Control', 'no-store').code(204).send();
    } catch (error) {
      if (error instanceof AuthorizationDeniedError) return reply.code(403).send({ error: 'permission_denied' });
      if (error instanceof RoleProfileNotFoundError || error instanceof UnitMemberNotFoundError) return reply.code(404).send({ error: 'profile_or_member_not_found' });
      if (error instanceof LastAdministratorError) return reply.code(409).send({ error: 'last_administrator' });
      if (error instanceof ProfileLeavesManySectorsError) return reply.code(409).send({ error: 'profile_leaves_many_sectors', reason: error.sectors.join(', ') });
      throw error;
    }
  });

  app.patch<{ Params: { subject: string }; Body: { status: 'active' | 'suspended' } }>('/authorization/members/:subject/status', {
    schema: { params: { type: 'object', additionalProperties: false, required: ['subject'], properties: {
      subject: { type: 'string', minLength: 1, maxLength: 255 },
    } }, body: { type: 'object', additionalProperties: false, required: ['status'], properties: {
      status: { type: 'string', enum: ['active', 'suspended'] },
    } } },
  }, async (request, reply) => {
    try {
      await service.setMemberStatus((request as FastifyRequest & { lawSession: LawSession }).lawSession,
        request.params.subject, request.body.status);
      return reply.header('Cache-Control', 'no-store').code(204).send();
    } catch (error) {
      if (error instanceof AuthorizationDeniedError) return reply.code(403).send({ error: 'permission_denied' });
      if (error instanceof UnitMemberNotFoundError) return reply.code(404).send({ error: 'member_not_found' });
      if (error instanceof LastAdministratorError) return reply.code(409).send({ error: 'last_administrator' });
      throw error;
    }
  });

  app.post<{ Params: { processId: string }; Body: { includedSubject: string; validUntil?: string | null } }>('/processes/:processId/inclusions', {
    schema: { params: { type: 'object', additionalProperties: false, required: ['processId'], properties: {
      processId: { type: 'string', minLength: 1, maxLength: 64 },
    } }, body: { type: 'object', additionalProperties: false, required: ['includedSubject'], properties: {
      includedSubject: { type: 'string', minLength: 1, maxLength: 255 },
      validUntil: { anyOf: [{ type: 'string', format: 'date-time' }, { type: 'null' }] },
    } } },
  }, async (request, reply) => {
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    try {
      await service.grantProcessInclusion(session, request.params.processId, request.body.includedSubject, request.body.validUntil ?? null);
      return reply.code(204).send();
    } catch (error) {
      if (error instanceof AuthorizationDeniedError) return reply.code(403).send({ error: 'permission_denied' });
      if (error instanceof InvalidAssignmentError) return reply.code(422).send({ error: 'invalid_inclusion' });
      if (error instanceof ProcessInclusionTargetNotFoundError) return reply.code(404).send({ error: 'process_not_found' });
      throw error;
    }
  });

  app.get<{ Params: { processId: string } }>('/processes/:processId/inclusions', {
    schema: { params: { type: 'object', additionalProperties: false, required: ['processId'], properties: {
      processId: { type: 'string', minLength: 1, maxLength: 64 },
    } }, response: { 200: { type: 'array', items: { type: 'object', additionalProperties: false,
      required: ['includedSubject', 'validFrom', 'validUntil', 'grantedBySubject', 'revokedAt'], properties: {
        includedSubject: { type: 'string' }, validFrom: { type: 'string', format: 'date-time' },
        validUntil: { anyOf: [{ type: 'string', format: 'date-time' }, { type: 'null' }] },
        grantedBySubject: { type: 'string' }, revokedAt: { anyOf: [{ type: 'string', format: 'date-time' }, { type: 'null' }] },
      } } } } },
  }, async (request, reply) => {
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    try {
      reply.header('Cache-Control', 'no-store');
      return await service.listProcessInclusions(session, request.params.processId);
    } catch (error) {
      if (error instanceof AuthorizationDeniedError) return reply.code(403).send({ error: 'permission_denied' });
      if (error instanceof ProcessInclusionTargetNotFoundError) return reply.code(404).send({ error: 'process_not_found' });
      throw error;
    }
  });

  app.delete<{ Params: { processId: string; includedSubject: string } }>('/processes/:processId/inclusions/:includedSubject', {
    schema: { params: { type: 'object', additionalProperties: false, required: ['processId', 'includedSubject'], properties: {
      processId: { type: 'string', minLength: 1, maxLength: 64 }, includedSubject: { type: 'string', minLength: 1, maxLength: 255 },
    } } },
  }, async (request, reply) => {
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    try {
      await service.revokeProcessInclusion(session, request.params.processId, request.params.includedSubject);
      return reply.code(204).send();
    } catch (error) {
      if (error instanceof AuthorizationDeniedError) return reply.code(403).send({ error: 'permission_denied' });
      if (error instanceof ProcessInclusionTargetNotFoundError) return reply.code(404).send({ error: 'inclusion_not_found' });
      throw error;
    }
  });

  app.post<{ Body: { leadSubject: string; substituteSubject: string; validFrom: string; validUntil?: string | null; absenceId?: string } }>('/authorization/substitutes', {
    schema: { body: { type: 'object', additionalProperties: false, required: ['leadSubject', 'substituteSubject', 'validFrom'], properties: {
      leadSubject: { type: 'string', minLength: 1, maxLength: 255 }, substituteSubject: { type: 'string', minLength: 1, maxLength: 255 },
      validFrom: { type: 'string', format: 'date-time' }, validUntil: { anyOf: [{ type: 'string', format: 'date-time' }, { type: 'null' }] },
      absenceId: { type: 'string', format: 'uuid' },
    } } },
  }, async (request, reply) => {
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    try {
      await service.assignSubstitute(session, request.body.leadSubject, request.body.substituteSubject, request.body.validFrom, request.body.validUntil ?? null, request.body.absenceId ?? null);
      return reply.code(204).send();
    } catch (error) {
      if (error instanceof AuthorizationDeniedError) return reply.code(403).send({ error: 'permission_denied' });
      if (error instanceof UnitPolicyDeniedError) return reply.code(403).send({ error: 'unit_policy_denied' });
      if (error instanceof InvalidAssignmentError) return reply.code(422).send({ error: 'invalid_substitute' });
      throw error;
    }
  });

  app.get('/authorization/substitutes', async (request, reply) => {
    try {
      reply.header('Cache-Control', 'no-store');
      return await service.listSubstitutes((request as FastifyRequest & { lawSession: LawSession }).lawSession);
    } catch (error) {
      if (error instanceof AuthorizationDeniedError) return reply.code(403).send({ error: 'permission_denied' });
      throw error;
    }
  });

  app.delete<{ Params: { leadSubject: string } }>('/authorization/substitutes/:leadSubject', {
    schema: { params: { type: 'object', additionalProperties: false, required: ['leadSubject'], properties: {
      leadSubject: { type: 'string', minLength: 1, maxLength: 255 },
    } } },
  }, async (request, reply) => {
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    try {
      await service.endSubstitute(session, request.params.leadSubject);
      return reply.code(204).send();
    } catch (error) {
      if (error instanceof AuthorizationDeniedError) return reply.code(403).send({ error: 'permission_denied' });
      if (error instanceof SubstituteNotFoundError) return reply.code(404).send({ error: 'substitute_not_found' });
      throw error;
    }
  });

  app.patch<{ Params: { workItemId: string }; Body: { assigneeSubject: string; confirm: boolean } }>('/work-items/:workItemId/assignment', {
    schema: { params: { type: 'object', required: ['workItemId'], properties: { workItemId: { type: 'string', minLength: 1, maxLength: 64 } } },
      body: { type: 'object', additionalProperties: false, required: ['assigneeSubject', 'confirm'], properties: {
        assigneeSubject: { type: 'string', minLength: 1, maxLength: 255 }, confirm: { type: 'boolean' },
      } } },
  }, async (request, reply) => {
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    try {
      await service.changeWorkAssignment(session, request.params.workItemId, request.body.assigneeSubject, request.body.confirm);
      return reply.code(204).send();
    } catch (error) {
      if (error instanceof AuthorizationDeniedError) return reply.code(403).send({ error: 'permission_denied' });
      if (error instanceof UnitPolicyDeniedError) return reply.code(403).send({ error: 'unit_policy_denied' });
      if (error instanceof InvalidAssignmentError) return reply.code(422).send({ error: 'invalid_assignee' });
      if (error instanceof WorkItemNotFoundError) return reply.code(404).send({ error: 'work_item_not_found' });
      if (error instanceof WorkItemClosedError) return reply.code(409).send({ error: 'work_item_closed' });
      throw error;
    }
  });
}
