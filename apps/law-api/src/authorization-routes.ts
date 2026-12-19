/** Rotas HTTP de autorização, perfis e membros da unidade, separadas do serviço (REI-777). */
import type { Pool } from 'mysql2/promise';
import type { FastifyInstance } from 'fastify';
import { lawSystemSummarySchema } from '@fokus/contracts';
import { AuthorizationDeniedError, UnitPolicyDeniedError, InvalidAssignmentError, WorkItemNotFoundError, WorkItemClosedError, ProcessInclusionTargetNotFoundError, InvalidRoleProfileError, RoleProfileNotFoundError, UnitMemberNotFoundError, ActiveProfileUnavailableError, LastAdministratorError, InvalidMemberCpfError, MemberCpfAlreadyLinkedError, InvalidSectorPermissionsError, SectorScopeNotFoundError } from './authorization-errors.js';
import { ProfileLeavesManySectorsError } from './profile-sectors.js';
import { registerDomainErrors, type DomainErrorMapping } from './http-errors.js';
import { lawSessionOf, registerPermissionGate } from './permission-gate.js';
import { AuthorizationService, LAW_PERMISSIONS, LAW_ROLES, SubstituteNotFoundError, type LawPermission, type LawRole } from './authorization.js';

/**
 * Erros do serviço de autorização, que outros módulos também lançam (atribuição, inclusão em processo, política da unidade).
 * `InvalidAssignmentError` fica fora: cada rota diz o que era inválido (responsável, inclusão ou substituto).
 */
export const authorizationErrors: readonly DomainErrorMapping[] = [
  [AuthorizationDeniedError, 403, 'permission_denied'],
  [UnitPolicyDeniedError, 403, 'unit_policy_denied'],
  [ActiveProfileUnavailableError, 422, 'profile_not_available'],
  [UnitMemberNotFoundError, 404, 'member_not_found'],
  [InvalidMemberCpfError, 422, 'invalid_cpf'],
  [MemberCpfAlreadyLinkedError, 409, 'cpf_already_linked'],
  [InvalidRoleProfileError, 422, 'invalid_profile'],
  [RoleProfileNotFoundError, 404, 'profile_not_found'],
  [InvalidSectorPermissionsError, 422, 'invalid_sector_permissions'],
  [SectorScopeNotFoundError, 404, 'sector_not_found'],
  [LastAdministratorError, 409, 'last_administrator'],
  [ProfileLeavesManySectorsError, (error) => ({ statusCode: 409, body: { error: 'profile_leaves_many_sectors', reason: (error as ProfileLeavesManySectorsError).sectors.join(', ') } })],
  [ProcessInclusionTargetNotFoundError, 404, 'process_not_found'],
  [SubstituteNotFoundError, 404, 'substitute_not_found'],
  [WorkItemNotFoundError, 404, 'work_item_not_found'],
  [WorkItemClosedError, 409, 'work_item_closed'],
];

const subjectParams = { type: 'object', additionalProperties: false, required: ['subject'], properties: {
  subject: { type: 'string', minLength: 1, maxLength: 255 },
} } as const;
const processParams = { type: 'object', additionalProperties: false, required: ['processId'], properties: {
  processId: { type: 'string', minLength: 1, maxLength: 64 },
} } as const;
/** Perfil ou membro ausentes respondem juntos: a tela de Usuários muda os dois na mesma ação. */
const profileOrMember: readonly DomainErrorMapping[] = [
  [RoleProfileNotFoundError, 404, 'profile_or_member_not_found'],
  [UnitMemberNotFoundError, 404, 'profile_or_member_not_found'],
];

