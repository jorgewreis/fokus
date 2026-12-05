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

const SESSION_BYTES = 32;
const SESSION_COOKIE_MAX_LENGTH = 64;
const CSRF_HEADER = 'x-csrf-token';
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export type AuthOptions = {
  store: SessionStore;
  csrfSecret: string;
  allowedOrigin: string | null;
  secureCookies: boolean;
  /** Default `strict`. `cross-site-embed` when the web app runs inside another site's iframe. */
  cookieSite?: CookieSite;
  cpfIdentitySecret: string;
  oidcVerifier?: CloudOidcVerifier;
  tenantContextResolver: TenantContextResolver;
  profileStore: LawProfileStore;
};

/**
 * Identity vouched for by the Vara's legacy PHP site (CPF and password) and then
 * confirmed by a TOTP second factor verified by this API.
 */
export type LegacyBridgeIdentity = {
  issuer: string;
  subject: string;
  /** HMAC of the CPF asserted by the legacy site; the CPF itself is not kept by the bridge. */
  cpfHash: string;
  authenticatedAt: number;
  mfaVerifiedAt: number;
};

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

/**
 * SameSite attribute set. `cross-site-embed` serves an app embedded in an iframe of another site
 * (the Vara's legacy site): the cookie is partitioned per embedding site (CHIPS), so it is never
 * shared with other top-level sites, and CSRF rests on the Origin check plus the CSRF token.
 */
export type CookieSite = 'strict' | 'cross-site-embed';

export function sameSiteAttributes(site: CookieSite, secure: boolean): string {
  if (site === 'cross-site-embed') {
    if (!secure) throw new Error('Cookies para iframe entre sites exigem HTTPS (Secure).');
    return 'SameSite=None; Secure; Partitioned';
  }
  return `SameSite=Strict${secure ? '; Secure' : ''}`;
}

function cookieHeader(name: string, value: string, secure: boolean, httpOnly: boolean, site: CookieSite = 'strict'): string {
  return `${name}=${value}; Path=/; ${sameSiteAttributes(site, secure)}${httpOnly ? '; HttpOnly' : ''}`;
}

function clearedCookie(name: string, secure: boolean, httpOnly: boolean, site: CookieSite = 'strict'): string {
  return `${name}=; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; ${sameSiteAttributes(site, secure)}${httpOnly ? '; HttpOnly' : ''}`;
}

export function createLawSessionAuthority({ store, csrfSecret, secureCookies, cpfIdentitySecret, cookieSite = 'strict' }: AuthOptions) {
  sameSiteAttributes(cookieSite, secureCookies);
  if (Buffer.byteLength(csrfSecret) < 32) {
    throw new Error('LAW_CSRF_SECRET deve conter ao menos 32 bytes.');
  }

  const names = cookieNames(secureCookies);

  async function persist(session: LawSession, reply: FastifyReply, previousSessionId?: string) {
    if (!isLawSession(session)) throw new Error('Sessão Law inválida.');
    if (previousSessionId) await store.delete(sha256(previousSessionId));
    const sessionId = encode(randomBytes(SESSION_BYTES));
    await store.put(sha256(sessionId), session);
    reply.header('Set-Cookie', [
      cookieHeader(names.session, sessionId, secureCookies, true, cookieSite),
      cookieHeader(names.csrf, csrfFor(sessionId, csrfSecret), secureCookies, false, cookieSite),
    ]);
    reply.header('Cache-Control', 'no-store');
    return session;
  }

  return {
    async issue(identity: VerifiedCloudIdentity, tenant: TenantContext, reply: FastifyReply, previousSessionId?: string) {
      const now = Date.now();
      if (!isVerifiedCloudIdentity(identity, now)) {
        throw new Error('A identidade Cloud precisa estar verificada, ativa e com MFA concluído.');
      }
      if (!isTenantContext(tenant)) throw new Error('O contexto organizacional precisa vir do cadastro autorizado no servidor.');

      return persist({
        issuer: identity.issuer,
        subject: identity.subject,
        cpfHash: createCpfIdentityHash(identity.cpf, cpfIdentitySecret),
        issuedAt: now,
        authenticatedAt: identity.authenticatedAt,
        mfaVerifiedAt: identity.mfaVerifiedAt,
        mfaMethods: [...identity.mfaMethods],
        tenant: { organizationId: tenant.organizationId, unitId: tenant.unitId },
      }, reply, previousSessionId);
    },

    /** Session for a legacy-site identity whose TOTP factor was just verified by the bridge. */
    async issueLegacyBridge(identity: LegacyBridgeIdentity, tenant: TenantContext, reply: FastifyReply) {
      const now = Date.now();
      if (!identity.issuer || !identity.subject || !Number.isSafeInteger(identity.authenticatedAt)
        || identity.authenticatedAt > now || !Number.isSafeInteger(identity.mfaVerifiedAt)
        || identity.mfaVerifiedAt > now || identity.mfaVerifiedAt < identity.authenticatedAt) {
        throw new Error('A identidade da ponte legada precisa de autenticação e TOTP verificados.');
      }
      if (!isTenantContext(tenant)) throw new Error('O contexto organizacional precisa vir do cadastro autorizado no servidor.');
      return persist({
        issuer: identity.issuer,
        subject: identity.subject,
        cpfHash: identity.cpfHash,
        issuedAt: now,
        authenticatedAt: identity.authenticatedAt,
        mfaVerifiedAt: identity.mfaVerifiedAt,
        mfaMethods: ['totp'],
        tenant: { organizationId: tenant.organizationId, unitId: tenant.unitId },
      }, reply);
    },

    async resolve(sessionId: string | undefined): Promise<LawSession | null> {
      if (!sessionId || sessionId.length > SESSION_COOKIE_MAX_LENGTH || !/^[A-Za-z0-9_-]+$/.test(sessionId)) {
        return null;
      }
      const session = await store.get(sha256(sessionId));
      return isLawSession(session) ? session : null;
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
        clearedCookie(names.session, secureCookies, true, cookieSite),
        clearedCookie(names.csrf, secureCookies, false, cookieSite),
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

  app.post<{ Body: { idToken: string; nonce: string } }>('/auth/exchange', {
    config: { auth: 'public' },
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
    try {
      const tenant = await options.tenantContextResolver.resolve(identity.issuer, identity.subject, identity.cpf);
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
