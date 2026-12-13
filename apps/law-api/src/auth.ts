import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  isLawSession,
  isTenantContext,
  createCpfIdentityHash,
  isVerifiedCloudIdentity,
  type LawSession,
  type SessionStore,
  type TenantContext,
  type VerifiedCloudIdentity,
} from '@fokus/auth';
import type { CloudOidcVerifier } from '@fokus/auth/oidc';
import type { LawProfileStore, MysqlTenantScopedRepository, TenantContextResolver } from './tenancy.js';
import { FixedWindowLimiter, type RateLimit } from './rate-limit.js';

const SESSION_BYTES = 32;
const SESSION_COOKIE_MAX_LENGTH = 64;
const CSRF_HEADER = 'x-csrf-token';
const SUPPORT_SESSION_MS = 30 * 60 * 1000;
// ADR-0003: a sessão de suporte só alcança estas rotas, por lista e nunca por exclusão.
export const SUPPORT_ROUTES: ReadonlySet<string> = new Set([
  'GET /auth/session', 'GET /auth/authorization', 'GET /auth/csrf', 'POST /auth/logout',
  'GET /workspaces', 'GET /workspaces/:spaceId/configuration',
  'PUT /workspaces/:spaceId/workflows/:workflowId/transitions',
]);
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
/** Tentativas de troca de identidade por minuto: por endereço (antes de olhar o token) e por conta (depois de validá-lo). */
export const DEFAULT_AUTH_RATE_LIMITS: AuthRateLimits = {
  perIp: { max: 30, windowMs: 60_000 },
  perAccount: { max: 10, windowMs: 60_000 },
};

export type AuthOptions = {
  store: SessionStore;
  csrfSecret: string;
  allowedOrigin: string | null;
  secureCookies: boolean;
  cpfIdentitySecret: string;
  oidcVerifier?: CloudOidcVerifier;
  tenantContextResolver: TenantContextResolver;
  /** Confirma que a unidade existe e está ativa antes de abrir uma sessão de suporte (ADR-0003). */
  supportUnitResolver?: (tenant: TenantContext) => Promise<boolean>;
  /** Conta um acesso do chamado (ADR-0003). Falso quando o limite de acessos do chamado foi atingido. */
  supportTicketGate?: (tenant: TenantContext, identity: { issuer: string; subject: string }, ticket: string) => Promise<boolean>;
  profileStore: LawProfileStore;
  /** Limites das rotas de troca de identidade (REI-773). Sem valor, vale `DEFAULT_AUTH_RATE_LIMITS`. */
  rateLimits?: AuthRateLimits;
};

export type AuthRateLimits = { perIp: RateLimit; perAccount: RateLimit };

export type LawSessionAuthority = ReturnType<typeof createLawSessionAuthority>;

declare module 'fastify' {
  interface FastifyRequest {
    lawSession: LawSession | null;
  }
  interface FastifyInstance {
    lawSessionAuthority: LawSessionAuthority;
    tenantScopedRepository: MysqlTenantScopedRepository;
  }
}

const encode = (value: Buffer): string => value.toString('base64url');
const sha256 = (value: string): string => createHash('sha256').update(value).digest('hex');
const csrfFor = (sessionId: string, secret: string): string =>
  encode(createHmac('sha256', secret).update(`law-csrf:v1:${sessionId}`).digest());

const equal = (left: string, right: string): boolean => {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
};

const cookieNames = (secure: boolean) => ({
  session: secure ? '__Host-law_session' : 'law_session',
  csrf: secure ? '__Host-law_csrf' : 'law_csrf',
});

function parseCookies(header: string | undefined): Map<string, string> | null {
  const result = new Map<string, string>();
  if (!header) return result;
  if (header.length > 8192) return null;
  for (const pair of header.split(';')) {
    const separator = pair.indexOf('=');
    if (separator < 1) continue;
    const name = pair.slice(0, separator).trim();
    const value = pair.slice(separator + 1).trim();
    if (!name || result.has(name)) return null;
    result.set(name, value);
  }
  return result;
}

