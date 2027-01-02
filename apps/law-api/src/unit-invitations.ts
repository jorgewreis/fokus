import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import type { FastifyInstance } from 'fastify';
import type { LawSession } from '@fokus/auth';
import { isValidCpf } from '@fokus/auth';
import { AuthorizationDeniedError, hasLawPermission, type AuthorizationSnapshot } from './authorization.js';
import { registerDomainErrors, type DomainErrorMapping } from './http-errors.js';
import { lawSessionOf } from './permission-gate.js';
import { recordAudit } from './audit-log.js';
import { emit } from './domain-events.js';

/**
 * Convite e cadastro de pessoas pelo Law (REI-727). O Law não guarda conta, CPF nem senha: ele pede ao Fokus Cloud,
 * por uma credencial de serviço, e informa quem está pedindo. O Cloud refaz a autorização dessa pessoa, cria a conta
 * pendente e envia o e-mail (link para criar a senha, 1 dia de validade; o 2FA é configurado no primeiro acesso).
 */

/** Perfis que o convite pode atribuir, e o código de cada um no Cloud (inverso da projeção de lotação). */
export const INVITABLE_ROLES = { administrator: 'unit_admin', lead: 'chief_clerk', server: 'operator' } as const;
export type InvitableRole = keyof typeof INVITABLE_ROLES;

export const INVITATION_VALIDITY_HOURS = 24;
const CLOUD_TIMEOUT_MS = 8000;
const REGISTER_PATH = '/api/internal/law/people/registrations';
const INVITE_PATH = '/api/internal/law/people/invitations';

export type CloudServiceConfig = { baseUrl: string; secret: string };

export class InvitationsUnavailableError extends Error {}
export class InvalidInvitationError extends Error {}
/** Resposta do Cloud que a pessoa precisa ler (conflito, conta inexistente, falta de permissão no Cloud). */
export class CloudRefusalError extends Error {
  constructor(readonly status: number, readonly detail: string) { super('cloud_refused'); }
}
export class CloudUnavailableError extends Error {}

/**
 * Erros do convite traduzidos pelo handler central (http-errors.ts). `AuthorizationDeniedError`, lançado pelo serviço quando
 * falta `members.invite`, já é 403 permission_denied na tabela de autorização. A recusa do Cloud repassa 403 e 404; o resto vira 409.
 */
export const unitInvitationErrors: readonly DomainErrorMapping[] = [
  [InvitationsUnavailableError, 503, 'invitations_unavailable'],
  [InvalidInvitationError, 422, 'invalid_request'],
  [CloudRefusalError, (error) => {
    const { status, detail } = error as CloudRefusalError;
    return { statusCode: [403, 404].includes(status) ? status : 409, body: { error: 'cloud_refused', reason: detail } };
  }],
  [CloudUnavailableError, 502, 'cloud_unavailable'],
];

export type InvitationView = {
  invitationId: string;
  kind: 'invite' | 'register';
  displayName: string | null;
  emailMasked: string;
  roleCode: string;
  invitedBySubject: string;
  createdAt: string;
  expiresAt: string;
  state: 'pending' | 'expired';
};

const EMAIL_PATTERN = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;

export function maskEmail(email: string): string {
  const [local = '', domain = ''] = email.trim().toLowerCase().split('@');
  return `${local.slice(0, 1)}***@${domain}`;
}

/** Assinatura HMAC-SHA256 do pedido, igual à conferida pelo Cloud (VerifyLawServiceSignature). */
export function serviceSignature(secret: string, timestamp: string, nonce: string, method: string, path: string, body: string): string {
  const bodyHash = createHash('sha256').update(body).digest('hex');
  return createHmac('sha256', secret).update([timestamp, nonce, method.toUpperCase(), path, bodyHash].join('\n')).digest('hex');
}