export function registerAuthorization(app: FastifyInstance, pool: Pool, cpfIdentitySecret: string): void {
  const service = new AuthorizationService(pool, cpfIdentitySecret);
  app.decorate('authorizationService', service);
  registerPermissionGate(app);
  registerDomainErrors(app, authorizationErrors);

  // As rotas abaixo delegam a permissão ao próprio serviço (`AuthorizationDeniedError` vira 403); por isso `permission: 'session'`.
  app.get('/auth/authorization', { config: { permission: 'session' } }, async (request, reply) => {
    const snapshot = await service.resolve(lawSessionOf(request));
    if (!snapshot) return reply.code(403).send({ error: 'profile_unavailable' });
    return snapshot;
  });

  app.put<{ Body: { profileCode: string | null } }>('/authorization/active-profile', {
    schema: { body: { type: 'object', additionalProperties: false, required: ['profileCode'], properties: {
      profileCode: { type: ['string', 'null'], minLength: 1, maxLength: 64 },
    } } },
    config: { permission: 'session' },
  }, async (request) => service.setActiveProfile(lawSessionOf(request), request.body.profileCode));

  app.get('/authorization/profiles', { config: { permission: 'session' } }, async (request) => service.listRoleProfiles(lawSessionOf(request)));

  app.get('/authorization/members', { config: { permission: 'session' } }, async (request) => service.listUnitMembers(lawSessionOf(request)));

  app.get('/authorization/summary', {
    schema: { response: { 200: lawSystemSummarySchema, 403: { type: 'object', additionalProperties: false, required: ['error'], properties: { error: { type: 'string' } } } } },
    config: { permission: 'session' },
  }, async (request) => service.summary(lawSessionOf(request)));

  app.get('/authorization/audit', { config: { permission: 'session' } }, async (request) => service.listProfileAudit(lawSessionOf(request)));

  // Concessões e restrições por setor (REI-838): valem só no setor indicado. O serviço exige o administrador.
  app.get<{ Params: { subject: string } }>('/authorization/members/:subject/sector-permissions', {
    schema: { params: subjectParams }, config: { permission: 'session' },
  }, async (request) => service.listMemberSectorPermissions(lawSessionOf(request), request.params.subject));

  app.put<{ Params: { subject: string; spaceId: string; sectorId: string }; Body: { overrides: Array<{ permission: LawPermission; effect: 'grant' | 'deny' }> } }>(
    '/authorization/members/:subject/sector-permissions/:spaceId/:sectorId', {
      schema: {
        params: { type: 'object', additionalProperties: false, required: ['subject', 'spaceId', 'sectorId'], properties: {
          subject: { type: 'string', minLength: 1, maxLength: 255 },
          spaceId: { type: 'string', minLength: 1, maxLength: 64 },
          sectorId: { type: 'string', minLength: 1, maxLength: 36 },
        } },
        body: { type: 'object', additionalProperties: false, required: ['overrides'], properties: {
          overrides: { type: 'array', maxItems: LAW_PERMISSIONS.length, items: { type: 'object', additionalProperties: false,
            required: ['permission', 'effect'], properties: {
              permission: { type: 'string', enum: [...LAW_PERMISSIONS] },
              effect: { type: 'string', enum: ['grant', 'deny'] },
            } } },
        } },
      },
      config: { permission: 'session' },
    }, async (request, reply) => {
      await service.setMemberSectorPermissions(lawSessionOf(request), request.params.subject, request.params.spaceId,
        request.params.sectorId, request.body.overrides);
      return reply.code(204).send();
    });

  app.put<{ Params: { subject: string }; Body: { cpf: string } }>('/authorization/members/:subject/identity', {
    schema: { params: subjectParams, body: { type: 'object', additionalProperties: false, required: ['cpf'], properties: {
      cpf: { type: 'string', minLength: 11, maxLength: 14, pattern: '^(?:\\d{11}|\\d{3}\\.\\d{3}\\.\\d{3}-\\d{2})$' },
    } } },
    config: { permission: 'session' },
  }, async (request, reply) => {
    await service.linkMemberCpf(lawSessionOf(request), request.params.subject, request.body.cpf);
    return reply.code(204).send();
  });

  app.post<{ Body: { displayName: string; baseRole: LawRole; permissions: LawPermission[] } }>('/authorization/profiles', {
    schema: { body: { type: 'object', additionalProperties: false, required: ['displayName', 'baseRole', 'permissions'], properties: {
      displayName: { type: 'string', minLength: 1, maxLength: 80 },
      baseRole: { type: 'string', enum: [...LAW_ROLES] },
      permissions: { type: 'array', uniqueItems: true, items: { type: 'string', enum: [...LAW_PERMISSIONS] } },
    } } },
    config: { permission: 'session' },
  }, async (request, reply) => {
    const profileCode = await service.createRoleProfile(lawSessionOf(request), request.body);
    return reply.code(201).send({ profileCode });
  });

  app.put<{ Params: { profileCode: string }; Body: { permissions: LawPermission[] } }>('/authorization/profiles/:profileCode', {
    schema: { params: { type: 'object', additionalProperties: false, required: ['profileCode'], properties: {
      profileCode: { type: 'string', minLength: 1, maxLength: 64, pattern: '^[a-z0-9-]+$' },
    } }, body: { type: 'object', additionalProperties: false, required: ['permissions'], properties: {
      permissions: { type: 'array', uniqueItems: true, items: { type: 'string', enum: [...LAW_PERMISSIONS] } },
    } } },
    config: { permission: 'session' },
  }, async (request, reply) => {
    await service.updateRoleProfile(lawSessionOf(request), request.params.profileCode, request.body.permissions);
    return reply.code(204).send();
  });

  app.put<{ Params: { subject: string }; Body: { profileCodes: string[] } }>('/authorization/members/:subject/profiles', {
    schema: { params: subjectParams, body: { type: 'object', additionalProperties: false, required: ['profileCodes'], properties: {
      profileCodes: { type: 'array', minItems: 1, maxItems: 8, uniqueItems: true,
        items: { type: 'string', minLength: 1, maxLength: 64, pattern: '^[a-z0-9-]+$' } },
    } } },
    config: { permission: 'session', errors: [...profileOrMember, [InvalidRoleProfileError, 422, 'invalid_profiles']] },
  }, async (request, reply) => {
    await service.setMemberProfiles(lawSessionOf(request), request.params.subject, request.body.profileCodes);
    return reply.code(204).send();
  });

  app.patch<{ Params: { subject: string }; Body: { profileCode: string } }>('/authorization/members/:subject/profile', {
    schema: { params: subjectParams, body: { type: 'object', additionalProperties: false, required: ['profileCode'], properties: {
      profileCode: { type: 'string', minLength: 1, maxLength: 64, pattern: '^[a-z0-9-]+$' },
    } } },
    config: { permission: 'session', errors: profileOrMember },
  }, async (request, reply) => {
    await service.assignMemberProfile(lawSessionOf(request), request.params.subject, request.body.profileCode);
    return reply.code(204).send();
  });

  app.patch<{ Params: { subject: string }; Body: { status: 'active' | 'suspended' } }>('/authorization/members/:subject/status', {
    schema: { params: subjectParams, body: { type: 'object', additionalProperties: false, required: ['status'], properties: {
      status: { type: 'string', enum: ['active', 'suspended'] },
    } } },
    config: { permission: 'session' },
  }, async (request, reply) => {
    await service.setMemberStatus(lawSessionOf(request), request.params.subject, request.body.status);
    return reply.code(204).send();
  });

  app.post<{ Params: { processId: string }; Body: { includedSubject: string; validUntil?: string | null } }>('/processes/:processId/inclusions', {
    schema: { params: processParams, body: { type: 'object', additionalProperties: false, required: ['includedSubject'], properties: {
      includedSubject: { type: 'string', minLength: 1, maxLength: 255 },
      validUntil: { anyOf: [{ type: 'string', format: 'date-time' }, { type: 'null' }] },
    } } },
    config: { permission: 'session', errors: [[InvalidAssignmentError, 422, 'invalid_inclusion']] },
  }, async (request, reply) => {
    await service.grantProcessInclusion(lawSessionOf(request), request.params.processId, request.body.includedSubject, request.body.validUntil ?? null);
    return reply.code(204).send();
  });

  app.get<{ Params: { processId: string } }>('/processes/:processId/inclusions', {
    schema: { params: processParams, response: { 200: { type: 'array', items: { type: 'object', additionalProperties: false,
      required: ['includedSubject', 'validFrom', 'validUntil', 'grantedBySubject', 'revokedAt'], properties: {
        includedSubject: { type: 'string' }, validFrom: { type: 'string', format: 'date-time' },
        validUntil: { anyOf: [{ type: 'string', format: 'date-time' }, { type: 'null' }] },
        grantedBySubject: { type: 'string' }, revokedAt: { anyOf: [{ type: 'string', format: 'date-time' }, { type: 'null' }] },
      } } } } },
    config: { permission: 'session' },
  }, async (request) => service.listProcessInclusions(lawSessionOf(request), request.params.processId));

  app.delete<{ Params: { processId: string; includedSubject: string } }>('/processes/:processId/inclusions/:includedSubject', {
    schema: { params: { type: 'object', additionalProperties: false, required: ['processId', 'includedSubject'], properties: {
      processId: { type: 'string', minLength: 1, maxLength: 64 }, includedSubject: { type: 'string', minLength: 1, maxLength: 255 },
    } } },
    config: { permission: 'session', errors: [[ProcessInclusionTargetNotFoundError, 404, 'inclusion_not_found']] },
  }, async (request, reply) => {
    await service.revokeProcessInclusion(lawSessionOf(request), request.params.processId, request.params.includedSubject);
    return reply.code(204).send();
  });

  app.post<{ Body: { leadSubject: string; substituteSubject: string; validFrom: string; validUntil?: string | null; absenceId?: string } }>('/authorization/substitutes', {
    schema: { body: { type: 'object', additionalProperties: false, required: ['leadSubject', 'substituteSubject', 'validFrom'], properties: {
      leadSubject: { type: 'string', minLength: 1, maxLength: 255 }, substituteSubject: { type: 'string', minLength: 1, maxLength: 255 },
      validFrom: { type: 'string', format: 'date-time' }, validUntil: { anyOf: [{ type: 'string', format: 'date-time' }, { type: 'null' }] },
      absenceId: { type: 'string', format: 'uuid' },
    } } },
    config: { permission: 'session', errors: [[InvalidAssignmentError, 422, 'invalid_substitute']] },
  }, async (request, reply) => {
    await service.assignSubstitute(lawSessionOf(request), request.body.leadSubject, request.body.substituteSubject, request.body.validFrom, request.body.validUntil ?? null, request.body.absenceId ?? null);
    return reply.code(204).send();
  });

  app.get('/authorization/substitutes', { config: { permission: 'session' } }, async (request) => service.listSubstitutes(lawSessionOf(request)));

  app.delete<{ Params: { leadSubject: string } }>('/authorization/substitutes/:leadSubject', {
    schema: { params: { type: 'object', additionalProperties: false, required: ['leadSubject'], properties: {
      leadSubject: { type: 'string', minLength: 1, maxLength: 255 },
    } } },
    config: { permission: 'session' },
  }, async (request, reply) => {
    await service.endSubstitute(lawSessionOf(request), request.params.leadSubject);
    return reply.code(204).send();
  });

  app.patch<{ Params: { workItemId: string }; Body: { assigneeSubject: string; confirm: boolean } }>('/work-items/:workItemId/assignment', {
    schema: { params: { type: 'object', required: ['workItemId'], properties: { workItemId: { type: 'string', minLength: 1, maxLength: 64 } } },
      body: { type: 'object', additionalProperties: false, required: ['assigneeSubject', 'confirm'], properties: {
        assigneeSubject: { type: 'string', minLength: 1, maxLength: 255 }, confirm: { type: 'boolean' },
      } } },
    config: { permission: 'session', errors: [[InvalidAssignmentError, 422, 'invalid_assignee']] },
  }, async (request, reply) => {
    await service.changeWorkAssignment(lawSessionOf(request), request.params.workItemId, request.body.assigneeSubject, request.body.confirm);
    return reply.code(204).send();
  });
}