function cookieHeader(name: string, value: string, secure: boolean, httpOnly: boolean): string {
  return `${name}=${value}; Path=/; SameSite=Strict${httpOnly ? '; HttpOnly' : ''}${secure ? '; Secure' : ''}`;
}

function clearedCookie(name: string, secure: boolean, httpOnly: boolean): string {
  return `${name}=; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Strict${httpOnly ? '; HttpOnly' : ''}${secure ? '; Secure' : ''}`;
}

export function createLawSessionAuthority({ store, csrfSecret, secureCookies, cpfIdentitySecret }: AuthOptions) {
  if (Buffer.byteLength(csrfSecret) < 32) {
    throw new Error('LAW_CSRF_SECRET deve conter ao menos 32 bytes.');
  }

  const names = cookieNames(secureCookies);

  return {
    async issue(identity: VerifiedCloudIdentity, tenant: TenantContext, reply: FastifyReply, previousSessionId?: string,
      support?: { reason: string; ticket: string }) {
      const now = Date.now();
      if (!isVerifiedCloudIdentity(identity, now)) {
        throw new Error('A identidade Cloud precisa estar verificada, ativa e com MFA concluído.');
      }
      if (!isTenantContext(tenant)) throw new Error('O contexto organizacional precisa vir do cadastro autorizado no servidor.');

      if (previousSessionId) await store.delete(sha256(previousSessionId));
      const sessionId = encode(randomBytes(SESSION_BYTES));
      const session: LawSession = {
        issuer: identity.issuer,
        subject: identity.subject,
        cpfHash: createCpfIdentityHash(identity.cpf, cpfIdentitySecret),
        issuedAt: now,
        authenticatedAt: identity.authenticatedAt,
        mfaVerifiedAt: identity.mfaVerifiedAt,
        mfaMethods: [...identity.mfaMethods],
        tenant: { organizationId: tenant.organizationId, unitId: tenant.unitId },
        ...(support ? { support: { reason: support.reason, ticket: support.ticket, expiresAt: now + SUPPORT_SESSION_MS } } : {}),
      };

      await store.put(sha256(sessionId), session);
      reply.header('Set-Cookie', [
        cookieHeader(names.session, sessionId, secureCookies, true),
        cookieHeader(names.csrf, csrfFor(sessionId, csrfSecret), secureCookies, false),
      ]);
      reply.header('Cache-Control', 'no-store');
      return session;
    },

    async resolve(sessionId: string | undefined): Promise<LawSession | null> {
      if (!sessionId || sessionId.length > SESSION_COOKIE_MAX_LENGTH || !/^[A-Za-z0-9_-]+$/.test(sessionId)) {
        return null;
      }
      const session = await store.get(sha256(sessionId));
      if (!isLawSession(session)) return null;
      if (session.support && session.support.expiresAt <= Date.now()) {
        await store.delete(sha256(sessionId));
        return null;
      }
      return session;
    },

    async revoke(sessionId: string | undefined): Promise<void> {
      if (sessionId && sessionId.length <= SESSION_COOKIE_MAX_LENGTH && /^[A-Za-z0-9_-]+$/.test(sessionId)) {
        await store.delete(sha256(sessionId));
      }
    },

    async revokeSubject(issuer: string, subject: string): Promise<void> {
      await store.deleteSubject(issuer, subject);
    },

    csrfToken(sessionId: string): string {
      return csrfFor(sessionId, csrfSecret);
    },

    clearCookies(reply: FastifyReply): void {
      reply.header('Set-Cookie', [
        clearedCookie(names.session, secureCookies, true),
        clearedCookie(names.csrf, secureCookies, false),
      ]);
      reply.header('Cache-Control', 'no-store');
    },

    cookieNames: names,
  };
}

export class InMemoryLawSessionStore implements SessionStore {
  private readonly sessions = new Map<string, LawSession>();
  private readonly consumedTokenIds = new Map<string, number>();

  async get(idHash: string): Promise<LawSession | null> {
    return this.sessions.get(idHash) ?? null;
  }