export function parseCloudServiceConfig(env: NodeJS.ProcessEnv, allowLoopbackHttp: boolean): CloudServiceConfig | null {
  const secret = env.LAW_SERVICE_SECRET;
  const url = env.LAW_CLOUD_SERVICE_URL;
  if (!secret && !url) return null;
  if (!secret || !url) throw new Error('LAW_SERVICE_SECRET e LAW_CLOUD_SERVICE_URL devem ser configurados juntos.');
  if (Buffer.byteLength(secret) < 32) throw new Error('LAW_SERVICE_SECRET deve conter ao menos 32 bytes.');
  const parsed = new URL(url);
  const loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(parsed.hostname);
  if (parsed.protocol !== 'https:' && !(allowLoopbackHttp && loopback && parsed.protocol === 'http:')) {
    throw new Error('LAW_CLOUD_SERVICE_URL deve usar HTTPS.');
  }
  if (parsed.pathname !== '/' || parsed.search || parsed.hash || parsed.username) {
    throw new Error('LAW_CLOUD_SERVICE_URL deve ser apenas a origem do Fokus Cloud, sem caminho.');
  }
  return { baseUrl: parsed.origin, secret };
}

/** Envio assinado ao Cloud. Devolve a resposta como veio, e falha de rede sobe para quem chama. */
export function fetchCloud(cloud: CloudServiceConfig, path: string, payload: Readonly<Record<string, string | number | null>>, signal: AbortSignal,
  dependencies: { fetch?: typeof fetch; now?: () => Date } = {}): Promise<Response> {
  const body = JSON.stringify(payload);
  const timestamp = String((dependencies.now ?? (() => new Date()))().getTime());
  const nonce = randomBytes(18).toString('base64url');
  return (dependencies.fetch ?? fetch)(`${cloud.baseUrl}${path}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json', accept: 'application/json',
      'x-fokus-timestamp': timestamp, 'x-fokus-nonce': nonce,
      'x-fokus-signature': serviceSignature(cloud.secret, timestamp, nonce, 'POST', path, body),
    },
    body, redirect: 'error', signal,
  });
}

/** Pedido assinado ao Cloud. A recusa com motivo vira `CloudRefusalError`; quem chama confere o status de sucesso. */
export async function postToCloud(cloud: CloudServiceConfig, path: string, payload: Readonly<Record<string, string | number | null>>,
  dependencies: { fetch?: typeof fetch; now?: () => Date; timeoutMs?: number } = {}): Promise<Response> {
  let response: Response;
  try {
    response = await fetchCloud(cloud, path, payload, AbortSignal.timeout(dependencies.timeoutMs ?? CLOUD_TIMEOUT_MS), dependencies);
  } catch {
    // Sem nova tentativa: repetir poderia duplicar o pedido. A pessoa vê o erro e decide.
    throw new CloudUnavailableError();
  }
  if ([403, 404, 409, 422].includes(response.status)) {
    const data = await response.json().catch(() => null) as { message?: unknown } | null;
    throw new CloudRefusalError(response.status, typeof data?.message === 'string' ? data.message.slice(0, 240) : 'O Fokus Cloud recusou o pedido.');
  }
  return response;
}

type CloudResult = { subject: string };

export class UnitInvitationService {
  constructor(
    private readonly pool: Pool,
    private readonly authorize: (session: LawSession) => Promise<AuthorizationSnapshot | null>,
    private readonly cloud: CloudServiceConfig | null,
    private readonly dependencies: { fetch?: typeof fetch; now?: () => Date } = {},
  ) {}

  get available(): boolean { return this.cloud !== null; }

  private async requireInviter(session: LawSession): Promise<AuthorizationSnapshot> {
    const actor = await this.authorize(session);
    if (!actor || !hasLawPermission(actor, 'members.invite')) throw new AuthorizationDeniedError();
    return actor;
  }

  private assertRoleAllowed(actor: AuthorizationSnapshot, role: unknown): InvitableRole {
    if (typeof role !== 'string' || !(role in INVITABLE_ROLES)) throw new InvalidInvitationError();
    // Só o administrador entrega o perfil de administrador; o Cloud confere de novo.
    if (role === 'administrator' && !actor.roles.includes('administrator')) throw new AuthorizationDeniedError();
    return role as InvitableRole;
  }

  async list(session: LawSession): Promise<{ available: boolean; items: InvitationView[] }> {
    await this.requireInviter(session);
    const [rows] = await this.pool.execute<Array<RowDataPacket & {
      invitationId: string; kind: 'invite' | 'register'; displayName: string | null; emailMasked: string; roleCode: string;
      invitedBySubject: string; createdAt: Date | string; expiresAt: Date | string;
    }>>(`SELECT i.invitation_id AS invitationId, i.kind, i.display_name AS displayName, i.email_masked AS emailMasked,
        i.role_code AS roleCode, i.invited_by_subject AS invitedBySubject, i.created_at AS createdAt, i.expires_at AS expiresAt
      FROM law_unit_invitations i
      WHERE i.organization_id = ? AND i.unit_id = ?
        AND NOT EXISTS (SELECT 1 FROM law_user_unit_assignments a WHERE a.issuer = i.invited_issuer AND a.subject = i.invited_subject
          AND a.organization_id = i.organization_id AND a.unit_id = i.unit_id AND a.status = 'active')
      ORDER BY i.created_at DESC LIMIT 50`, [session.tenant.organizationId, session.tenant.unitId]);
    const now = (this.dependencies.now ?? (() => new Date()))().getTime();
    const iso = (value: Date | string) => (value instanceof Date ? value : new Date(value)).toISOString();
    return {
      available: this.available,
      items: rows.map((row) => ({
        invitationId: row.invitationId, kind: row.kind, displayName: row.displayName, emailMasked: row.emailMasked,
        roleCode: row.roleCode, invitedBySubject: row.invitedBySubject, createdAt: iso(row.createdAt), expiresAt: iso(row.expiresAt),
        state: new Date(row.expiresAt).getTime() < now ? 'expired' as const : 'pending' as const,
      })),
    };
  }

  /** Convida uma pessoa que já tem conta no Fokus Cloud: só e-mail e perfil. */
  async invite(session: LawSession, input: { email: unknown; role: unknown }): Promise<{ expiresInHours: number }> {
    const actor = await this.requireInviter(session);
    const role = this.assertRoleAllowed(actor, input.role);
    const email = this.parseEmail(input.email);
    return this.send(session, 'invite', INVITE_PATH, { email, role_code: INVITABLE_ROLES[role] }, { email, role, name: null });
  }

  /** Cadastra uma pessoa nova: nome, CPF, e-mail e perfil. O CPF só atravessa esta chamada; não é guardado nem registrado. */
  async register(session: LawSession, input: { name: unknown; cpf: unknown; email: unknown; role: unknown }): Promise<{ expiresInHours: number }> {
    const actor = await this.requireInviter(session);
    const role = this.assertRoleAllowed(actor, input.role);
    const email = this.parseEmail(input.email);
    const name = typeof input.name === 'string' ? input.name.replace(/\s+/g, ' ').trim() : '';
    const cpf = typeof input.cpf === 'string' ? input.cpf.replace(/\D/g, '') : '';
    if (name.length < 3 || name.length > 255 || !isValidCpf(cpf)) throw new InvalidInvitationError();
    return this.send(session, 'register', REGISTER_PATH, { name, cpf, email, role_code: INVITABLE_ROLES[role] }, { email, role, name });
  }

  private parseEmail(value: unknown): string {
    const email = typeof value === 'string' ? value.trim().toLowerCase() : '';
    if (email.length > 255 || !EMAIL_PATTERN.test(email)) throw new InvalidInvitationError();
    return email;
  }

  private async send(
    session: LawSession, kind: 'invite' | 'register', path: string, payload: Record<string, string>,
    audit: { email: string; role: InvitableRole; name: string | null },
  ): Promise<{ expiresInHours: number }> {
    if (!this.cloud) throw new InvitationsUnavailableError();
    let result: CloudResult;
    try {
      result = await this.callCloud(this.cloud, path, {
        actor_subject: session.subject, organization_id: session.tenant.organizationId, unit_id: session.tenant.unitId, ...payload,
      });
    } catch (error) {
      const reason = error instanceof CloudRefusalError ? `cloud_${error.status}` : 'cloud_unavailable';
      await this.recordEvent(session, `authorization.member.${kind === 'invite' ? 'invite' : 'register'}.failed`, randomUUID(),
        { kind, emailMasked: maskEmail(audit.email), role: audit.role, reason });
      throw error;
    }
    const invitationId = randomUUID();
    const now = (this.dependencies.now ?? (() => new Date()))();
    const expiresAt = new Date(now.getTime() + INVITATION_VALIDITY_HOURS * 3600_000);
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      await connection.execute(`INSERT INTO law_unit_invitations
        (invitation_id, organization_id, unit_id, kind, invited_issuer, invited_subject, email_masked, display_name, role_code, invited_by_subject, expires_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [invitationId, session.tenant.organizationId, session.tenant.unitId, kind, session.issuer,
        result.subject, maskEmail(audit.email), audit.name, audit.role, session.subject, expiresAt]);
      await this.insertEvent(connection, session, `authorization.member.${kind === 'invite' ? 'invited' : 'registered'}`, invitationId,
        { kind, emailMasked: maskEmail(audit.email), role: audit.role, target: result.subject });
      // Os administradores da unidade ficam sabendo de cada convite (REI-840). O título não leva o endereço.
      await emit(connection, { type: 'invite', ...session.tenant, recipients: 'unit_administrators', link: '/sistema',
        title: kind === 'invite' ? 'Um novo convite para a unidade foi enviado.' : 'Uma nova pessoa foi cadastrada na unidade.',
        dedupeKey: `invite:${invitationId}` });
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally { connection.release(); }
    return { expiresInHours: INVITATION_VALIDITY_HOURS };
  }

  private async callCloud(cloud: CloudServiceConfig, path: string, payload: Record<string, string>): Promise<CloudResult> {
    const response = await postToCloud(cloud, path, payload, this.dependencies);
    if (response.status !== 201) throw new CloudUnavailableError();
    const data = await response.json().catch(() => null) as { subject?: unknown } | null;
    if (!data || typeof data.subject !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(data.subject)) throw new CloudUnavailableError();
    return { subject: data.subject };
  }

  private async recordEvent(session: LawSession, action: string, resourceId: string, data: Record<string, unknown>): Promise<void> {
    const connection = await this.pool.getConnection();
    try { await this.insertEvent(connection, session, action, resourceId, data); } finally { connection.release(); }
  }

  private async insertEvent(connection: { execute: Pool['execute'] }, session: LawSession, action: string, resourceId: string, data: Record<string, unknown>): Promise<void> {
    await recordAudit(connection, session, { action: action, resourceType: 'unit_invitation', resourceId: resourceId, data: data });
  }
}

