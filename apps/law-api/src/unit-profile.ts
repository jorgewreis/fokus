import type { FastifyInstance } from 'fastify';
import type { Pool } from 'mysql2/promise';
import { AuthorizationDeniedError } from './authorization.js';
import { recordAudit } from './audit-log.js';
import { registerDomainErrors, type DomainErrorMapping } from './http-errors.js';
import { lawContext } from './permission-gate.js';
import { CloudRefusalError, CloudUnavailableError, postToCloud, type CloudServiceConfig } from './unit-invitations.js';
import { readUnitSummary, type UnitSummary } from './unit-summary.js';

/**
 * Edição dos dados institucionais da unidade pelo Law. O Cloud continua dono do dado: o Law pede a mudança pela credencial de
 * serviço, o Cloud confere quem pediu, grava e devolve o resumo atualizado. Nada é gravado aqui além da auditoria.
 */
const PROFILE_PATH = '/api/internal/law/units/profile';

/** Campo do Law, campo do Cloud e tamanho máximo, igual nos dois lados (LawUnitInstitution). */
const FIELDS = {
  publicName: ['public_name', 160], court: ['court_name', 160], comarca: ['comarca', 120], division: ['court_division', 160],
  cnjOrganCode: ['cnj_organ_code', 16], address: ['address', 300], city: ['city', 120], contact: ['contact', 200], email: ['institutional_email', 200],
} as const satisfies Partial<Record<keyof UnitSummary['unit'], readonly [string, number]>>;
type ProfileField = keyof typeof FIELDS;
export type UnitProfileInput = Partial<Record<ProfileField, string | null>>;

export class UnitProfileUnavailableError extends Error {}

const errors: readonly DomainErrorMapping[] = [
  [UnitProfileUnavailableError, 503, 'unit_profile_unavailable'],
  [CloudRefusalError, (error) => {
    const { status, detail } = error as CloudRefusalError;
    return { statusCode: [403, 404, 422].includes(status) ? status : 409, body: { error: 'cloud_refused', reason: detail } };
  }],
  [CloudUnavailableError, 502, 'cloud_unavailable'],
];

const body = {
  type: 'object', additionalProperties: false, minProperties: 1,
  properties: Object.fromEntries(Object.entries(FIELDS).map(([field, [, maxLength]]) => [field, { anyOf: [{ type: 'string', maxLength }, { type: 'null' }] }])),
};

export function registerUnitProfileRoutes(app: FastifyInstance, pool: Pool, portalUrl: string | null, cloud: CloudServiceConfig | null,
  dependencies: { fetch?: typeof fetch; now?: () => Date } = {}): void {
  registerDomainErrors(app, errors);
  app.put<{ Body: UnitProfileInput }>('/unit/profile', { schema: { body }, config: { permission: 'unit.policies.manage' } }, async (request, reply) => {
    const { session } = lawContext(request);
    if (session.support) throw new AuthorizationDeniedError();
    if (!cloud) throw new UnitProfileUnavailableError();
    const input = Object.entries(request.body) as Array<[ProfileField, string | null]>;
    // Campo desconhecido é descartado na entrada; sem nenhum conhecido, não há o que pedir.
    if (!input.length) return reply.code(422).send({ error: 'invalid_request' });
    const before = (await readUnitSummary(pool, session.tenant, portalUrl)).unit;
    const response = await postToCloud(cloud, PROFILE_PATH, {
      actor_subject: session.subject, organization_id: session.tenant.organizationId, unit_id: session.tenant.unitId,
      ...Object.fromEntries(input.map(([field, value]) => [FIELDS[field][0], value?.trim() || null])),
    }, dependencies);
    if (response.status !== 200) throw new CloudUnavailableError();
    const { projected } = await response.json().catch(() => ({})) as { projected?: unknown };
    await recordAudit(pool, session, { action: 'unit.profile.updated', resourceType: 'unit', resourceId: session.tenant.unitId,
      before: Object.fromEntries(input.map(([field]) => [field, before?.[field] ?? null])),
      after: Object.fromEntries(input.map(([field, value]) => [field, value?.trim() || null])) });
    // Sem a devolução do resumo, o dado está salvo no Cloud e chega aqui na conferência diária.
    return { ...await readUnitSummary(pool, session.tenant, portalUrl), subscription: undefined, pending: projected !== true };
  });
}