  async put(idHash: string, session: LawSession): Promise<void> {
    this.sessions.set(idHash, session);
  }

  async delete(idHash: string): Promise<void> {
    this.sessions.delete(idHash);
  }

  async deleteSubject(issuer: string, subject: string): Promise<void> {
    for (const [id, session] of this.sessions) {
      if (session.issuer === issuer && session.subject === subject) this.sessions.delete(id);
    }
  }

  async consumeTokenId(idHash: string, expiresAt: number): Promise<boolean> {
    const now = Date.now();
    for (const [id, expiry] of this.consumedTokenIds) if (expiry <= now) this.consumedTokenIds.delete(id);
    if (expiresAt <= now || this.consumedTokenIds.has(idHash)) return false;
    this.consumedTokenIds.set(idHash, expiresAt);
    return true;
  }
}

export function registerLawAuthentication(app: FastifyInstance, options: AuthOptions): void {
  const authority = createLawSessionAuthority(options);
  app.decorateRequest('lawSession', null);
  app.decorate('lawSessionAuthority', authority);

  const limits = options.rateLimits ?? DEFAULT_AUTH_RATE_LIMITS;
  const ipLimiter = new FixedWindowLimiter(limits.perIp);
  const accountLimiter = new FixedWindowLimiter(limits.perAccount);
  const tooManyRequests = (request: FastifyRequest, reply: FastifyReply, scope: 'ip' | 'account', retryAfterSeconds: number) => {
    // Sem tenant não há trilha de auditoria da unidade; o registro vai para o log estruturado, sem token nem cookie.
    request.log.warn({ event: 'auth_rate_limited', scope, route: request.routeOptions.url, ip: request.ip }, 'auth attempts limited');
    return reply.header('Cache-Control', 'no-store').header('Retry-After', String(retryAfterSeconds)).code(429).send({ error: 'too_many_requests' });
  };
  // Roda antes de ler o corpo e de validar o token: recusar barato é o ponto.
  const limitByAddress = async (request: FastifyRequest, reply: FastifyReply) => {
    const decision = ipLimiter.hit(request.ip);
    if (!decision.allowed) return tooManyRequests(request, reply, 'ip', decision.retryAfterSeconds);
  };
  const limitByAccount = (request: FastifyRequest, reply: FastifyReply, identity: { issuer: string; subject: string }) => {
    const decision = accountLimiter.hit(`${identity.issuer}|${identity.subject}`);
    return decision.allowed ? null : tooManyRequests(request, reply, 'account', decision.retryAfterSeconds);
  };

  app.post<{ Body: { idToken: string; nonce: string } }>('/auth/exchange', {
    config: { auth: 'public' },
    onRequest: limitByAddress,
    schema: {
      body: {
        type: 'object', additionalProperties: false, required: ['idToken', 'nonce'],
        properties: {
          idToken: { type: 'string', minLength: 1, maxLength: 16384 },
          nonce: { type: 'string', minLength: 16, maxLength: 256 },
        },
      },
    },
  }, async (request, reply) => {
    if (!options.oidcVerifier) return reply.header('Cache-Control', 'no-store').code(503).send({ error: 'identity_provider_unavailable' });
    let identity: Awaited<ReturnType<CloudOidcVerifier['verify']>>;
    try {
      identity = await options.oidcVerifier.verify(request.body.idToken, request.body.nonce);
    } catch {
      return reply.header('Cache-Control', 'no-store').code(401).send({ error: 'invalid_identity_token' });
    }
    const limited = limitByAccount(request, reply, identity);
    if (limited) return limited;
    try {
      const resolver = options.tenantContextResolver;
      let tenant: TenantContext | null;
      if (resolver.listUnits) {
        // A unidade é escolhida no Fokus Cloud, que é a fonte das lotações, e chega assinada no token.
        // O Law só a aceita se ela também estiver entre as lotações ativas projetadas para esta identidade.
        const units = await resolver.listUnits(identity.issuer, identity.subject, identity.cpf);
        const chosen = identity.selectedUnit;
        const match = chosen ? units.find((unit) => unit.organizationId === chosen.organizationId && unit.unitId === chosen.unitId) : undefined;
        if (!chosen && units.length > 1) {
          return reply.header('Cache-Control', 'no-store').code(403).send({ error: 'unit_selection_required' });
        }
        const found = chosen ? match : units[0];
        tenant = found ? { organizationId: found.organizationId, unitId: found.unitId } : null;
      } else {
        tenant = await resolver.resolve(identity.issuer, identity.subject, identity.cpf);
      }
      if (!tenant) return reply.header('Cache-Control', 'no-store').code(403).send({ error: 'unit_context_unavailable' });
      if (!await options.store.consumeTokenId(sha256(identity.tokenId), identity.tokenExpiresAt)) {
        return reply.header('Cache-Control', 'no-store').code(401).send({ error: 'invalid_identity_token' });
      }
      if (identity.displayName) {
        await options.profileStore.saveDisplayName(identity.issuer, identity.subject, tenant, identity.displayName);
      }
      await authority.issue(identity, tenant, reply);
      return reply.code(204).send();
    } catch (error) {
      request.log.error({ err: error }, 'Law identity context or session store is unavailable');
      return reply.header('Cache-Control', 'no-store').code(503).send({ error: 'authentication_unavailable' });
    }
  });

  app.post<{ Body: { idToken: string; nonce: string; organizationId: string; unitId: string; reason: string; ticket: string } }>('/auth/support-exchange', {
    config: { auth: 'public' },
    onRequest: limitByAddress,
    schema: {
      body: {
        type: 'object', additionalProperties: false, required: ['idToken', 'nonce', 'organizationId', 'unitId', 'reason', 'ticket'],
        properties: {
          idToken: { type: 'string', minLength: 1, maxLength: 16384 },
          nonce: { type: 'string', minLength: 16, maxLength: 256 },
          organizationId: { type: 'string', minLength: 1, maxLength: 64 },
          unitId: { type: 'string', minLength: 1, maxLength: 64 },
          reason: { type: 'string', minLength: 10, maxLength: 500 },
          ticket: { type: 'string', pattern: '^[A-Za-z0-9_.:-]{3,40}$' },
        },
      },
    },
  }, async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    if (!options.oidcVerifier || !options.supportUnitResolver || !options.supportTicketGate) return reply.code(503).send({ error: 'identity_provider_unavailable' });
    let identity: Awaited<ReturnType<CloudOidcVerifier['verify']>>;
    try {
      identity = await options.oidcVerifier.verify(request.body.idToken, request.body.nonce);
    } catch {
      return reply.code(401).send({ error: 'invalid_identity_token' });
    }
    // Só o claim assinado do Cloud abre sessão de suporte: nunca um parâmetro do cliente.
    if (identity.platformSupport !== true) return reply.code(403).send({ error: 'support_not_authorized' });
    const limited = limitByAccount(request, reply, identity);
    if (limited) return limited;
    const reason = request.body.reason.trim();
    if (reason.length < 10) return reply.code(422).send({ error: 'support_reason_required' });
    try {
      const tenant: TenantContext = { organizationId: request.body.organizationId, unitId: request.body.unitId };
      if (!isTenantContext(tenant) || !await options.supportUnitResolver(tenant)) return reply.code(404).send({ error: 'unit_not_found' });
      if (!await options.store.consumeTokenId(sha256(identity.tokenId), identity.tokenExpiresAt)) {
        return reply.code(401).send({ error: 'invalid_identity_token' });
      }
      // Cada nova sessão consome um acesso do chamado, e o chamado tem limite de acessos.
      if (!await options.supportTicketGate(tenant, identity, request.body.ticket)) {
        return reply.code(429).send({ error: 'support_ticket_limit_reached' });
      }
      await authority.issue(identity, tenant, reply, undefined, { reason, ticket: request.body.ticket });
      return reply.code(204).send();
    } catch (error) {
      request.log.error({ err: error }, 'Law support session store is unavailable');
      return reply.code(503).send({ error: 'authentication_unavailable' });
    }
  });

  app.addHook('onRequest', async (request: FastifyRequest, reply: FastifyReply) => {
    if (request.method === 'OPTIONS') return;

    const routeConfig = request.routeOptions.config as { auth?: 'public' | 'required' };
    if (routeConfig.auth === 'public') return;

    const cookies = parseCookies(request.headers.cookie);
    const sessionId = cookies?.get(authority.cookieNames.session);
    const session = await authority.resolve(sessionId);
    if (!session) {
      reply.header('Cache-Control', 'no-store').code(401).send({ error: 'unauthenticated' });
      return;
    }
    request.lawSession = session;
    if (session.support && !SUPPORT_ROUTES.has(`${request.method} ${request.routeOptions.url}`)) {
      reply.header('Cache-Control', 'no-store').code(403).send({ error: 'support_scope_exceeded' });
      return;
    }

    if (SAFE_METHODS.has(request.method)) return;
    const csrfCookie = cookies?.get(authority.cookieNames.csrf);
    const csrfHeader = request.headers[CSRF_HEADER];
    const origin = request.headers.origin;
    const expected = authority.csrfToken(sessionId!);
    if (options.allowedOrigin === null || origin !== options.allowedOrigin
      || typeof csrfCookie !== 'string' || typeof csrfHeader !== 'string'
      || !equal(csrfCookie, expected) || !equal(csrfHeader, expected)) {
      reply.header('Cache-Control', 'no-store').code(403).send({ error: 'request_rejected' });
    }
  });

  app.get('/auth/session', {
    schema: {
      response: {
        200: {
          type: 'object', additionalProperties: false,
          required: ['subject', 'userIdentifier', 'displayName', 'unitName', 'mfaMethods', 'authenticatedAt', 'tenant'],
          properties: {
            support: {
              type: 'object', additionalProperties: false, required: ['ticket', 'expiresAt'],
              properties: { ticket: { type: 'string', maxLength: 40 }, expiresAt: { type: 'integer', minimum: 0 } },
            },
            subject: { type: 'string', minLength: 1 },
            userIdentifier: { type: 'string', minLength: 1, maxLength: 32 },
            displayName: { anyOf: [{ type: 'string' }, { type: 'null' }] },
            unitName: { anyOf: [{ type: 'string' }, { type: 'null' }] },
            mfaMethods: { type: 'array', items: { type: 'string', enum: ['totp', 'webauthn', 'recovery-code'] } },
            authenticatedAt: { type: 'integer', minimum: 0 },
            tenant: {
              type: 'object', additionalProperties: false, required: ['organizationId', 'unitId'],
              properties: {
                organizationId: { type: 'string', minLength: 1, maxLength: 128 },
                unitId: { type: 'string', minLength: 1, maxLength: 128 },
              },
            },
          },
        },
      },
    },
  }, async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    const profile = await options.profileStore.read(request.lawSession!);
    return {
      ...profile,
      subject: request.lawSession!.subject,
      mfaMethods: request.lawSession!.mfaMethods,
      authenticatedAt: request.lawSession!.authenticatedAt,
      tenant: request.lawSession!.tenant,
      // The shell shows it, so that nobody keeps a support session without noticing.
      ...(request.lawSession!.support ? { support: { ticket: request.lawSession!.support.ticket, expiresAt: request.lawSession!.support.expiresAt } } : {}),
    };
  });

  app.get('/auth/csrf', async (request, reply) => {
    const cookies = parseCookies(request.headers.cookie);
    const sessionId = cookies?.get(authority.cookieNames.session);
    reply.header('Cache-Control', 'no-store');
    return { token: authority.csrfToken(sessionId!) };
  });

  app.post('/auth/logout', async (request, reply) => {
    const cookies = parseCookies(request.headers.cookie);
    await authority.revoke(cookies?.get(authority.cookieNames.session));
    authority.clearCookies(reply);
    return reply.code(204).send();
  });
}