const personBody = (required: string[]) => ({
  type: 'object', additionalProperties: false, required,
  properties: {
    name: { type: 'string', minLength: 3, maxLength: 255 }, cpf: { type: 'string', minLength: 11, maxLength: 14 },
    email: { type: 'string', minLength: 5, maxLength: 255 }, role: { type: 'string', enum: Object.keys(INVITABLE_ROLES) },
  },
});

export function registerUnitInvitationRoutes(app: FastifyInstance, service: UnitInvitationService): void {
  registerDomainErrors(app, unitInvitationErrors);
  // O serviço resolve a autorização de quem convida e recusa com AuthorizationDeniedError; por isso `permission: 'session'`.
  app.get('/authorization/invitations', { config: { permission: 'session' } }, async (request) => service.list(lawSessionOf(request)));

  app.post<{ Body: { email: string; role: string } }>('/authorization/invitations', {
    schema: { body: personBody(['email', 'role']) }, config: { permission: 'session' },
  }, async (request, reply) => reply.code(201).send(await service.invite(lawSessionOf(request), request.body)));

  app.post<{ Body: { name: string; cpf: string; email: string; role: string } }>('/authorization/registrations', {
    schema: { body: personBody(['name', 'cpf', 'email', 'role']) }, config: { permission: 'session' },
  }, async (request, reply) => reply.code(201).send(await service.register(lawSessionOf(request), request.body)));
}
